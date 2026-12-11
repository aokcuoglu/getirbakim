import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";

// The admin's fitment coverage (#1874) in an isolated copy of the schema: listed products per category (subcategories
// included) split into engine-level, description-only and unfitted, with the uncategorised rows -1 and 0. The fixtures
// write the make tables by hand, as the refresh would. Nothing is written to the shared database's tables.
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let coverage: typeof import("../src/modules/admin/fitment-coverage");
let closeDb: () => Promise<void>;
const ids: Record<string, string> = {};
const [basbug] = storefrontCompanies();

async function item(key: string, warehouse = "MRK") {
  const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G',$6,$2,$3,$4,$5,1,1,1,'present',now(),now(),now()) RETURNING id::text`,
  [basbug, `TB ${key}`, { uk: "TESTBRAND", ac: `${key} PARCA`, dc: "TL" }, { nf: 100 }, { stok: 1 }, warehouse]);
  ids[key] = rows[0].id;
}
const engine = (key: string) => schema.pool.query("INSERT INTO storefront_make_fits(brand_id,supplier_item_id) VALUES(1,$1)", [ids[key]]);
const described = (key: string) => schema.pool.query("INSERT INTO product_model_fitments(supplier_item_id,model_id,source_text) VALUES($1,10,'test')", [ids[key]]);
const mirror = () => schema.pool.query(`DELETE FROM storefront_make_description_fits;
  INSERT INTO storefront_make_description_fits(brand_id,supplier_item_id) SELECT brand_id,supplier_item_id FROM storefront_make_description_fits_compute()`);
const category = (slug: string, keys: string[]) => schema.pool.query(`UPDATE supplier_items SET product_data=product_data||jsonb_build_object('category',$1::text) WHERE id=ANY($2::uuid[])`,
  [slug, keys.map(key => ids[key])]);
const read = async () => new Map((await coverage.readFitmentCoverage()).rows.map(row => [row.categoryId, row]));

