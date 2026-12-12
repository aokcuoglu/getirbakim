import assert from "node:assert/strict";
import { productShortId } from "../src/modules/seo/product-id";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { after, before, describe, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { syncSharedLinks } from "./test-helpers/shared-links";
import { descriptionLimit, feedDisabledReason, feedDropGuard, feedEnabled, feedFileKey, feedItem, feedManifestKey, feedPublishDecision,
  feedListing, feedProductType, feedSkipReason, merchantCategoryId, minimumImageSide, parseManifest, renderFeedFooter, renderFeedHeader, renderFeedItem, titleLimit, xmlText,
  type FeedSource } from "../src/modules/seo/merchant-feed";
import { feedImageDenylist } from "../src/modules/seo/feed-image-denylist";
import { imageIssueKind, mergeDenylist, parseMerchantIssues, renderDenylistEntries } from "../src/modules/seo/merchant-issues";
import { feedImageExcluded, feedImageRules, feedRulesActive, type FeedImageRules } from "../src/modules/seo/feed-image-rules";
import { offerAvailability, outOfStockLabel, productOffer, unconfirmedStockLabel, type ProductJsonLdInput } from "../src/modules/seo/structured-data";
import { productPath } from "../src/modules/seo/product-path";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";
import type { FeedStore } from "../src/modules/seo/merchant-feed.server";

// The product feed (#643): the pure item builder and XML, then the chunk loader and a whole run against an isolated copy
// of the schema with an in-memory store. Nothing is written to the shared database's tables or to object storage.

const base = "https://getirbakim.com";
const now = new Date("2026-11-17T10:00:00Z");
const row: FeedSource = {
  id: "0b6f4c2e-1111-4a5b-8c9d-000000000001", supplier: "basbug", source: "supplier", code: "BOS 0986479C20", name: "FREN DISKI ON",
  name_overridden: false, description: "Havalandırmalı ön fren diski", oem: "1K0 615 301", display_brand: "BOSCH", display_code: "BOSCH 0986479C20",
  price_kurus: 124950, available: true, stock_label: "Tedarikçide mevcut", pricing_snapshot: { source: "supplier" },
  image: { src: "/api/product-media/9db4f695-185e-4d35-b8e4-190bfb549e91", width: 800, height: 600 }, gtin: null, productType: ["Fren Sistemi", "Fren Diski"], supplierGroup: [],
};
const item = (changes: Partial<FeedSource>) => feedItem({ ...row, ...changes }, base, now);

describe("feed items", () => {
  test("an in-stock row: price in TRY with two decimals, canonical link, absolute image, identity fields", () => {
    const entry = item({})!;
    assert.equal(entry.id, row.id);
    assert.equal(entry.price, "1249.50 TRY");
    assert.equal(entry.availability, "in_stock");
    assert.equal(entry.condition, "new");
    assert.equal(entry.link, `${base}${productPath(row)}`);
    assert.equal(entry.imageLink, `${base}/api/product-media/9db4f695-185e-4d35-b8e4-190bfb549e91`);
    assert.equal(entry.brand, "BOSCH");
    assert.equal(entry.mpn, "0986479C20");
    assert.equal(entry.gtin, undefined);
    assert.equal(entry.identifierExists, undefined);
    assert.equal(entry.googleProductCategory, merchantCategoryId);
    assert.equal(entry.productType, "Fren Sistemi > Fren Diski");
    assert.match(entry.title, /^BOSCH .*0986479C20$/);
    assert.match(entry.description, /^BOSCH 0986479C20 .*OEM: 1K0 615 301\./);
  });

  test("a known English supplier name: Turkish title and link (#915)", () => {
    const entry = item({ name: "BRAKE DISC" })!;
    assert.match(entry.title, /^BOSCH Fren Diski 0986479C20$/);
    assert.equal(entry.link, `${base}/urun/bosch-fren-diski-${productShortId(row.id)}`);
  });

  describe("campaign price (#1908)", () => {
    const campaign = { source: "override", price_kind: "sale", list_price_kurus: 124950, sale_until: "2026-11-20T21:00:00Z" };
    const shown = { price_kurus: 99900, pricing_snapshot: campaign, discount: { referenceKurus: 120000, since: "2026-11-15" } };

    test("the strike is shown: price is the lawful reference, sale_price the campaign price, with the Istanbul interval", () => {
      const entry = item(shown)!;
      assert.equal(entry.price, "1200.00 TRY");
      assert.equal(entry.salePrice, "999.00 TRY");
      assert.equal(entry.salePriceEffectiveDate, "2026-11-15T00:00+0300/2026-11-21T00:00+0300");
      const xml = renderFeedItem(entry);
      assert.match(xml, /<g:price>1200\.00 TRY<\/g:price><g:sale_price>999\.00 TRY<\/g:sale_price><g:sale_price_effective_date>2026-11-15T00:00\+0300\/2026-11-21T00:00\+0300<\/g:sale_price_effective_date><g:brand>/);
      assert.doesNotMatch(xml, /1249\.50/);
    });

    test("the end is rounded down to the minute", () => {
      const entry = item({ ...shown, pricing_snapshot: { ...campaign, sale_until: "2026-11-20T20:59:59.900Z" } })!;
      assert.equal(entry.salePriceEffectiveDate, "2026-11-15T00:00+0300/2026-11-20T23:59+0300");
    });

    test("no strike, no sale_price: the selling price alone", () => {
      const plain = (changes: Partial<FeedSource>) => {
        const entry = item({ ...shown, ...changes })!;
        assert.equal(entry.price, "999.00 TRY");
        assert.ok(!("salePrice" in entry) && !("salePriceEffectiveDate" in entry));
        assert.doesNotMatch(renderFeedItem(entry), /sale_price/);
      };
      plain({ discount: undefined });
      plain({ pricing_snapshot: { price_kind: "sale", list_price_kurus: 124950 } });
      plain({ pricing_snapshot: { ...campaign, sale_until: "2026-11-17T09:00:00Z" } });
      plain({ pricing_snapshot: { ...campaign, sale_until: now.toISOString() } });
      plain({ discount: { referenceKurus: 99900, since: "2026-11-15" } });
      plain({ discount: { referenceKurus: 90000, since: "2026-11-15" } });
      plain({ pricing_snapshot: { source: "override", price_kind: "fixed" } });
      assert.ok(!renderFeedItem(item({})!).includes("sale_price"));
    });

    test("a discount that starts at or after the campaign's end sends no sale fields", () => {
      const entry = item({ ...shown, discount: { referenceKurus: 120000, since: "2026-11-21" } })!;
      assert.equal(entry.price, "999.00 TRY");
      assert.equal(entry.salePrice, undefined);
    });
  });

  test("no brand: no brand field, identifier_exists=no without a GTIN; a GTIN is written when known", () => {
    const unbranded = item({ display_brand: "Belirtilmemiş", display_code: "XY 123" })!;
    assert.equal(unbranded.brand, undefined);
    assert.equal(unbranded.identifierExists, "no");
    assert.equal(unbranded.mpn, "XY 123");
    assert.equal(item({ display_code: "   " })!.mpn, undefined);
    assert.equal(item({ display_code: "A".repeat(90) })!.mpn, "A".repeat(70));
    assert.doesNotMatch(unbranded.title, /Belirtilmemiş/);
    const barcoded = item({ display_brand: "Belirtilmemiş", gtin: "4006381333931" })!;
    assert.equal(barcoded.gtin, "4006381333931");
    assert.equal(barcoded.identifierExists, undefined);
  });

  test("rows that stay out, with their reason", () => {
    const cases: [Partial<FeedSource>, string][] = [
      [{ supplier: "demo" }, "demo"],
      [{ price_kurus: null }, "noPrice"],
      [{ price_kurus: 0 }, "noPrice"],
      [{ image: null }, "noImage"],
      [{ image: { src: "/a", width: minimumImageSide - 1, height: 600 } }, "noImage"],
      [{ stock_label: unconfirmedStockLabel }, "notAvailable"],
      [{ available: false, stock_label: outOfStockLabel }, "notAvailable"],
      [{ available: false, stock_label: "Stok bilgisi güncelleniyor" }, "notAvailable"],
      [{ unavailable: true }, "notAvailable"],
    ];
    for (const [changes, reason] of cases) {
      assert.equal(feedSkipReason({ ...row, ...changes }), reason, JSON.stringify(changes));
      assert.equal(item(changes), null, JSON.stringify(changes));
    }
    assert.equal(feedSkipReason({ ...row, image: { src: "/a", width: minimumImageSide, height: minimumImageSide } }), null);
  });

  test("the feed's availability follows the page's Offer rule", () => {
    const labels = ["Tedarikçide mevcut", "Diğer depoda mevcut", unconfirmedStockLabel, outOfStockLabel, "Stok bilgisi güncelleniyor", "Stok bilgisi bulunamadı"];
    for (const available of [true, false]) for (const stockLabel of labels) for (const priceKurus of [null, 0, 100]) for (const unavailable of [false, true]) {
      const input: ProductJsonLdInput = { path: "/urun/x", supplier: "basbug", name: "x", sku: "x", mpn: "x", brand: "x", images: [], priceKurus, available, stockLabel, unavailable, shippingKurus: 0 };
      const offer = productOffer(input, base, now);
      const availability = offerAvailability(input);
      assert.equal(offer === null, availability === null);
      if (offer) assert.equal(offer.availability, availability === "in_stock" ? "https://schema.org/InStock" : "https://schema.org/OutOfStock");
      const inFeed = feedSkipReason({ ...row, price_kurus: priceKurus, available, stock_label: stockLabel, unavailable }) === null;
      assert.equal(inFeed, availability === "in_stock", `${available} ${stockLabel} ${priceKurus} ${unavailable}`);
    }
  });

  test("XML: escaped text, control characters dropped, title and description within Google's limits", () => {
    assert.equal(xmlText("A & B <C> \"d\" 'e'"), "A &amp; B &lt;C&gt; &quot;d&quot; &apos;e&apos;");
    assert.equal(xmlText("a\u0000b\u0007c\u000Bd\tline\n\uD800e"), "abcd\tline\ne");
    const long = item({ name: `${"UZUN PARCA ADI ".repeat(30)}SON`, description: "Çok uzun açıklama metni. ".repeat(100) })!;
    assert.ok(long.title.length <= titleLimit, `${long.title.length}`);
    assert.ok(long.description.length <= descriptionLimit, `${long.description.length}`);
    const xml = renderFeedHeader(base) + renderFeedItem(item({ name: "FILTRE & CONTA <SET>\u0001" })!) + renderFeedFooter();
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<rss version="2\.0" xmlns:g="http:\/\/base\.google\.com\/ns\/1\.0">\n<channel>\n/);
    assert.match(xml, /<g:title>[^<]*&amp; [^<]*&lt;[^<]*&gt;[^<]*<\/g:title>/);
    assert.doesNotMatch(xml, /\u0001/);
    assert.match(xml, /<g:price>1249\.50 TRY<\/g:price>/);
    assert.match(xml, /<g:google_product_category>899<\/g:google_product_category>/);
    assert.doesNotMatch(xml, /<g:sale_price>|<g:gtin>|<g:shipping>/);
    assert.ok(xml.endsWith("</channel>\n</rss>\n"));
  });

  test("drop guard and publish decision; a snapshot checkout publishes the empty feed on purpose", () => {
    assert.equal(feedDropGuard(0, 0), true);
    assert.equal(feedDropGuard(100, 0), true);
    assert.equal(feedDropGuard(101, 50), false);
    assert.equal(feedDropGuard(1000, 500), true);
    assert.equal(feedDropGuard(1000, 499), false);
    assert.deepEqual(feedPublishDecision({ previousItems: 1000, items: 900, checkoutMode: "live", force: false }), { publish: true });
    const refused = feedPublishDecision({ previousItems: 1000, items: 10, checkoutMode: "live", force: false });
    assert.equal(refused.publish, false);
    assert.deepEqual(feedPublishDecision({ previousItems: 1000, items: 10, checkoutMode: "live", force: true }), { publish: true, note: "drop guard overridden with --force" });
    const snapshot = feedPublishDecision({ previousItems: 1000, items: 0, checkoutMode: "snapshot", force: false });
    assert.equal(snapshot.publish, true);
    assert.match(snapshot.publish ? snapshot.note ?? "" : "", /snapshot/);
  });

  test("file names, staging and the run's preconditions", () => {
    assert.equal(feedFileKey("google.xml.gz"), "feeds/google.xml.gz");
    for (const bad of ["google.xml", "constructor", "__proto__", "../google.xml.gz", "google.json"]) assert.equal(feedFileKey(bad), null, bad);
    assert.equal(feedManifestKey, "feeds/google.json");
    const original = process.env.APP_ENV;
    try {
      process.env.APP_ENV = "staging";
      assert.equal(feedEnabled(), false);
      process.env.APP_ENV = "production";
      assert.equal(feedEnabled(), true);
    } finally {
      if (original === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = original;
    }
    assert.equal(feedDisabledReason({ APP_ENV: "staging", SITE_URL: base, S3_BUCKET: "b" }), "APP_ENV is staging");
    assert.equal(feedDisabledReason({ APP_ENV: "production", S3_BUCKET: "b" }), "SITE_URL is not set");
    assert.equal(feedDisabledReason({ APP_ENV: "production", SITE_URL: base }), "S3_BUCKET is not set");
    assert.equal(feedDisabledReason({ APP_ENV: "production", SITE_URL: base, S3_BUCKET: "b" }), null);
    assert.equal(parseManifest(null), null);
    assert.equal(parseManifest("not json"), null);
    assert.equal(parseManifest('{"items":12}')?.items, 12);
  });
});

describe("feed product_type and title (#1940)", () => {
  const typed = (changes: Partial<FeedSource>) => ({ ...row, productType: [], ...changes });
  test("product_type: the category path first, then Dinamik's group and type, then a keyword the name starts with", () => {
    assert.equal(feedProductType(row), "Fren Sistemi > Fren Diski");
    assert.equal(feedProductType(typed({ name: "Z ROT DEMIRI", supplierGroup: ["ON TAKIM", "Z-ROT"] })), "Ön Takım > Z-Rot");
    assert.equal(feedProductType(typed({ name: "XYZ PARCA", supplierGroup: ["ON TAKIM", "ROT BASI"] })), "Ön Takım > Rot Başı");
    assert.equal(feedProductType(typed({ name: "Z ROT DEMIRI" })), "Viraj askı rotları");
    assert.equal(feedProductType(typed({ name: "ROTBASI SOL LACETTI", display_brand: "RIW" })), "Rot başları");
    assert.equal(feedProductType(typed({ name: "RIW Rot Başı Sol", display_brand: "RIW" })), "Rot başları");
    assert.equal(feedProductType(typed({ name: "MOTOR KULAK TAKOZU ON" })), "Motor takozları");
    assert.equal(feedProductType(typed({ name: "ON FREN BALATASI" })), "Fren balataları");
    assert.equal(feedProductType(typed({ name: "XYZ PARCA" })), "");
  });
  test("product_type: a keyword inside a longer or different part's name gives nothing", () => {
    for (const name of ["VIRAJ DEMIR LASTIGI", "ALTERNATOR KAYIS GERGISI", "BALATA PIMI", "ABS HALKASI", "MAZOT FILTRE KAPAGI", "IC ROTIL", "SU RADYATOR HORTUMU",
      "ROTILLI SALINCAK", "TERMOSTAT GOVDESI", "MOTOR YAGI SOGUTUCUSU", "FREN DISKI KORUMA SACI", "BALATA SPREYI", "ROT MILI KORUGU", "LAMBDA SENSORU SOKETI", "BUJI KECESI", "TRIGER ZINCIR GERGISI", "ROTIL TAKIMI", "MOTOR TAKOZ BURCU", "EGZOZ MOTOR KULAK TAKOZU", "ON AMORTISOR MOTOR KULAK TAKOZU"])
      assert.equal(feedProductType(typed({ name })), "", name);
  });
  test("product_type: placeholders, values with ' - ', the brand and a repeated type are dropped", () => {
    assert.equal(feedProductType(typed({ name: "XYZ PARCA", supplierGroup: ["E-SATIS", "TAMPON"] })), "Tampon");
    for (const junk of ["E-SATIS", "KONTROL EDILECEK", "DIREKT ATIL", "MUHTELIF", "MUHTELIF II", "ORIJINAL", "ITHAL"])
      assert.equal(feedProductType(typed({ name: "XYZ PARCA", supplierGroup: [junk, junk] })), "", junk);
    assert.equal(feedProductType(typed({ name: "XYZ PARCA", supplierGroup: ["FREN", "A - B"] })), "Fren");
    assert.equal(feedProductType(typed({ name: "XYZ PARCA", supplierGroup: ["BOSCH", "FREN HORTUMU"] })), "Fren Hortumu");
    assert.equal(feedProductType(typed({ name: "XYZ PARCA", supplierGroup: ["AMPUL", "AMPUL"] })), "Ampul");
  });
  test("title: the plain SEO title, never extended with a part type", () => {
    const listed = feedListing(typed({ name: "Z ROT DEMIRI" }));
    assert.match(listed.title, /^BOSCH Z Rot Demiri 0986479C20$/);
    assert.equal(listed.title.includes("–"), false);
  });
});

describe("merchant issue exports (#1940)", () => {
  const id = "7f6ee12b-b725-4e44-ad9b-886b31c56dde";
  const csv = `\uFEFFÖğe Kimliği,Başlık,Sorun başlığı,Sorunla ilgili ek bilgiler\n${id},"ORIJINAL ""Vites"", Aksiyoneri",Resimde tanıtım amaçlı yer paylaşımı,"a, b"\nnot-an-id,X,Taşıtlar,y\n`;
  test("parseMerchantIssues: BOM, quoted fields, non-uuid rows ignored", () => {
    assert.deepEqual(parseMerchantIssues(csv), [{ id, title: 'ORIJINAL "Vites", Aksiyoneri', issue: "Resimde tanıtım amaçlı yer paylaşımı" }]);
    assert.deepEqual(parseMerchantIssues(""), []);
    assert.throws(() => parseMerchantIssues("a,b\n1,2\n"), /Not a Merchant Center export/);
  });
  test("imageIssueKind", () => {
    assert.equal(imageIssueKind({ issue: "Resimde tanıtım amaçlı yer paylaşımı" }), "overlay");
    assert.equal(imageIssueKind({ issue: "Resim kodlaması geçersiz" }), "encoding");
    assert.equal(imageIssueKind({ issue: "Resim işlenmedi" }), null);
    assert.equal(imageIssueKind({ issue: "Taşıtlar" }), null);
  });
  test("mergeDenylist: sorted, one per hash, existing note kept; rendered in the file's format", () => {
    const merged = mergeDenylist([{ sha256: "b".repeat(64), note: "old" }], [{ sha256: "a".repeat(64), note: "new" }, { sha256: "b".repeat(64), note: "dup" }]);
    assert.deepEqual(merged, [{ sha256: "a".repeat(64), note: "new" }, { sha256: "b".repeat(64), note: "old" }]);
    assert.equal(renderDenylistEntries(merged), `  { sha256: "${"a".repeat(64)}", note: "new" },\n  { sha256: "${"b".repeat(64)}", note: "old" },\n`);
  });
});

describe("feed image rules (#1670)", () => {
  const rules: FeedImageRules = {
    sources: [{ host: "marked.test", note: "host" }, { host: "cdn.other.test", pathPrefix: "/wm/", note: "prefix" }],
    sha256: [{ sha256: "a".repeat(64), note: "hash" }],
  };
  const clean = "b".repeat(64);
  test("host: exact and subdomain; not a lookalike suffix", () => {
    assert.equal(feedImageExcluded({ sourceUrl: "https://marked.test/a.jpg", sha256: clean }, rules), true);
    assert.equal(feedImageExcluded({ sourceUrl: "https://img.marked.test/a.jpg", sha256: clean }, rules), true);
    assert.equal(feedImageExcluded({ sourceUrl: "https://notmarked.test/a.jpg", sha256: clean }, rules), false);
    assert.equal(feedImageExcluded({ sourceUrl: "https://example.test/a.jpg", sha256: clean }, rules), false);
  });
  test("pathPrefix narrows a host rule", () => {
    assert.equal(feedImageExcluded({ sourceUrl: "https://cdn.other.test/wm/1.jpg", sha256: clean }, rules), true);
    assert.equal(feedImageExcluded({ sourceUrl: "https://cdn.other.test/plain/1.jpg", sha256: clean }, rules), false);
  });
  test("sha256 excludes regardless of source, also an unparsable or missing source", () => {
    assert.equal(feedImageExcluded({ sourceUrl: "https://example.test/a.jpg", sha256: "a".repeat(64) }, rules), true);
    assert.equal(feedImageExcluded({ sourceUrl: null, sha256: "a".repeat(64) }, rules), true);
    assert.equal(feedImageExcluded({ sourceUrl: "not a url", sha256: clean }, rules), false);
    assert.equal(feedImageExcluded({ sourceUrl: null, sha256: clean }, rules), false);
  });
  test("empty rules exclude nothing and are inactive", () => {
    const empty: FeedImageRules = { sources: [], sha256: [] };
    assert.equal(feedRulesActive(empty), false);
    assert.equal(feedRulesActive(rules), true);
    assert.equal(feedImageExcluded({ sourceUrl: "https://marked.test/a.jpg", sha256: "a".repeat(64) }, empty), false);
  });
  test("the shipped denylist: valid, unique, sorted hashes; used as the sha256 rules, no host rules", () => {
    const hashes = feedImageDenylist.map(entry => entry.sha256);
    assert.ok(hashes.length > 0);
    assert.ok(hashes.every(hash => /^[a-f0-9]{64}$/.test(hash)));
    assert.equal(new Set(hashes).size, hashes.length);
    assert.deepEqual(hashes, [...hashes].sort());
    assert.equal(feedImageRules.sha256, feedImageDenylist);
    assert.equal(feedImageRules.sources.length, 0);
    assert.equal(feedImageExcluded({ sourceUrl: null, sha256: hashes[0] }), true);
  });
});

describe("feed queries and run", () => {
  let schema: Awaited<ReturnType<typeof isolatedSchema>>;
  let feed: typeof import("../src/modules/seo/merchant-feed.server");
  let catalog: typeof import("../src/modules/store/catalog");
  let enrichmentModule: typeof import("../src/modules/store/product-enrichment");
  let closeDb: () => Promise<void>;
  const ids: Record<string, string> = {};
  const [basbug, , dinamik] = storefrontCompanies();
  const env = { SITE_URL: "https://shop.test", S3_BUCKET: "feed-test" };

  type Item = { supplier?: "basbug" | "dinamik"; code: string; brand: string; oe?: string; cost?: number; stock?: number; seenDaysAgo?: number; barcodes?: string[]; group?: [string, string] };
  async function item(key: string, { supplier = "basbug", code, brand, oe, cost = 100, stock = 2, seenDaysAgo = 0, barcodes = [], group }: Item) {
    const product = { uk: brand, ac: `${key} PARCA`, ac2: "", dc: "TL", ...(oe ? { oe } : {}),
      ...group ? { kull7s: group[0], kull8s: group[1] } : {},
      ...Object.fromEntries(barcodes.map((code, index) => [`barkod${index + 1}`, code])) };
    const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,presence,first_seen_at,last_seen_at,changed_at)
      VALUES($1,$2,'G',$3,$4,$5,$6,$7,1,1,1,'present',now()-interval '40 days',now()-$8*interval '1 day'-interval '1 hour',now()-interval '1 hour') RETURNING id::text`,
    [supplier, supplier === "basbug" ? basbug : dinamik, supplier === "basbug" ? "MRK" : "ALL", code, product, { nf: cost }, { stok: stock }, seenDaysAgo]);
    ids[key] = rows[0].id;
  }
  const products: Record<string, string> = {};
  async function productOf(key: string) {
    products[key] = (await schema.pool.query<{ id: string }>(`INSERT INTO products(brand,part_number,name,brand_label,code) VALUES('FEEDMARKA',$1,$1,'FEEDMARKA',$1) RETURNING id::text`,
      [key.toUpperCase()])).rows[0].id;
    await schema.pool.query("INSERT INTO product_sources(supplier_item_id,product_id) VALUES($1,$2)", [ids[key], products[key]]);
  }
  let media = "";
  async function image(key: string, width = 600, height = 400, mediaId = media, position = 0) {
    if (!products[key]) await productOf(key);
    await schema.pool.query("INSERT INTO product_override_images(product_id,media_id,position,width,height) VALUES($1,$2,$3,$4,$5)", [products[key], mediaId, position, width, height]);
  }
  async function mediaObject(name: string, sha: string, sourceUrl: string) {
    return (await schema.pool.query<{ id: string }>(`INSERT INTO product_media_objects(bucket,object_key,sha256,content_type,size_bytes,source_url)
      VALUES('product-media',$1,$2,'image/webp',1000,$3) RETURNING id::text`, [`products/${name}.webp`, sha, sourceUrl])).rows[0].id;
  }
  const allSources = async () => {
    const names = await feed.loadCategoryNames();
    const sources = [];
    let checked = 0, missing = 0;
    for (let index = 0; index < 64; index++) {
      const chunk = await feed.loadFeedChunk(index, names);
      checked += chunk.checked;
      missing += chunk.missing;
      sources.push(...chunk.sources);
    }
    return { sources, checked, missing, byId: new Map(sources.map(source => [source.id, source])) };
  };
  const memoryStore = () => {
    const objects = new Map<string, Buffer>();
    const store: FeedStore = {
      async read(key) { return objects.get(key)?.toString("utf8") ?? null; },
      async write(key, body) { objects.set(key, "text" in body ? Buffer.from(body.text) : await readFile(body.path)); },
    };
    return { objects, store };
  };

  before(async () => {
    schema = await isolatedSchema("merchant_feed_test");
    media = (await schema.pool.query<{ id: string }>(`INSERT INTO product_media_objects(bucket,object_key,sha256,content_type,size_bytes,source_url)
      VALUES('product-media','products/fe/feed.webp',$1,'image/webp',1000,'https://example.test/f.webp') RETURNING id::text`, ["f".repeat(64)])).rows[0].id;
    await schema.pool.query(`INSERT INTO source_categories(source,category_id,parent_id,name,slug,path_ids,source_url,raw) VALUES
      ('trodo',100,NULL,'Fren Sistemi','fren-sistemi','{100}','','{}'),('trodo',101,100,'Balata','balata','{100,101}','','{}')`);
    await schema.pool.query(`INSERT INTO source_category_labels(source,category_id,locale,name,slug) VALUES
      ('trodo',100,'tr','Fren Sistemi','fren-sistemi-100'),('trodo',101,'tr','Balata','balata-101')`);
    // In: image, stock and an OEM (minimum content); an admin barcode and category.
    await item("full", { code: "BOS 0986A11", brand: "BOSCH", oe: "0986A11" });
    await image("full");
    await schema.pool.query("INSERT INTO product_override_references(product_id,kind,action,brand,number) VALUES($1,'ean','add','','4006381333931')", [products.full]);
    await schema.pool.query("INSERT INTO product_overrides(product_id,category_id) VALUES($1,101)", [products.full]);
    // Dinamik barcodes: one valid GTIN (with an invalid code next to it), and two different valid ones (none written).
    await item("barcode", { supplier: "dinamik", code: "SACHS 1000", brand: "SACHS", oe: "1K0 129 620", barcodes: ["5901234123457", "ABC1234"], group: ["ON TAKIM", "ROT BASI"] });
    await image("barcode");
    await item("twoBarcodes", { supplier: "dinamik", code: "SACHS 2000", brand: "SACHS", oe: "1K0 129 621", barcodes: ["5901234123457", "4006381333931"] });
    await image("twoBarcodes");
    // Out: no image, an image under 100 px, no stock, a stale price (no price in live checkout), hidden, no minimum content.
    await item("noImage", { code: "MAH 1", brand: "MAHLE", oe: "111" });
    await item("smallImage", { code: "MAH 2", brand: "MAHLE", oe: "222" });
    await image("smallImage", 80, 80);
    await item("outOfStock", { code: "MAH 3", brand: "MAHLE", oe: "333", stock: 0 });
    await image("outOfStock");
    await item("stale", { code: "MAH 4", brand: "MAHLE", oe: "444", seenDaysAgo: 30 });
    await image("stale");
    await item("hidden", { code: "NGK 5", brand: "NGK", oe: "555" });
    await image("hidden");
    await schema.pool.query("INSERT INTO commerce_item_overrides(supplier_item_id,product_id,hidden) VALUES($1,$1,true)", [ids.hidden]);
    await item("bare", { code: "SOY 6", brand: "SOYLU" });
    // A group of two offers: the primary is listed and sold at the cheaper secondary's price; the secondary has no page.
    await item("groupPrimary", { code: "FEB 7", brand: "FEBI", oe: "777", cost: 100 });
    await item("groupSecondary", { supplier: "dinamik", code: "FEBI 7", brand: "FEBI", cost: 60 });
    await image("groupPrimary");
    await schema.pool.query("INSERT INTO product_offers(item_id,primary_id) VALUES($1,$1),($2,$1)", [ids.groupPrimary, ids.groupSecondary]);
    // A Dinamik price-list-only card with content (#1068): an indexed page, but never in the feed.
    ids.priceOnly = (await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,presence,first_seen_at,last_seen_at,changed_at)
      VALUES('dinamik',$1,'PRICE','ALL','TRW DF4185','{"stokKodu":"TRW DF4185","marka":"TRW"}','{"nf":100}',NULL,1,1,0,'present',now()-interval '40 days',now(),now())
      RETURNING id::text`, [dinamik])).rows[0].id;
    await schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload)
      VALUES($1,'TRW DF4185','TRW','https://example.test/p','test','TRW','DF4185','{"specifications":[],"oemNumbers":{},"crossReferences":{},"vehicles":[]}')`, [ids.priceOnly]);
    await schema.pool.query(`INSERT INTO product_enrichment_shared_links(supplier_item_id,supplier_code,supplier_brand,donor_item_id,donor_oem,status,imported_at)
      VALUES($1,'TRW DF4185','TRW',$1,'','complete',now())`, [ids.priceOnly]);
    await schema.pool.query("INSERT INTO product_source_categories(supplier_item_id,source,category_id) VALUES($1,'trodo',101)", [ids.priceOnly]);
    await schema.pool.query("SELECT storefront_price_only_refresh()");
    const [{ db }, feedModule, catalogModule, productEnrichmentModule] = await Promise.all([import("../src/lib/db"), import("../src/modules/seo/merchant-feed.server"),
      import("../src/modules/store/catalog"), import("../src/modules/store/product-enrichment")]);
    enrichmentModule = productEnrichmentModule;
    feed = feedModule;
    catalog = catalogModule;
    closeDb = () => db.end();
  });
  after(async () => { await closeDb?.(); await schema?.drop(); });

  test("the chunks hold the indexable rows only, once each", async () => {
    const { sources, checked, missing } = await allSources();
    assert.equal(checked, sources.length);
    // The price-only card (#1068) is a listed page (noindex since #1742), neither read nor counted as missing.
    assert.equal((await catalog.getStorefrontProduct(ids.priceOnly))?.price_only, true);
    assert.equal(missing, 0);
    assert.deepEqual(sources.map(source => source.id).sort(), ["full", "barcode", "twoBarcodes", "noImage", "smallImage", "outOfStock", "stale", "groupPrimary"]
      .map(key => ids[key]).sort());
  });

  test("feed items: exactly the in-stock rows with an image, with barcode and category", async () => {
    const { sources, byId } = await allSources();
    const entered = sources.filter(source => feedSkipReason(source) === null).map(source => source.id).sort();
    assert.deepEqual(entered, [ids.full, ids.barcode, ids.twoBarcodes, ids.groupPrimary].sort());
    assert.equal(feedSkipReason(byId.get(ids.noImage)!), "noImage");
    assert.equal(feedSkipReason(byId.get(ids.smallImage)!), "noImage");
    assert.equal(feedSkipReason(byId.get(ids.outOfStock)!), "notAvailable");
    assert.equal(feedSkipReason(byId.get(ids.stale)!), "noPrice");
    assert.equal(byId.get(ids.full)!.gtin, "4006381333931");
    assert.deepEqual(byId.get(ids.full)!.productType, ["Fren Sistemi", "Balata"]);
    assert.equal(byId.get(ids.barcode)!.gtin, "5901234123457");
    assert.deepEqual(byId.get(ids.barcode)!.supplierGroup, ["ON TAKIM", "ROT BASI"]);
    assert.deepEqual(byId.get(ids.full)!.supplierGroup, []);
    assert.deepEqual(byId.get(ids.twoBarcodes)!.supplierGroup, []);
    assert.equal(byId.get(ids.twoBarcodes)!.gtin, null);
    assert.equal(byId.get(ids.full)!.image?.src, `/api/product-media/${media}`);
  });

  test("prices are the store's own anonymous price: the best grouped offer, never an account's discount", async () => {
    const { byId } = await allSources();
    for (const key of ["full", "barcode", "groupPrimary"]) {
      const [shown] = await catalog.withBestOffers([(await catalog.getProduct(ids[key]))!]);
      assert.equal(byId.get(ids[key])!.price_kurus, shown.price_kurus, key);
      assert.equal(feedItem(byId.get(ids[key])!, base)!.price, `${(shown.price_kurus! / 100).toFixed(2)} TRY`, key);
    }
    const secondary = await catalog.getProduct(ids.groupSecondary);
    assert.equal(byId.get(ids.groupPrimary)!.price_kurus, secondary!.price_kurus);
    assert.ok(secondary!.price_kurus! < (await catalog.getProduct(ids.groupPrimary))!.price_kurus!);
  });

  test("image rules: a marked source or hash is replaced by the next image or drops the row; no rules change nothing", async () => {
    const marked = await mediaObject("marked", "1".repeat(64), "https://marked.test/wm.webp");
    const cleanMedia = await mediaObject("clean", "2".repeat(64), "https://clean.test/ok.webp");
    const keys = ["wmOnly", "wmFirst", "hashOnly"];
    for (const [index, key] of keys.entries()) await item(key, { code: `WM ${index}`, brand: "MAHLE", oe: "999" });
    try {
      await image("wmOnly", 600, 400, marked);
      await image("wmFirst", 600, 400, marked, 0);
      await image("wmFirst", 600, 400, cleanMedia, 1);
      await image("hashOnly", 600, 400, cleanMedia);
      const rows = (...keys: string[]) => keys.map(key => ({ id: ids[key], code: key, brand: "MAHLE" }));
      const byHost: FeedImageRules = { sources: [{ host: "marked.test", note: "test" }], sha256: [] };

      const sole = await feed.getFeedProductImages(rows("wmOnly"), byHost);
      assert.equal(sole.images.get(ids.wmOnly), undefined);
      assert.deepEqual({ replaced: sole.replaced, dropped: sole.dropped }, { replaced: 0, dropped: 1 });
      assert.equal(feedSkipReason({ ...row, image: sole.images.get(ids.wmOnly) ?? null }), "noImage");

      const fallback = await feed.getFeedProductImages(rows("wmFirst"), byHost);
      assert.equal(fallback.images.get(ids.wmFirst)?.src, `/api/product-media/${cleanMedia}`);
      assert.deepEqual({ replaced: fallback.replaced, dropped: fallback.dropped }, { replaced: 1, dropped: 0 });

      // Inactive rules (the store's own choice, no extra query) and the shipped list (active path, no hash matches) both equal getCatalogProductImages.
      const stores = await enrichmentModule.getCatalogProductImages(rows("wmOnly", "wmFirst"));
      const unchanged = await feed.getFeedProductImages(rows("wmOnly", "wmFirst"), { sources: [], sha256: [] });
      assert.deepEqual(unchanged.images, stores);
      assert.equal(unchanged.images.get(ids.wmOnly)?.src, `/api/product-media/${marked}`);
      assert.equal(unchanged.images.get(ids.wmFirst)?.src, `/api/product-media/${marked}`);
      assert.deepEqual({ replaced: unchanged.replaced, dropped: unchanged.dropped }, { replaced: 0, dropped: 0 });
      const shipped = await feed.getFeedProductImages(rows("wmOnly", "wmFirst"));
      assert.deepEqual(shipped.images, stores);
      assert.deepEqual({ replaced: shipped.replaced, dropped: shipped.dropped }, { replaced: 0, dropped: 0 });

      const byHash = await feed.getFeedProductImages(rows("hashOnly", "wmFirst"), { sources: [], sha256: [{ sha256: "2".repeat(64), note: "test" }] });
      assert.equal(byHash.images.get(ids.hashOnly), undefined);
      assert.equal(byHash.images.get(ids.wmFirst)?.src, `/api/product-media/${marked}`);
      assert.deepEqual({ replaced: byHash.replaced, dropped: byHash.dropped }, { replaced: 0, dropped: 1 });
    } finally {
      // The rows are indexable: remove them so the chunk and run assertions around this test hold.
      await schema.pool.query("DELETE FROM product_override_images WHERE product_id=ANY($1::uuid[])", [keys.map(key => products[key])]);
      await schema.pool.query("DELETE FROM supplier_items WHERE id=ANY($1::uuid[])", [keys.map(key => ids[key])]);
    }
  });

  test("image rules on automatic images: dropped without an upload, upload replaced by the automatic image unless hidden", async () => {
    const autoBad = await mediaObject("auto-bad", "3".repeat(64), "https://auto.test/bad.webp");
    const autoClean = await mediaObject("auto-clean", "4".repeat(64), "https://auto.test/clean.webp");
    const marked = await mediaObject("auto-marked", "5".repeat(64), "https://marked.test/up.webp");
    const small = await mediaObject("auto-small", "6".repeat(64), "https://clean.test/small.webp");
    const keys = ["autoOnly", "autoUpload", "autoHidden", "autoSmall"];
    const codes: Record<string, string> = {};
    for (const [index, key] of keys.entries()) { codes[key] = `WA ${index}`; await item(key, { code: codes[key], brand: "MAHLE", oe: "999" }); }
    const automatic = async (key: string, mediaId: string) => {
      await schema.pool.query("INSERT INTO product_enrichment_jobs(supplier_item_id,supplier_code,supplier_brand,status) VALUES($1,$2,'MAHLE','complete')", [ids[key], codes[key]]);
      await schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,image_id,payload)
        VALUES($1,$2,'MAHLE','https://auto.test/p','test','MAHLE',$2,$3,$4)`,
      [ids[key], codes[key], mediaId, JSON.stringify({ specifications: [], oemNumbers: {}, crossReferences: {}, vehicles: [], imageWidth: 600, imageHeight: 400 })]);
    };
    try {
      await automatic("autoOnly", autoBad);
      await automatic("autoUpload", autoClean);
      await automatic("autoHidden", autoClean);
      await automatic("autoSmall", autoBad);
      await syncSharedLinks(schema.pool);
      await image("autoUpload", 600, 400, marked);
      await image("autoHidden", 600, 400, marked);
      await schema.pool.query("INSERT INTO product_override_image_settings(product_id,hide_automatic) VALUES($1,true)", [products.autoHidden]);
      // A too-small upload next to a large one: the small one is the store's first image, excluded, and must not win over the large one.
      await image("autoSmall", 80, 80, marked, 0);
      await image("autoSmall", 600, 400, small, 1);
      const rows = (...names: string[]) => names.map(key => ({ id: ids[key], code: codes[key], brand: "MAHLE" }));
      const rules: FeedImageRules = { sources: [{ host: "marked.test", note: "test" }], sha256: [{ sha256: "3".repeat(64), note: "test" }] };
      const stores = await enrichmentModule.getCatalogProductImages(rows(...keys));
      assert.equal(stores.get(ids.autoOnly)?.src, `/api/product-media/${autoBad}`);

      // (a) The automatic image itself is excluded and there is no upload: dropped.
      const only = await feed.getFeedProductImages(rows("autoOnly"), rules);
      assert.equal(only.images.get(ids.autoOnly), undefined);
      assert.deepEqual({ replaced: only.replaced, dropped: only.dropped }, { replaced: 0, dropped: 1 });
      // (b) Excluded upload, clean automatic image: the automatic image is shown.
      const fallback = await feed.getFeedProductImages(rows("autoUpload"), rules);
      assert.equal(fallback.images.get(ids.autoUpload)?.src, `/api/product-media/${autoClean}`);
      assert.deepEqual({ replaced: fallback.replaced, dropped: fallback.dropped }, { replaced: 1, dropped: 0 });
      // (c) The same with the automatic image hidden: dropped.
      const hidden = await feed.getFeedProductImages(rows("autoHidden"), rules);
      assert.equal(hidden.images.get(ids.autoHidden), undefined);
      assert.deepEqual({ replaced: hidden.replaced, dropped: hidden.dropped }, { replaced: 0, dropped: 1 });
      // (d) The small excluded upload: the next eligible candidate is the large upload; the excluded automatic image (autoBad) is skipped.
      const sized = await feed.getFeedProductImages(rows("autoSmall"), rules);
      assert.equal(sized.images.get(ids.autoSmall)?.src, `/api/product-media/${small}`);
      assert.deepEqual({ replaced: sized.replaced, dropped: sized.dropped }, { replaced: 1, dropped: 0 });
      // Every candidate excluded: dropped (the run test covers rows that were noImage anyway).
      const tiny = await feed.getFeedProductImages(rows("autoSmall"), { sources: [{ host: "marked.test", note: "t" }, { host: "clean.test", note: "t" }], sha256: rules.sha256 });
      assert.deepEqual({ replaced: tiny.replaced, dropped: tiny.dropped }, { replaced: 0, dropped: 1 });
    } finally {
      await schema.pool.query("DELETE FROM product_override_image_settings WHERE product_id=ANY($1::uuid[])", [keys.map(key => products[key]).filter(Boolean)]);
      await schema.pool.query("DELETE FROM product_override_images WHERE product_id=ANY($1::uuid[])", [keys.map(key => products[key]).filter(Boolean)]);
      await schema.pool.query("DELETE FROM supplier_items WHERE id=ANY($1::uuid[])", [keys.map(key => ids[key])]);
    }
  });

  test("a run with image rules counts the dropped rows in noImage and the manifest", async () => {
    const { objects, store } = memoryStore();
    // Every fixture row shows the shared example.test image: all four feed rows lose it; the small-image row was noImage anyway and is not counted.
    const run = await feed.runMerchantFeed({ env, store, now, imageRules: { sources: [{ host: "example.test", note: "test" }], sha256: [] } });
    assert.equal(run.status, "completed", run.error ?? run.reason);
    assert.equal(run.items, 0);
    assert.deepEqual(run.imageRule, { replaced: 0, dropped: 4 });
    assert.equal(run.skipped.noImage, 6);
    const manifest = parseManifest(objects.get(feedManifestKey)!.toString("utf8"))!;
    assert.deepEqual(manifest.imageRule, { replaced: 0, dropped: 4 });
    const plain = await feed.runMerchantFeed({ dryRun: true, env: {}, store, now, imageRules: { sources: [], sha256: [] } });
    assert.deepEqual(plain.imageRule, { replaced: 0, dropped: 0 });
  });

  test("a run writes the gzipped feed and its manifest; the drop guard keeps the old file", async () => {
    const { objects, store } = memoryStore();
    const run = await feed.runMerchantFeed({ env, store, now });
    assert.equal(run.status, "completed", run.error ?? run.reason);
    assert.equal(run.items, 4);
    assert.deepEqual(run.skipped, { demo: 0, noPrice: 1, notAvailable: 1, noImage: 2 });
    assert.equal(run.checkoutMode, "live");
    const xml = gunzipSync(objects.get("feeds/google.xml.gz")!).toString("utf8");
    assert.equal(xml.match(/<item>/g)?.length, 4);
    assert.match(xml, new RegExp(`<g:link>https://shop\\.test/urun/[a-z0-9-]+-${productShortId(ids.full)}</g:link>`));
    assert.match(xml, /<g:gtin>4006381333931<\/g:gtin>/);
    assert.match(xml, /<g:product_type>Fren Sistemi &gt; Balata<\/g:product_type>/);
    const manifest = parseManifest(objects.get(feedManifestKey)!.toString("utf8"))!;
    assert.equal(manifest.items, 4);
    assert.equal(manifest.bytes, objects.get("feeds/google.xml.gz")!.length);

    // A previous feed of 500 items: four is a drop of more than half.
    const previous = JSON.stringify({ ...manifest, items: 500 });
    objects.set(feedManifestKey, Buffer.from(previous));
    objects.set("feeds/google.xml.gz", Buffer.from("old"));
    const guarded = await feed.runMerchantFeed({ env, store, now });
    assert.equal(guarded.status, "failed");
    assert.match(guarded.reason ?? "", /--force/);
    assert.equal(objects.get("feeds/google.xml.gz")!.toString(), "old");
    assert.equal(objects.get(feedManifestKey)!.toString(), previous);
    const forced = await feed.runMerchantFeed({ env, store, now, force: true });
    assert.equal(forced.status, "completed");
    assert.equal(forced.note, "drop guard overridden with --force");
    assert.equal(parseManifest(objects.get(feedManifestKey)!.toString("utf8"))!.items, 4);
  });

  test("a running dated campaign with an open discount is sent with its sale_price (#1908)", async () => {
    await schema.pool.query("INSERT INTO commerce_item_overrides(supplier_item_id,product_id,price_kurus,sale_price_kurus,sale_until) VALUES($1,$2,20000,15000,now()+interval '5 days')", [ids.full, products.full]);
    await schema.pool.query(`INSERT INTO commerce_price_discounts(listing_id,product_id,since,reference_kurus,opening_price_kurus,window_days,evidence)
      VALUES($1,$2,(now() AT TIME ZONE 'Europe/Istanbul')::date,20000,15000,10,'{}')`, [ids.full, products.full]);
    try {
      const today = (await schema.pool.query<{ day: string }>("SELECT to_char(since,'YYYY-MM-DD') AS day FROM commerce_price_discounts WHERE listing_id=$1", [ids.full])).rows[0].day;
      const { byId } = await allSources();
      const source = byId.get(ids.full)!;
      assert.deepEqual(source.discount, { referenceKurus: 20000, since: today });
      assert.equal(source.price_kurus, 15000);
      const { objects, store } = memoryStore();
      const run = await feed.runMerchantFeed({ env, store, now: new Date() });
      assert.equal(run.status, "completed", run.error ?? run.reason);
      assert.equal(run.sale, 1);
      const xml = gunzipSync(objects.get("feeds/google.xml.gz")!).toString("utf8");
      assert.equal(xml.match(/<g:sale_price>/g)?.length, 1);
      assert.match(xml, /<g:price>200\.00 TRY<\/g:price><g:sale_price>150\.00 TRY<\/g:sale_price><g:sale_price_effective_date>\d{4}-\d\d-\d\dT00:00\+0300\/\d{4}-\d\d-\d\dT\d\d:\d\d\+0300</);
      assert.equal(parseManifest(objects.get(feedManifestKey)!.toString("utf8"))!.sale, 1);
    } finally {
      await schema.pool.query("DELETE FROM commerce_price_discounts WHERE listing_id=$1", [ids.full]);
      await schema.pool.query("DELETE FROM commerce_item_overrides WHERE supplier_item_id=$1", [ids.full]);
    }
  });

  test("snapshot checkout: the empty feed is published past the drop guard, the manifest says why", async () => {
    const { objects, store } = memoryStore();
    objects.set(feedManifestKey, Buffer.from(JSON.stringify({ items: 500 })));
    await schema.pool.query("UPDATE commerce_settings SET basbug_checkout_mode='snapshot'");
    try {
      const run = await feed.runMerchantFeed({ env, store, now });
      assert.equal(run.status, "completed", run.error ?? run.reason);
      assert.equal(run.checkoutMode, "snapshot");
      assert.equal(run.items, 0);
      assert.ok(run.skipped.notAvailable >= 4);
      const xml = gunzipSync(objects.get("feeds/google.xml.gz")!).toString("utf8");
      assert.equal(xml.includes("<item>"), false);
      assert.ok(xml.endsWith("</channel>\n</rss>\n"));
      const manifest = parseManifest(objects.get(feedManifestKey)!.toString("utf8"))!;
      assert.equal(manifest.items, 0);
      assert.equal(manifest.checkoutMode, "snapshot");
      assert.match(manifest.note ?? "", /snapshot/);
    } finally {
      await schema.pool.query("UPDATE commerce_settings SET basbug_checkout_mode='live'");
    }
  });

  test("a dry run counts without touching the store; a run without SITE_URL is disabled", async () => {
    const store: FeedStore = { read: () => assert.fail("read"), write: () => assert.fail("write") };
    const dry = await feed.runMerchantFeed({ dryRun: true, env: {}, store, now });
    assert.equal(dry.status, "completed");
    assert.equal(dry.items, 4);
    assert.ok(dry.bytes > 0);
    const disabled = await feed.runMerchantFeed({ env: { S3_BUCKET: "b" }, store, now });
    assert.equal(disabled.status, "disabled");
    assert.equal(disabled.reason, "SITE_URL is not set");
  });
});
