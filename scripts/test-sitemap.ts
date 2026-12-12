import assert from "node:assert/strict";
import { productShortId } from "../src/modules/seo/product-id";
import { after, before, describe, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { contentSignals, hasAdminContent, hasMinimumContent, minimumContentSql, pricedSql, productContent, productIndexable, productIndexPolicy, type ProductContent }
  from "../src/modules/seo/indexing";
import { absoluteUrl, categoryPath, makePath } from "../src/modules/seo/paths";
import { productPath } from "../src/modules/seo/product-path";
import { shownProductName } from "../src/modules/store/product-name";
import { listedProductTiers, modelCategoryChunks, parseSitemapFile, pathChunk, productChunkRange, productChunks, renderSitemapIndex, renderUrlset, sitemapEnabled, sitemapFiles,
  sitemapUrlLimit, staticPaths, withAncestors, type ProductTier } from "../src/modules/seo/sitemap";
import { siteUrl } from "../src/lib/site";
import { legalLinks } from "../src/content/legal";
import { guidePath, guides } from "../src/content/guides";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";

// The chunked sitemap (#634): pure helpers, then the queries against an isolated copy of the schema. Nothing is written
// to the shared database's tables.

describe("sitemap helpers", () => {
  test("productIndexable: demo and unavailable cards are noindex, store rows are indexed, supplier rows need minimum content", () => {
    const bare: ProductContent = { enrichment: false, descriptionFitment: false, supplierOem: false, adminContent: false };
    const full: ProductContent = { enrichment: true, descriptionFitment: true, supplierOem: true, adminContent: true };
    assert.equal(productIndexable({ supplier: "demo", source: "store" }, full, true), false);
    assert.equal(productIndexable({ supplier: "basbug", source: "store" }, bare, true), true);
    assert.equal(productIndexable({ supplier: "basbug", source: "supplier", unavailable: true }, full, true), false);
    assert.equal(productIndexable({ supplier: "basbug", source: "supplier" }, bare, true), false);
    assert.equal(productIndexable({ supplier: "dinamik", source: "supplier", unavailable: false }, full, true), true);
    // #1742: content without a price is not indexed.
    assert.equal(productIndexable({ supplier: "dinamik", source: "supplier", unavailable: false }, full, false), false);
    for (const signal of ["enrichment", "descriptionFitment", "supplierOem", "adminContent"] as const) {
      assert.equal(productIndexable({ supplier: "basbug", source: "supplier" }, { ...bare, [signal]: true }, true), true, signal);
    }
    assert.deepEqual(productIndexPolicy.minimumContent, ["enrichment", "descriptionFitment", "supplierOem", "adminContent"]);
    assert.equal(productIndexPolicy.supplierCatalog, true);
    assert.equal(productIndexPolicy.unavailable, false);
    // Dinamik price-list-only cards (#1068) are noindex since #1742, like other unavailable cards.
    assert.equal(productIndexPolicy.priceOnly, false);
    assert.equal(productIndexable({ supplier: "dinamik", source: "supplier", unavailable: true, price_only: true }, { ...bare, enrichment: true }, true), false);
    assert.equal(productIndexable({ supplier: "dinamik", source: "supplier", unavailable: true, price_only: true }, full, false), false);
    assert.equal(productIndexable({ supplier: "dinamik", source: "supplier", unavailable: true, price_only: false }, full, true), false);
  });

  test("productContent reads the page's loaders; the SQL condition holds every minimum-content signal", () => {
    assert.deepEqual(productContent({ enrichment: null, descriptionModels: [], oem: "", adminContent: false }),
      { enrichment: false, descriptionFitment: false, supplierOem: false, adminContent: false });
    assert.deepEqual(productContent({ enrichment: {}, descriptionModels: [{}], oem: "1K0 129 620", adminContent: true }),
      { enrichment: true, descriptionFitment: true, supplierOem: true, adminContent: true });
    assert.equal(hasMinimumContent({ enrichment: false, descriptionFitment: false, supplierOem: true, adminContent: false }), true);
    assert.equal(hasMinimumContent({ enrichment: false, descriptionFitment: false, supplierOem: false, adminContent: true }), true);
    assert.equal(hasMinimumContent({ enrichment: false, descriptionFitment: false, supplierOem: false, adminContent: false }), false);
    const sql = minimumContentSql();
    for (const signal of productIndexPolicy.minimumContent) assert.ok(sql.includes(contentSignals[signal].sql), signal);
  });

  test("hasAdminContent counts what an admin wrote or added, not SEO text or hide decisions (#664)", () => {
    const none = { override: null, images: [], specs: [], references: [], addedVehicles: [] };
    const override = { name: null, description: null, short_description: null };
    assert.equal(hasAdminContent(none), false);
    assert.equal(hasAdminContent({ ...none, override }), false);
    assert.equal(hasAdminContent({ ...none, override: { ...override, name: "   " } }), false);
    assert.equal(hasAdminContent({ ...none, override: { ...override, name: "\n" } }), false);
    assert.equal(hasAdminContent({ ...none, specs: [{ action: "hide" }], references: [{ action: "hide" }] }), false);
    assert.equal(hasAdminContent({ ...none, override: { ...override, name: "Ad" } }), true);
    assert.equal(hasAdminContent({ ...none, override: { ...override, description: "Açıklama" } }), true);
    assert.equal(hasAdminContent({ ...none, override: { ...override, short_description: "Kısa" } }), true);
    assert.equal(hasAdminContent({ ...none, images: [{}] }), true);
    assert.equal(hasAdminContent({ ...none, specs: [{ action: "hide" }, { action: "set" }] }), true);
    assert.equal(hasAdminContent({ ...none, references: [{ action: "add" }] }), true);
    assert.equal(hasAdminContent({ ...none, addedVehicles: [{}] }), true);
  });

  test("product files cover the uuid space in order, without gaps or overlaps", () => {
    const ranges = Array.from({ length: productChunks }, (_, index) => productChunkRange(index));
    assert.equal(ranges[0].from, "00000000-0000-0000-0000-000000000000");
    assert.equal(ranges[0].to, "03ffffff-ffff-ffff-ffff-ffffffffffff");
    assert.equal(ranges.at(-1)?.to, "ffffffff-ffff-ffff-ffff-ffffffffffff");
    const byte = (uuid: string) => parseInt(uuid.slice(0, 2), 16);
    ranges.forEach((range, index) => {
      assert.ok(range.from < range.to);
      if (index > 0) assert.equal(byte(range.from), byte(ranges[index - 1].to) + 1, `range ${index} follows range ${index - 1}`);
    });
  });

  test("file names round-trip; unknown names are rejected", () => {
    const files = sitemapFiles();
    assert.equal(files.length, 10 + productChunks);
    // Only the priority tier is listed (#1938): hubs first, then products-NN.xml; the rest tier's names parse to nothing.
    assert.deepEqual(files.slice(0, 5), ["pages.xml", "categories.xml", "makes.xml", "manufacturers.xml", "models.xml"]);
    assert.ok(files.slice(10).every(file => /^products-\d{2}\.xml$/.test(file)));
    assert.ok(!files.some(file => file.includes("rest")));
    assert.deepEqual(listedProductTiers, ["priority"]);
    assert.equal(parseSitemapFile("products-rest-00.xml"), null);
    assert.equal(parseSitemapFile("products-rest-63.xml"), null);
    assert.deepEqual(files.slice(0, 11), ["pages.xml", "categories.xml", "makes.xml", "manufacturers.xml", "models.xml", "model-categories-0.xml", "model-categories-1.xml", "model-categories-2.xml", "model-categories-3.xml", "make-categories.xml", "products-00.xml"]);
    assert.equal(files.at(-1), "products-63.xml");
    assert.deepEqual(parseSitemapFile("products-07.xml"), { kind: "products", tier: "priority", index: 7 });
    assert.deepEqual(parseSitemapFile("manufacturers.xml"), { kind: "manufacturers" });
    assert.deepEqual(parseSitemapFile("models.xml"), { kind: "models" });
    assert.deepEqual(parseSitemapFile("model-categories-2.xml"), { kind: "modelCategories", index: 2 });
    assert.deepEqual(parseSitemapFile("make-categories.xml"), { kind: "makeCategories" });
    assert.deepEqual(files.map(file => parseSitemapFile(file)).filter(Boolean).length, files.length);
    for (const bad of ["products-64.xml", "products-7.xml", "x.xml", "pages", "products-00.xml.gz", "model_categories.xml", "models", "model-categories.xml", "model-categories-4.xml", "model-categories-00.xml", "products-rest-7.xml", "products-rest-64.xml", "products-rest.xml"]) assert.equal(parseSitemapFile(bad), null, bad);
  });

  test("XML is escaped and a file stops at the URL limit", () => {
    const xml = renderUrlset([{ url: "https://a.test/katalog?brand=a&b", lastModified: "2026-11-15T00:00:00Z" }, { url: "https://a.test/<x>" }]);
    assert.match(xml, /<loc>https:\/\/a\.test\/katalog\?brand=a&amp;b<\/loc><lastmod>2026-11-15T00:00:00Z<\/lastmod>/);
    assert.match(xml, /<loc>https:\/\/a\.test\/&lt;x&gt;<\/loc><\/url>/);
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    const original = console.error;
    let logged = "";
    console.error = (message: string) => { logged = message; };
    try {
      const many = renderUrlset(Array.from({ length: sitemapUrlLimit + 2 }, (_, index) => ({ url: `https://a.test/${index}` })), "model-categories-1.xml");
      assert.equal(many.match(/<loc>/g)?.length, sitemapUrlLimit);
      assert.match(logged, /model-categories-1\.xml holds 45002 URLs/);
    } finally { console.error = original; }
    const index = renderSitemapIndex(["https://a.test/sitemaps/pages.xml?a&b"]);
    assert.match(index, /<sitemapindex xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">\n<sitemap><loc>https:\/\/a\.test\/sitemaps\/pages\.xml\?a&amp;b<\/loc><\/sitemap>/);
    assert.equal(renderSitemapIndex([]).includes("<sitemap>"), false);
  });

  test("model × category paths split into fixed parts without loss (#1774)", () => {
    const paths = Array.from({ length: 100_000 }, (_, index) => `/kategori/c${index % 700}/marka-${index % 40}/model-${index}`);
    const parts = Array.from({ length: modelCategoryChunks }, () => [] as string[]);
    for (const path of paths) parts[pathChunk(path, modelCategoryChunks)].push(path);
    assert.deepEqual(parts.flat().sort(), [...paths].sort());
    for (const part of parts) assert.ok(part.length > 0 && part.length < sitemapUrlLimit);
    assert.equal(pathChunk(paths[0], modelCategoryChunks), pathChunk(paths[0], modelCategoryChunks));
    assert.equal(pathChunk("a", 2 ** 32), 0xe40c292c, "FNV-1a 32-bit test vector");
    assert.equal(pathChunk("/kategori/yag-filtresi/volkswagen/golf", modelCategoryChunks), 2);
    assert.equal(pathChunk("/kategori/fren-balatasi/bmw/3-serisi", modelCategoryChunks), 1);
  });

  test("withAncestors keeps categories with products and their ancestors", () => {
    const nodes = [{ id: 1, path: [1] }, { id: 2, path: [1, 2] }, { id: 3, path: [1, 2, 3] }, { id: 4, path: [1, 4] }, { id: 5, path: [5] }];
    assert.deepEqual(withAncestors(nodes, [3]).map(node => node.id), [1, 2, 3]);
    assert.deepEqual(withAncestors(nodes, [4, 4, 99]).map(node => node.id), [1, 4]);
    assert.deepEqual(withAncestors(nodes, []), []);
  });

  test("staging serves empty sitemaps", () => {
    const original = process.env.APP_ENV;
    try {
      process.env.APP_ENV = "staging";
      assert.equal(sitemapEnabled(), false);
      process.env.APP_ENV = "production";
      assert.equal(sitemapEnabled(), true);
      delete process.env.APP_ENV;
      assert.equal(sitemapEnabled(), true);
    } finally {
      if (original === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = original;
    }
  });

  test("page paths match the pages' canonicals; legal pages carry their date", () => {
    assert.equal(productPath({ id: "0000df72-b78a-4fca-92ec-700be2e7baf2", name: "Fren", name_overridden: false, display_brand: "BOSCH", display_code: "1" }), `/urun/bosch-fren-${productShortId("0000df72-b78a-4fca-92ec-700be2e7baf2")}`);
    assert.equal(categoryPath("fren-252"), "/kategori/fren-252");
    assert.equal(makePath("alfa-romeo"), "/yedek-parca/alfa-romeo");
    assert.equal(absoluteUrl(siteUrl, "/katalog"), `${siteUrl}/katalog`);
    assert.equal(staticPaths[0].path, "");
    assert.equal(staticPaths.length, 10 + guides.length + legalLinks.length);
    for (const guide of guides) assert.equal(staticPaths.find(page => page.path === guidePath(guide.slug))?.lastModified, guide.updated);
    for (const link of legalLinks) assert.match(staticPaths.find(page => page.path === `/${link.slug}`)?.lastModified ?? "", /^\d{4}-\d{2}-\d{2}/);
  });
});

describe("sitemap queries", () => {
  let schema: Awaited<ReturnType<typeof isolatedSchema>>;
  let queries: typeof import("../src/modules/seo/sitemap.server");
  let catalog: typeof import("../src/modules/store/catalog");
  let enrichments: typeof import("../src/modules/store/product-enrichment");
  let fitments: typeof import("../src/modules/store/description-fitment.server");
  let pageAdminContent: (itemId: string) => Promise<boolean>;
  let closeDb: () => Promise<void>;
  const ids: Record<string, string> = {};
  const [basbug, , dinamik] = storefrontCompanies();

  type Item = { supplier?: "basbug" | "dinamik"; code: string; brand: string; warehouse?: string; presence?: "present" | "inactive";
    conflicting?: boolean; category?: string; oe?: string };
  async function item(key: string, { supplier = "basbug", code, brand, warehouse, presence = "present", conflicting = false, category, oe }: Item) {
    const product = { uk: brand, ac: `${key} PARCA`, ac2: "", dc: "TL", ...(category ? { category } : {}), ...(oe ? { oe } : {}),
      ...(supplier === "dinamik" ? { marka: brand, stokAdi: `${key} PARCA` } : {}) };
    const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
      VALUES($1,$2,'G',$3,$4,$5,'{"nf":100}','{"stok":2}',1,1,1,$6,$7,now()-interval '10 days',now()-interval '1 hour',now()-interval '1 hour') RETURNING id::text`,
    [supplier, supplier === "basbug" ? basbug : dinamik, warehouse ?? (supplier === "basbug" ? "MRK" : "ALL"), code, product, conflicting, presence]);
    ids[key] = rows[0].id;
  }
  async function storeProduct(key: string, supplier: "basbug" | "demo", code: string) {
    ids[key] = (await schema.pool.query<{ id: string }>(`INSERT INTO store_products(supplier,code,name,brand,price_kurus,stock)
      VALUES($1,$2,'MAGAZA PARCA','BOSCH',1000,3) RETURNING id::text`, [supplier, code])).rows[0].id;
  }
  // The page's price check (#1742): supplier rows that are for sale; store rows and unavailable cards skip it.
  const pagePriced = async (product: { id: string; source: string; unavailable?: boolean }) => product.source === "supplier" && !product.unavailable ? queries.productPriced(product.id) : true;
  const allChunks = async (tier?: ProductTier) => {
    const rows = [];
    for (let index = 0; index < productChunks; index++) {
      const chunk = await queries.loadProductChunk(index, tier);
      const { from, to } = productChunkRange(index);
      for (const row of chunk) assert.ok(row.id >= from && row.id <= to, `${row.id} lies in file ${index}`);
      rows.push(...chunk);
    }
    return rows;
  };

  before(async () => {
    schema = await isolatedSchema("sitemap_test");
    // Minimum content (#641): an enrichment, a supplier OEM, or vehicle models read from the description.
    await item("listed", { code: "MAH 20020", brand: "MAHLE" });
    await item("dinamik", { supplier: "dinamik", code: "SACHS 1000", brand: "SACHS", category: "fren", oe: "1K0 129 620" });
    // Not sold from this warehouse: its legacy category "filtre" holds no listed product.
    await item("depot", { code: "MAH 30030", brand: "MAHLE", warehouse: "IST", category: "filtre" });
    await item("conflicting", { code: "SAC 2222", brand: "SACHS", conflicting: true });
    await item("inactive", { code: "LMI 4444", brand: "LEMFORDER", presence: "inactive" });
    await item("primary", { code: "BOS 0986A11", brand: "BOSCH", oe: "0986A11" });
    await item("secondary", { supplier: "dinamik", code: "BOSCH 0986A11", brand: "BOSCH" });
    await item("hidden", { code: "NGK 5555", brand: "NGK", oe: "5555" });
    await item("bare", { code: "SOY 1930", brand: "SOYLU" });
    await item("fitOnly", { supplier: "dinamik", code: "ORJINAL 1520900Q0H", brand: "ORIJINAL" });
    // The description fitment sits on the grouped secondary offer: its primary shows it (getDescriptionFitments).
    await item("offerPrimary", { code: "FEB 175566", brand: "FEBI" });
    await item("offerSecondary", { supplier: "dinamik", code: "FEBI 175566", brand: "FEBI" });
    await item("oemHidden", { code: "LMI 6666", brand: "LEMFORDER", oe: "6Q0 407 151" });
    // Content but no price (#1742): no cost, and an open price anomaly.
    await item("noCost", { code: "NCO 1111", brand: "NOCOST", oe: "1111" });
    await schema.pool.query("UPDATE supplier_items SET price_data='{}' WHERE id=$1", [ids.noCost]);
    await item("anomaly", { code: "ANO 2222", brand: "ANOMALY", oe: "2222" });
    await schema.pool.query("INSERT INTO supplier_price_anomalies(supplier_item_id,supplier,evidence) VALUES($1,'basbug','{}')", [ids.anomaly]);
    // A group whose primary has no cost but whose secondary offer is priced: the page is priced from the offer (#1742).
    await item("groupPrimary", { code: "GRP 3333", brand: "GROUPED", oe: "3333" });
    await schema.pool.query("UPDATE supplier_items SET price_data='{}' WHERE id=$1", [ids.groupPrimary]);
    await item("groupSecondary", { supplier: "dinamik", code: "GROUPED 3333", brand: "GROUPED" });
    // Its enrichment link names another brand than the row: the page shows no enrichment.
    await item("staleLink", { code: "MAH 7777", brand: "MAHLE" });
    await storeProduct("store", "basbug", "STORE 1");
    await storeProduct("demo", "demo", "DEMO 1");
    await schema.pool.query("INSERT INTO product_offers(item_id,primary_id) VALUES($1,$1),($2,$1),($3,$3),($4,$3),($5,$5),($6,$5)",
      [ids.primary, ids.secondary, ids.offerPrimary, ids.offerSecondary, ids.groupPrimary, ids.groupSecondary]);
    await schema.pool.query("INSERT INTO commerce_item_overrides(supplier_item_id,product_id,hidden) VALUES($1,$1,true)", [ids.hidden]);
    // An admin's name, brand and part number (#602, #575) move the address with the page's shown values.
    await schema.pool.query("INSERT INTO commerce_item_overrides(supplier_item_id,product_id,name,brand,part_number) VALUES($1,$1,'YAG FILTRESI GENEL','ÖZEL MARKA','ÖZ 1')", [ids.listed]);
    await schema.pool.query("INSERT INTO commerce_item_overrides(supplier_item_id,product_id,hide_oem) VALUES($1,$1,true)", [ids.oemHidden]);
    // Category tree: 100 > 101 (enriched product) and 100 > 102 (empty); 200 empty root; 252 = legacy "fren", 241 = legacy "filtre".
    await schema.pool.query(`INSERT INTO source_categories(source,category_id,parent_id,name,slug,path_ids,source_url,raw) VALUES
      ('trodo',100,NULL,'Fren Sistemi','fren-sistemi','{100}','','{}'),('trodo',101,100,'Balata','balata','{100,101}','','{}'),
      ('trodo',102,100,'Disk','disk','{100,102}','','{}'),('trodo',200,NULL,'Aydınlatma','aydinlatma','{200}','','{}'),
      ('trodo',252,NULL,'Fren','fren','{252}','','{}'),('trodo',241,NULL,'Filtre','filtre','{241}','','{}')`);
    await schema.pool.query(`INSERT INTO source_category_labels(source,category_id,locale,name,slug) VALUES
      ('trodo',100,'tr','Fren Sistemi','fren-sistemi-100'),('trodo',101,'tr','Balata','balata-101'),('trodo',102,'tr','Disk','disk-102'),
      ('trodo',200,'tr','Aydınlatma','aydinlatma-200'),('trodo',252,'tr','Fren','fren'),('trodo',241,'tr','Filtre','filtre')`);
    await schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload)
      VALUES($1,'MAH 20020','MAHLE','https://example.test/p','test','MAHLE','MAH 20020','{"specifications":[],"oemNumbers":{},"crossReferences":{},"vehicles":[]}')`, [ids.listed]);
    // The enrichment was imported after the row last changed: the sitemap's lastmod follows the newer time.
    await schema.pool.query(`INSERT INTO product_enrichment_shared_links(supplier_item_id,supplier_code,supplier_brand,donor_item_id,donor_oem,status,imported_at)
      VALUES($1,'MAH 20020','MAHLE',$1,'','complete',now()),($2,'MAH 7777','MAHLE FILTRE',$1,'','complete',now())`, [ids.listed, ids.staleLink]);
    await schema.pool.query("INSERT INTO product_source_categories(supplier_item_id,source,category_id) VALUES($1,'trodo',101)", [ids.listed]);
    await schema.pool.query("INSERT INTO vehicle_brands(id,name,display_name) VALUES(1,'VW','VOLKSWAGEN'),(2,'ALFA','ALFA ROMEO')");
    await schema.pool.query("INSERT INTO vehicle_models(id,brand_id,name) VALUES(10,1,'GOLF IV')");
    await schema.pool.query(`INSERT INTO product_model_fitments(supplier_item_id,model_id,source_text) VALUES($1,10,'GOLF IV'),($2,10,'GOLF IV')`,
      [ids.fitOnly, ids.offerSecondary]);
    await schema.pool.query("INSERT INTO storefront_make_fits(brand_id,supplier_item_id) VALUES(2,$1)", [ids.listed]);
    const [{ db }, queriesModule, catalogModule, enrichmentModule, fitmentModule] = await Promise.all([import("../src/lib/db"),
      import("../src/modules/seo/sitemap.server"), import("../src/modules/store/catalog"), import("../src/modules/store/product-enrichment"),
      import("../src/modules/store/description-fitment.server")]);
    queries = queriesModule;
    catalog = catalogModule;
    enrichments = enrichmentModule;
    fitments = fitmentModule;
    const [overrideModule, imageModule, referenceModule, specModule, fitmentOverrideModule] = await Promise.all([import("../src/modules/store/product-overrides"),
      import("../src/modules/store/product-images"), import("../src/modules/store/product-references"), import("../src/modules/store/product-specs"),
      import("../src/modules/store/product-fitments")]);
    // The page's loaders of the admin's edits, as the metadata reads them.
    pageAdminContent = async itemId => {
      const [override, uploads, references, specs, fitmentOverrides] = await Promise.all([overrideModule.getItemOverride(itemId), imageModule.getItemImages(itemId),
        referenceModule.getItemReferences(itemId), specModule.getItemSpecs(itemId), fitmentOverrideModule.getItemFitments(itemId)]);
      return hasAdminContent({ override, images: uploads.images, specs, references, addedVehicles: fitmentOverrides.added });
    };
    closeDb = () => db.end();
    // Admin content (#664): signal-less rows whose product carries an admin edit. Sources first, so the follow-sources
    // trigger has no edit to project while they are linked.
    const adminKeys = ["adminName", "adminDescription", "adminShort", "adminImage", "adminSpec", "adminRef", "adminVehicle", "adminSeoOnly", "adminHideOnly", "adminBlankName", "adminSecondary", "adminSecondaryRow"];
    for (const [index, key] of adminKeys.entries()) await item(key, { code: `ADM ${9000 + index}`, brand: "ADMINMARKA" });
    const product: Record<string, string> = {};
    for (const key of adminKeys.filter(key => key !== "adminSecondaryRow")) {
      product[key] = (await schema.pool.query<{ id: string }>(`INSERT INTO products(brand,part_number,name,brand_label,code) VALUES('ADMINMARKA',$1,$2,'ADMINMARKA',$3) RETURNING id::text`,
        [key.toUpperCase(), `ADM ${key}`, key])).rows[0].id;
      await schema.pool.query("INSERT INTO product_sources(supplier_item_id,product_id) VALUES($1,$2)", [ids[key], product[key]]);
    }
    const override = (key: string, columns: string, values: string) => schema.pool.query(`INSERT INTO product_overrides(product_id,${columns}) VALUES($1,${values})`, [product[key]]);
    // A grouped secondary row shares its primary's product: only the primary is listed, once.
    await schema.pool.query("INSERT INTO product_sources(supplier_item_id,product_id) VALUES($1,$2)", [ids.adminSecondaryRow, product.adminSecondary]);
    await schema.pool.query("INSERT INTO product_offers(item_id,primary_id) VALUES($1,$1),($2,$1)", [ids.adminSecondary, ids.adminSecondaryRow]);
    await override("adminSecondary", "short_description", "'Kısa'");
    // Only a line break: neither the SQL nor the page counts it.
    await override("adminBlankName", "name", "E'\\n'");
    await override("adminName", "name", "'Yönetici adı'");
    await override("adminDescription", "description", "'Yönetici açıklaması'");
    await override("adminShort", "short_description", "'Kısa açıklama'");
    // 101 is a category with a listed product already; 102 and 200 would count as a direct category of their own.
    await override("adminSeoOnly", "seo_title,seo_description,category_id", "'SEO başlığı','SEO açıklaması',101");
    const media = (await schema.pool.query<{ id: string }>(`INSERT INTO product_media_objects(bucket,object_key,sha256,content_type,size_bytes,source_url)
      VALUES('product-media','products/ad/admin.webp',$1,'image/webp',1000,'https://example.test/a.webp') RETURNING id::text`, ["a".repeat(64)])).rows[0].id;
    await schema.pool.query("INSERT INTO product_override_images(product_id,media_id,position,width,height) VALUES($1,$2,0,600,400)", [product.adminImage, media]);
    await schema.pool.query(`INSERT INTO product_override_specs(product_id,action,key,value) VALUES($1,'set','Genişlik','10 mm'),($2,'hide','Boy',NULL)`, [product.adminSpec, product.adminHideOnly]);
    await schema.pool.query(`INSERT INTO product_override_references(product_id,kind,action,brand,number) VALUES($1,'oem','add','VW','1K0 129 620'),($2,'oem','hide','VW','1K0 129 621')`,
      [product.adminRef, product.adminHideOnly]);
    await schema.pool.query(`INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,search_text)
      VALUES(900,10,'1.6',1600,'Petrol','Benzin',100,74,'2000-01-01','golf')`);
    await schema.pool.query("INSERT INTO product_override_fitments(product_id,vehicle_type_id,mode) VALUES($1,900,'add')", [product.adminVehicle]);
    await schema.pool.query("INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,search_text) VALUES(901,10,'1.8',1800,'Petrol','Benzin',120,88,'2000-01-01','golf')");
    await schema.pool.query("INSERT INTO product_override_fitments(product_id,vehicle_type_id,mode) VALUES($1,901,'remove')", [product.adminHideOnly]);
    await schema.pool.query("INSERT INTO product_override_image_settings(product_id,hide_automatic) VALUES($1,true)", [product.adminHideOnly]);
    // #674: a make with a series but no fitted product of either source.
    await schema.pool.query("INSERT INTO vehicle_brands(id,name,display_name) VALUES(3,'OPEL','OPEL'); INSERT INTO vehicle_models(id,brand_id,name) VALUES(30,3,'ASTRA J')");
  });
  after(async () => { await closeDb?.(); await schema?.drop(); });

  test("the product files list each listed product exactly once", async () => {
    const listed = (await allChunks()).map(row => row.id);
    assert.equal(new Set(listed).size, listed.length);
    assert.deepEqual(listed.sort(), [ids.listed, ids.dinamik, ids.primary, ids.store, ids.fitOnly, ids.offerPrimary, ids.groupPrimary,
      ids.adminName, ids.adminDescription, ids.adminShort, ids.adminImage, ids.adminSpec, ids.adminRef, ids.adminVehicle, ids.adminSecondary].sort());
  });

  test("the priority tier is the in-stock, enriched subset; priority and rest are disjoint and together the untiered list (#1938)", async () => {
    const setStock = (key: string, stok: number) => schema.pool.query(`UPDATE supplier_items SET stock_data=jsonb_build_object('stok',$2::int) WHERE id=$1`, [ids[key], stok]);
    const split = async () => ({ priority: new Set((await allChunks("priority")).map(row => row.id)), rest: new Set((await allChunks("rest")).map(row => row.id)) });
    const whole = new Set((await allChunks()).map(row => row.id));
    const link = `INSERT INTO product_enrichment_shared_links(supplier_item_id,supplier_code,supplier_brand,donor_item_id,donor_oem,status,imported_at) VALUES($1,'FEB 175566','FEBI',$2,'','complete',now())`;
    try {
      let tiers = await split();
      assert.ok(tiers.priority.has(ids.listed), "enriched and in stock");
      assert.ok(tiers.priority.has(ids.store), "a store row in stock");
      assert.ok(tiers.rest.has(ids.primary), "in stock but only a supplier OEM, no enrichment");
      assert.ok(tiers.rest.has(ids.fitOnly), "description fitment only");
      assert.ok(tiers.rest.has(ids.adminName), "admin content only");
      // Enriched but no supplier has it in stock: indexable, so still in the untiered list, but not a priority page.
      await setStock("listed", 0);
      tiers = await split();
      assert.ok(tiers.rest.has(ids.listed) && !tiers.priority.has(ids.listed));
      // A grouped primary out of stock whose offer is in stock counts as in stock; both out leaves it in the rest.
      await schema.pool.query(link, [ids.offerPrimary, ids.listed]);
      await setStock("offerPrimary", 0);
      tiers = await split();
      assert.ok(tiers.priority.has(ids.offerPrimary), "the in-stock offer carries the primary");
      await setStock("offerSecondary", 0);
      assert.ok((await split()).rest.has(ids.offerPrimary));
      await schema.pool.query("UPDATE store_products SET stock=0 WHERE id=$1", [ids.store]);
      tiers = await split();
      assert.ok(tiers.rest.has(ids.store) && !tiers.priority.has(ids.store));
      for (const [tier, set] of Object.entries(tiers)) for (const id of set) assert.ok(whole.has(id), `${tier} ${id} is indexable`);
      assert.equal([...tiers.priority].filter(id => tiers.rest.has(id)).length, 0, "disjoint");
      assert.deepEqual([...tiers.priority, ...tiers.rest].sort(), [...(await allChunks()).map(row => row.id)].sort(), "together the untiered list");
    } finally {
      await schema.pool.query(`UPDATE supplier_items SET stock_data='{"stok":2}'`);
      await schema.pool.query("UPDATE store_products SET stock=3");
      await schema.pool.query("DELETE FROM product_enrichment_shared_links WHERE supplier_item_id=$1", [ids.offerPrimary]);
    }
    const untiered = queries.indexableProductsSql({ supplier: "i.id", store: "p.id" });
    assert.ok(!untiered.includes("commerce_supplier_in_stock") && !untiered.includes("p.stock"), "IndexNow and the feed see every indexable page");
    assert.ok(queries.indexableProductsSql({ supplier: "i.id", store: "p.id" }, { tier: "priority" }).includes("commerce_supplier_in_stock"));
  });

  test("a supplier row without a price is not listed and its page is noindex (#1742)", async () => {
    assert.ok(queries.indexableProductsSql({ supplier: "i.id", store: "p.id" }).includes(pricedSql));
    const listed = new Set((await allChunks()).map(row => row.id));
    for (const key of ["noCost", "anomaly"]) {
      assert.ok(!listed.has(ids[key]), `${key} is not listed`);
      assert.equal(await queries.productPriced(ids[key]), false, key);
      // It has content (a supplier OEM): the price alone keeps it out.
      assert.equal(productIndexable({ supplier: "basbug", source: "supplier" }, { enrichment: false, descriptionFitment: false, supplierOem: true, adminContent: false }, false), false);
    }
    assert.equal(await queries.productPriced(ids.listed), true);
    // A cost-less primary is priced through its priced offer.
    assert.equal(await queries.productPriced(ids.groupPrimary), true);
    assert.ok(listed.has(ids.groupPrimary));
    // A dismissed anomaly no longer counts.
    await schema.pool.query("UPDATE supplier_price_anomalies SET status='dismissed' WHERE supplier_item_id=$1", [ids.anomaly]);
    assert.ok((await allChunks()).some(row => row.id === ids.anomaly));
    await schema.pool.query("UPDATE supplier_price_anomalies SET status='open' WHERE supplier_item_id=$1", [ids.anomaly]);
  });

  test("a listed product's address is the page's canonical one, overrides and store rows included", async () => {
    const rows = await allChunks();
    assert.equal(rows.length, 15);
    for (const row of rows) {
      const product = await catalog.getStorefrontProduct(row.id);
      assert.ok(product, row.id);
      assert.equal(row.path, productPath(product), row.id);
    }
    assert.equal(rows.find(row => row.id === ids.listed)?.path, `/urun/ozel-marka-yag-filtresi-genel-${productShortId(ids.listed)}`);
    // An all-caps admin name is shown as written, so the sitemap, the card and the page agree; supplier rows keep the readable name.
    const listed = await catalog.getStorefrontProduct(ids.listed);
    assert.equal(listed?.name_overridden, true);
    assert.equal(shownProductName(listed!), "YAG FILTRESI GENEL");
    assert.equal((await catalog.getStorefrontProduct(ids.dinamik))?.name_overridden, false);
    assert.equal(rows.find(row => row.id === ids.store)?.path, `/urun/bosch-magaza-parca-${productShortId(ids.store)}`);
  });

  test("each listed address's short id leads back to its product; a full uuid is read as it is (#1850)", async () => {
    const { productIdForSegment } = await import("../src/modules/store/product-key.server");
    for (const row of await allChunks()) assert.equal(await productIdForSegment(row.path.slice("/urun/".length)), row.id, row.path);
    assert.equal(await productIdForSegment(`eski-adres-${ids.listed}`), ids.listed);
    assert.equal(await productIdForSegment("fren-balatasi-00000000000"), null);
    assert.equal(await productIdForSegment("fren-balatasi"), null);
  });

  test("a product is in the sitemap exactly when its page is indexable", async () => {
    const listed = new Set((await allChunks()).map(row => row.id));
    for (const [key, id] of Object.entries(ids)) {
      const { product } = await catalog.getStoreProduct(id);
      // The page's loaders: its enrichment, the description's models, the OEM it shows and the admin's edits.
      const indexable = product ? productIndexable(product, productContent({
        enrichment: await enrichments.getProductEnrichment({ id: product.id, code: product.code, brand: product.brand }),
        descriptionModels: await fitments.getDescriptionFitments(product.id), oem: product.oem, adminContent: await pageAdminContent(product.id) }), await pagePriced(product)) : false;
      assert.equal(indexable, listed.has(id), `${key}: page indexable ⇔ in the sitemap`);
    }
  });

  test("lastmod is the newer of the row's change and its enrichment import", async () => {
    const rows = new Map((await allChunks()).map(row => [row.id, row.lastmod]));
    const expected = async (sql: string, id: string) => (await schema.pool.query<{ at: string }>(
      `SELECT to_char((${sql}) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at`, [id])).rows[0].at;
    assert.equal(rows.get(ids.listed), await expected("SELECT imported_at FROM product_enrichment_shared_links WHERE supplier_item_id=$1", ids.listed));
    assert.equal(rows.get(ids.dinamik), await expected("SELECT changed_at FROM supplier_items WHERE id=$1", ids.dinamik));
    assert.equal(rows.get(ids.store), await expected("SELECT updated_at FROM store_products WHERE id=$1", ids.store));
    for (const value of rows.values()) assert.match(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    // Description fitments (#767): the row's own, and those of a grouped offer, both through derived_at.
    assert.equal(rows.get(ids.fitOnly), await expected("SELECT derived_at FROM product_model_fitments WHERE supplier_item_id=$1", ids.fitOnly));
    assert.equal(rows.get(ids.offerPrimary), await expected("SELECT derived_at FROM product_model_fitments WHERE supplier_item_id=$1", ids.offerSecondary));
  });

  test("an admin edit, a price edit included, advances lastmod (#767)", async () => {
    const productOf = async (key: string) => (await schema.pool.query<{ product_id: string }>("SELECT product_id::text FROM product_sources WHERE supplier_item_id=$1", [ids[key]])).rows[0].product_id;
    const lastmod = async (key: string) => (await allChunks()).find(row => row.id === ids[key])?.lastmod;
    const before = await lastmod("adminImage");
    await schema.pool.query("INSERT INTO product_override_changes(product_id,field,new_value,changed_at) VALUES($1,'image_removed','x','2030-01-01T00:00:00Z')", [await productOf("adminImage")]);
    assert.equal(await lastmod("adminImage"), "2030-01-01T00:00:00Z");
    assert.notEqual(before, await lastmod("adminImage"));
    await schema.pool.query("INSERT INTO product_override_changes(product_id,field,new_value,changed_at) VALUES($1,'price_kurus','500','2030-01-02T00:00:00Z')", [await productOf("adminRef")]);
    assert.equal(await lastmod("adminRef"), "2030-01-02T00:00:00Z");
  });

  test("categories: those with listed products and their ancestors, legacy categories included", async () => {
    assert.deepEqual((await queries.loadCategorySlugs()).sort(), ["balata-101", "fren", "fren-sistemi-100"]);
  });

  test("makes: only makes with a fitted product, engine-level or read from a description (#674)", async () => {
    // VOLKSWAGEN has description fits only (product_model_fitments), ALFA ROMEO engine-level ones only, OPEL none.
    assert.deepEqual(await queries.loadMakeSlugs(), ["volkswagen", "alfa-romeo"]);
  });

  test("hidden description models (#661) leave the index signal and the make file; a hide is no admin content", async () => {
    const productOf = async (keys: string[]) => {
      const id = (await schema.pool.query<{ id: string }>(`INSERT INTO products(brand,part_number,name,brand_label,code) VALUES('TEST',$1,$1,'TEST',$1) RETURNING id::text`,
        [keys.join("-")])).rows[0].id;
      for (const key of keys) await schema.pool.query("INSERT INTO product_sources(supplier_item_id,product_id) VALUES($1,$2)", [ids[key], id]);
      return id;
    };
    const hide = (productId: string) => schema.pool.query(`INSERT INTO product_override_fitment_hides(product_id,kind,model_id,label)
      VALUES($1,'description_model',10,'VOLKSWAGEN GOLF IV')`, [productId]);
    // fitOnly's only model, and the one offerPrimary shows through its secondary offer.
    await hide(await productOf(["fitOnly"]));
    await hide(await productOf(["offerPrimary", "offerSecondary"]));
    // A product whose only edits are hide decisions stays without admin content.
    const hideOnly = (await schema.pool.query<{ product_id: string }>("SELECT product_id::text FROM product_sources WHERE supplier_item_id=$1", [ids.adminHideOnly])).rows[0].product_id;
    await schema.pool.query(`INSERT INTO product_override_fitment_hides(product_id,kind,source_key,label) VALUES($1,'source_model','GOLF','GOLF')`, [hideOnly]);
    assert.equal(await pageAdminContent(ids.adminHideOnly), false);
    const listed = new Set((await allChunks()).map(row => row.id));
    assert.ok(!listed.has(ids.fitOnly) && !listed.has(ids.offerPrimary) && !listed.has(ids.adminHideOnly));
    // The 15 listed rows (canonical-address test) less fitOnly and offerPrimary; adminHideOnly was never listed.
    assert.equal(listed.size, 13);
    for (const [key, id] of Object.entries(ids)) {
      const { product } = await catalog.getStoreProduct(id);
      const indexable = product ? productIndexable(product, productContent({
        enrichment: await enrichments.getProductEnrichment({ id: product.id, code: product.code, brand: product.brand }),
        descriptionModels: await fitments.getDescriptionFitments(product.id), oem: product.oem, adminContent: await pageAdminContent(product.id) }), await pagePriced(product)) : false;
      assert.equal(indexable, listed.has(id), `${key}: page indexable ⇔ in the sitemap`);
    }
    // VOLKSWAGEN's description fits are all hidden now.
    assert.deepEqual(await queries.loadMakeSlugs(), ["alfa-romeo"]);
  });

  test("the address follows the label's master brand name (#811); an unmapped label keeps its address", async () => {
    const pathOf = async () => (await allChunks()).find(row => row.id === ids.dinamik)?.path;
    const before = await pathOf();
    assert.equal(before, `/urun/sachs-dinamik-parca-${productShortId(ids.dinamik)}`);
    // A master brand whose name is the label itself leaves the address as it was.
    const brand = (await schema.pool.query<{ id: string }>("INSERT INTO brands(key,name) VALUES('SACHSTEST','SACHS') RETURNING id::text")).rows[0].id;
    await schema.pool.query(`INSERT INTO supplier_brands(supplier,label,brand_id) VALUES('dinamik','SACHS',$1)
      ON CONFLICT (supplier,label) DO UPDATE SET brand_id=EXCLUDED.brand_id`, [brand]);
    assert.equal(await pathOf(), before);
    await schema.pool.query("UPDATE brands SET name='ZF SACHS' WHERE id=$1", [brand]);
    const after = await pathOf();
    assert.notEqual(after, before);
    assert.equal(after, productPath((await catalog.getStorefrontProduct(ids.dinamik))!));
    assert.match(after!, /^\/urun\/zf-sachs-/);
  });

  test("price-only cards are not listed and their page is noindex (#1742)", async () => {
    const priceOnly = async (key: string, code: string) => {
      ids[key] = (await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
        product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
        VALUES('dinamik',$1,'PRICE','ALL',$2,$3,'{"nf":100}',NULL,1,1,0,false,'present',now()-interval '10 days',now()-interval '1 hour',now()-interval '1 hour')
        RETURNING id::text`, [dinamik, code, { stokKodu: code, marka: "TRW" }])).rows[0].id;
    };
    await priceOnly("priceOnly", "TRW DF4185");
    await priceOnly("priceOnlyBare", "TRW DF0001");
    await schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload)
      VALUES($1,'TRW DF4185','TRW','https://example.test/p','test','TRW','DF4185','{"specifications":[],"oemNumbers":{},"crossReferences":{},"vehicles":[]}')`, [ids.priceOnly]);
    await schema.pool.query(`INSERT INTO product_enrichment_shared_links(supplier_item_id,supplier_code,supplier_brand,donor_item_id,donor_oem,status,imported_at)
      VALUES($1,'TRW DF4185','TRW',$1,'','complete',now()-interval '2 hours')`, [ids.priceOnly]);
    await schema.pool.query("INSERT INTO product_source_categories(supplier_item_id,source,category_id) VALUES($1,'trodo',100),($1,'trodo',102)", [ids.priceOnly]);
    await schema.pool.query("SELECT storefront_price_only_refresh()");
    const rows = await allChunks();
    assert.ok(!rows.some(row => row.id === ids.priceOnly));
    assert.ok(!rows.some(row => row.id === ids.priceOnlyBare));
    // Same rule as the page.
    const inSitemap = new Set(rows.map(row => row.id));
    for (const [key, id] of Object.entries(ids)) {
      const { product } = await catalog.getStoreProduct(id);
      const indexable = product ? productIndexable(product, productContent({
        enrichment: await enrichments.getProductEnrichment({ id: product.id, code: product.code, brand: product.brand }),
        descriptionModels: await fitments.getDescriptionFitments(product.id), oem: product.oem, adminContent: await pageAdminContent(product.id) }), await pagePriced(product)) : false;
      assert.equal(indexable, inSitemap.has(id), `${key}: page indexable ⇔ in the sitemap`);
    }
    // Hidden by an admin: no card, no sitemap entry.
    await schema.pool.query("INSERT INTO commerce_item_overrides(supplier_item_id,product_id,hidden) VALUES($1,$1,true)", [ids.priceOnly]);
    assert.ok(!(await allChunks()).some(row => row.id === ids.priceOnly));
    await schema.pool.query("DELETE FROM commerce_item_overrides WHERE supplier_item_id=$1", [ids.priceOnly]);
  });
});