before(async () => {
  schema = await isolatedSchema("fitment_coverage_test");
  await schema.pool.query(`INSERT INTO vehicle_brands(id,name,display_name) VALUES(1,'VW','VW');
    INSERT INTO vehicle_models(id,brand_id,name,date_from,date_to) VALUES(10,1,'GOLF VII (5G1)','2012-08-01','2017-03-01');
    INSERT INTO source_categories(source,category_id,parent_id,name,slug,path_ids,source_url,raw) VALUES
     ('trodo',3,NULL,'Yedek parçalar','yedek-parca','{3}','','{}'),('trodo',252,3,'Fren','fren','{3,252}','','{}'),
     ('trodo',269,252,'Fren diskleri','fren-diskleri-269','{3,252,269}','','{}'),('trodo',241,3,'Filtre','filtre','{3,241}','','{}');
    INSERT INTO source_category_labels(source,category_id,locale,name,slug) VALUES
     ('trodo',3,'tr','Yedek parçalar','yedek-parca'),('trodo',252,'tr','Fren','fren'),('trodo',269,'tr','Fren diskleri','fren-diskleri-269'),('trodo',241,'tr','Filtre','filtre')`);
  // Brakes: both = engine-level and description (counts once, as engine), engine, desc (description only), none (unfitted).
  // Filters: prim with a secondary offer that carries the fit. Hidden and unsaleable (another warehouse) items never count.
  for (const key of ["both", "engine", "desc", "none", "prim", "sec", "u1", "u2", "hidden", "gone", "child"]) await item(key, key === "gone" ? "DEP" : "MRK");
  await category("fren", ["both", "engine", "desc", "none", "hidden", "gone"]);
  await category("filtre", ["prim", "sec"]);
  await engine("both"); await described("both");
  await engine("engine"); await described("desc");
  // The secondary offer's fit counts for its primary; the secondary itself is not listed.
  await schema.pool.query("INSERT INTO product_offers(item_id,primary_id) VALUES($1,$1),($2,$1)", [ids.prim, ids.sec]);
  await engine("sec");
  await described("u1");
  await engine("hidden"); await engine("gone");
  await schema.pool.query("INSERT INTO commerce_item_overrides(supplier_item_id,product_id,hidden) VALUES($1,gen_random_uuid(),true)", [ids.hidden]);
  // child: in the child category through a Trodo enrichment, so it counts in the child, Fren and Yedek parçalar once each.
  await schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload)
    VALUES($1,'TB child','TESTBRAND','https://example.test/p','test','TESTBRAND','TB child','{"specifications":[],"oemNumbers":{},"crossReferences":{},"vehicles":[]}')`, [ids.child]);
  await schema.pool.query(`INSERT INTO product_enrichment_shared_links(supplier_item_id,supplier_code,supplier_brand,donor_item_id,donor_oem,status,imported_at)
    VALUES($1,'TB child','TESTBRAND',$1,'','complete',now())`, [ids.child]);
  await schema.pool.query("INSERT INTO product_source_categories(supplier_item_id,source,category_id) VALUES($1,'trodo',269)", [ids.child]);
  await mirror();
  coverage = await import("../src/modules/admin/fitment-coverage");
  const { db } = await import("../src/lib/db");
  closeDb = () => db.end();
});
after(async () => { await closeDb?.(); await schema?.drop(); });

test("a product with both an engine fit and a description is engine-level only", async () => {
  const fren = (await read()).get(252)!;
  assert.deepEqual({ products: fren.products, engine: fren.engine, descriptionOnly: fren.descriptionOnly }, { products: 5, engine: 2, descriptionOnly: 1 });
});

test("an engine fit on a secondary offer is not its primary's, and the secondary is not listed itself", async () => {
  const filtre = (await read()).get(241)!;
  assert.deepEqual({ products: filtre.products, engine: filtre.engine, descriptionOnly: filtre.descriptionOnly }, { products: 1, engine: 0, descriptionOnly: 0 });
});

test("a description fit on a secondary offer counts for its primary", async () => {
  await described("sec");
  await mirror();
  const filtre = (await read()).get(241)!;
  assert.deepEqual({ products: filtre.products, engine: filtre.engine, descriptionOnly: filtre.descriptionOnly }, { products: 1, engine: 0, descriptionOnly: 1 });
  await schema.pool.query("DELETE FROM product_model_fitments WHERE supplier_item_id=$1", [ids.sec]);
  await mirror();
});

test("a product counts once in every ancestor of its category", async () => {
  const rows = await read();
  assert.deepEqual([269, 252, 3].map(id => rows.get(id)?.products), [1, 5, 6]);
});

test("hidden and unsaleable products are not counted", async () => {
  const rows = await read();
  assert.equal(rows.get(252)!.products, 5);
  assert.equal([...rows.values()].filter(row => row.categoryId > 0).every(row => row.engine + row.descriptionOnly <= row.products), true);
});

test("uncategorised products are row -1 and with row 0 add up to every listed product (8)", async () => {
  const rows = await read();
  assert.deepEqual({ ...rows.get(-1) }, { categoryId: -1, products: 2, engine: 0, descriptionOnly: 1 });
  assert.equal(rows.get(0)!.products, 6);
  assert.equal(rows.get(-1)!.products + rows.get(0)!.products, 8);
});

test("a description model an admin hid drops out of the coverage after the mirror", async () => {
  await schema.pool.query(`WITH product AS (INSERT INTO products(brand,part_number,name,brand_label,code) VALUES('TESTBRAND','U1','u1 PARCA','TESTBRAND','TB u1') RETURNING id),
    source AS (INSERT INTO product_sources(supplier_item_id,product_id,method) SELECT $1,id,'manual' FROM product RETURNING product_id)
    INSERT INTO product_override_fitment_hides(product_id,kind,model_id,label) SELECT product_id,'description_model',10,'GOLF VII' FROM source`, [ids.u1]);
  await mirror();
  const none = (await read()).get(-1)!;
  assert.deepEqual({ products: none.products, engine: none.engine, descriptionOnly: none.descriptionOnly }, { products: 2, engine: 0, descriptionOnly: 0 });
});

test("the coverage table rows carry each category's path for the fit switches (#1875)", async () => {
  const view = await import("../src/modules/admin/fitment-coverage-view");
  const { loadStoreCategories } = await import("../src/modules/store/categories");
  const table = view.coverageTableRows((await coverage.readFitmentCoverage()).rows, await loadStoreCategories());
  assert.deepEqual(table.find(row => row.categoryId === 269)?.path, [3, 252, 269]);
  assert.deepEqual(table.find(row => row.name === "Kategorisiz")?.path, []);
});

test("category fit settings: seed rows, round trip, one switch keeps the other, re-applying the SQL keeps an owner's off (#1875)", async () => {
  const settings = await import("../src/modules/store/category-fit-settings.server");
  const { readFile } = await import("node:fs/promises");
  const seeded = new Map((await settings.readCategoryFitSettings()).map(row => [row.categoryId, row]));
  for (const id of [956, 1023, 11058, 975, 11268]) assert.equal(seeded.get(id)?.vehicleIndependent, true, `seed ${id}`);
  for (const id of [967, 968, 983, 1054, 1079, 1142, 601]) assert.equal(seeded.has(id), false, `no seed ${id}`);

  const { rows: [admin] } = await schema.pool.query<{ id: string }>("INSERT INTO accounts(email,name,role,approved,password_hash) VALUES('fit-admin@example.test','Fit','admin',true,'x') RETURNING id");
  await settings.saveCategoryFitSetting({ categoryId: 252, field: "hideUnverified", value: true }, admin.id);
  await settings.saveCategoryFitSetting({ categoryId: 252, field: "vehicleIndependent", value: true }, admin.id);
  await settings.saveCategoryFitSetting({ categoryId: 252, field: "hideUnverified", value: false }, admin.id);
  const row = (await settings.readCategoryFitSettings()).find(item => item.categoryId === 252);
  assert.deepEqual(row, { categoryId: 252, vehicleIndependent: true, hideUnverified: false });

  await settings.saveCategoryFitSetting({ categoryId: 956, field: "vehicleIndependent", value: false }, admin.id);
  await schema.pool.query(await readFile("db/source-categories.sql", "utf8"));
  assert.equal((await settings.readCategoryFitSettings()).find(item => item.categoryId === 956)?.vehicleIndependent, false);
});
