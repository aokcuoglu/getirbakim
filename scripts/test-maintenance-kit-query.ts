import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";

// The pool reads the schema from the environment when first imported: both tests share one isolated schema.
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
before(async () => { schema = await isolatedSchema("kit_query_test"); });
after(async () => { const { db } = await import("../src/lib/db"); await db.end(); await schema.drop(); });

// The kit's product query runs against the real commerce_catalog shape (#677: it read a column only the storefront
// listing has, and /bakim-robotu failed for every visitor).
test("the maintenance kit's product query runs on the commerce catalog", async () => {
  const { sellableProducts } = await import("../src/modules/store/maintenance-kit.server");
  assert.deepEqual(await sellableProducts([randomUUID()]), []);
  assert.deepEqual(await sellableProducts([]), []);
  const { kitBrandClasses } = await import("../src/modules/store/maintenance-kit.server");
  assert.equal((await kitBrandClasses([randomUUID()])).size, 0);
  assert.equal((await kitBrandClasses([])).size, 0);
});

// The brand-level steps of the kit's brand class (#1662): the brand's majority class, its curated tier, the product's
// own class, the admin's spec override and the admin's store brand, each beating the one before.
test("a kit product's brand class falls back to its brand's curated tier and majority", async () => {
  const { kitBrandClasses, kitBrandLevelClasses } = await import("../src/modules/store/maintenance-kit.server");
  const [company] = storefrontCompanies();
  const ids: Record<string, string> = {};
  const codes: Record<string, string> = {};
  const item = async (key: string, brand: string) => {
    const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
      VALUES('basbug',$1,'G','MRK',$2,$3,'{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now()) RETURNING id::text`,
    [company, codes[key] = `${brand} ${40000 + Object.keys(ids).length}`, { uk: brand, ac: `Part ${key}`, ac2: "", dc: "TL" }]);
    ids[key] = rows[0].id;
  };
  // The facet rows hang on the links, and the links on enrichments: the fixtures keep only what the query reads.
  await schema.pool.query(`DO $$ DECLARE c text; BEGIN
    FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='product_enrichment_shared_links'::regclass AND contype='f' AND confrelid<>'supplier_items'::regclass
    LOOP EXECUTE format('ALTER TABLE product_enrichment_shared_links DROP CONSTRAINT %I',c); END LOOP; END $$`);
  const classify = async (key: string, value: string) => {
    await schema.pool.query(`INSERT INTO product_enrichment_shared_links(supplier_item_id,supplier_code,supplier_brand,donor_item_id,donor_oem,status,imported_at)
      VALUES($1,$2,$3,gen_random_uuid(),'','linked',now())`, [ids[key], codes[key], key.startsWith("A") ? "AAA" : "BBB"]);
    await schema.pool.query("INSERT INTO storefront_facet_specs(supplier_item_id,key,value) VALUES($1,'Brand class',$2)", [ids[key], value]);
  };
  for (const key of ["A1", "A2", "A3"]) await item(key, "AAA");
  await item("B1", "BBB");
  await schema.pool.query("SELECT sync_supplier_brands()");
  await classify("A1", "Premium");
  await classify("A2", "Premium");
  const brandId = async (label: string) => (await schema.pool.query<{ id: string }>("SELECT brand_id::text AS id FROM supplier_brands WHERE label=$1", [label])).rows[0].id;
  const [brandA, brandB] = [await brandId("AAA"), await brandId("BBB")];
  const classes = async () => Object.fromEntries([...await kitBrandClasses(Object.values(ids), await kitBrandLevelClasses())]
    .map(([id, value]) => [Object.keys(ids).find(key => ids[key] === id), value]));

  assert.deepEqual(await classes(), { A1: "Premium", A2: "Premium", A3: "Premium" });
  await schema.pool.query("INSERT INTO brand_tiers(brand_id,tier) VALUES($1,'Budget')", [brandB]);
  assert.deepEqual(await classes(), { A1: "Premium", A2: "Premium", A3: "Premium", B1: "Budget" });
  await schema.pool.query("INSERT INTO brand_tiers(brand_id,tier) VALUES($1,'Price/Performance')", [brandA]);
  assert.deepEqual(await classes(), { A1: "Premium", A2: "Premium", A3: "Price/Performance", B1: "Budget" });

  await schema.pool.query("SELECT refresh_product_matches()");
  const { rows: [product] } = await schema.pool.query<{ product_id: string }>("SELECT product_id::text FROM product_sources WHERE supplier_item_id=$1", [ids.A1]);
  await schema.pool.query("INSERT INTO product_override_specs(product_id,action,key,value) VALUES($1,'set','Brand class','Budget')", [product.product_id]);
  assert.equal((await classes()).A1, "Budget");
  await schema.pool.query("UPDATE product_override_specs SET action='hide',value=NULL WHERE product_id=$1", [product.product_id]);
  assert.equal((await classes()).A1, "Price/Performance", "a hidden own class falls through to the brand's tier");

  const { rows: [shown] } = await schema.pool.query<{ name: string }>("SELECT name FROM brands WHERE id=$1", [brandB]);
  await schema.pool.query("INSERT INTO commerce_item_overrides(supplier_item_id,product_id,brand) VALUES($1,$2,$3)", [ids.A3, randomUUID(), shown.name]);
  assert.equal((await classes()).A3, "Budget", "the store brand the admin chose decides the brand-level class");
  await schema.pool.query("UPDATE commerce_item_overrides SET brand='No Such Brand' WHERE supplier_item_id=$1", [ids.A3]);
  assert.equal((await classes()).A3, undefined, "a store brand naming no master brand gets no brand-level class");

  // Ties go to the alphabetically first value.
  await schema.pool.query("DELETE FROM brand_tiers");
  await item("C1", "CCC"); await item("C2", "CCC");
  await schema.pool.query("SELECT sync_supplier_brands()");
  for (const [key, value] of [["C1", "Premium"], ["C2", "Budget"]]) {
    await schema.pool.query(`INSERT INTO product_enrichment_shared_links(supplier_item_id,supplier_code,supplier_brand,donor_item_id,donor_oem,status,imported_at)
      VALUES($1,$2,'CCC',gen_random_uuid(),'','linked',now())`, [ids[key], codes[key]]);
    await schema.pool.query("INSERT INTO storefront_facet_specs(supplier_item_id,key,value) VALUES($1,'Brand class',$2)", [ids[key], value]);
  }
  const levels = await kitBrandLevelClasses();
  assert.equal(levels.get(await brandId("CCC"))?.majority, "Budget");
});

// The vehicle words of a kit search (#1862) run against the real vehicle tables; the garage model is decided over every match.
test("a kit search's vehicle words are matched against the vehicle catalog", async () => {
  const { kitSearchModels, kitSearchTarget } = await import("../src/modules/store/kit-search.server");
  assert.deepEqual(await kitSearchModels("zzz"), { models: [], total: 0, garage: false });
  assert.deepEqual(await kitSearchModels(""), { models: [], total: 0, garage: false });
  const brand = async (id: number, name: string) => schema.pool.query("INSERT INTO vehicle_brands(id,name,display_name) VALUES($1,$2,$2)", [id, name]);
  const model = async (id: number, brandId: number, name: string) => schema.pool.query("INSERT INTO vehicle_models(id,brand_id,name) VALUES($1,$2,$3)", [id, brandId, name]);
  const type = async (id: number, modelId: number, text: string) => schema.pool.query(`INSERT INTO vehicle_types(id,model_id,name,fuel_type,fuel_name,hp,kwt,year_of_constr_from,search_text)
    VALUES($1,$2,'1.5 dCi','Diesel','Diesel',90,66,'2015-01-01',$3)`, [id, modelId, text]);
  await brand(9001, "RENAULT");
  await brand(9002, "FIAT");
  await model(9101, 9001, "CLIO VI");
  await model(9102, 9001, "MEGANE IV");
  await model(9103, 9002, "EGEA");
  await type(9201, 9101, "renault clio vi 1.5 dci");
  await type(9202, 9101, "renault clio vi 1.0 tce");
  await type(9203, 9102, "renault megane iv 1.5 dci");
  await type(9204, 9103, "fiat egea 1.3 multijet");
  // Many more models than the 40 listed: the garage model must still be found.
  for (let index = 0; index < 45; index++) { await model(9300 + index, 9001, `FILLER ${index}`); await type(9400 + index, 9300 + index, `renault filler ${index}`); }

  const clio = await kitSearchModels("renault clio 6", "9101");
  assert.deepEqual(clio, { models: [{ id: "9101", label: "Renault Clio VI", types: 2 }], total: 1, garage: true });
  assert.equal((await kitSearchModels("renault clio 6", "9102"))?.garage, false);
  const make = await kitSearchModels("renault", "9344");
  assert.equal(make?.models.length, 40);
  assert.equal(make?.total, 47);
  assert.equal(make?.models.some(model => model.id === "9344"), false);
  assert.equal(make?.garage, true);

  const garage = (make: string, name: string) => ({ make, model: name, year: 2020, vehicleId: "9201" });
  const clioGarage = { typeId: "9201", modelId: "9101" };
  const intent = (vehicleText: string) => ({ vehicleText, size: null });
  assert.deepEqual(await kitSearchTarget(intent("renault clio 6"), garage("Renault", "Clio"), clioGarage), { state: "ready", vehicleName: "Renault Clio 2020" });
  assert.deepEqual(await kitSearchTarget(intent("renault"), garage("Renault", "Clio"), clioGarage), { state: "ready", vehicleName: "Renault Clio 2020" });
  assert.deepEqual(await kitSearchTarget(intent(""), garage("Renault", "Clio"), clioGarage), { state: "ready", vehicleName: "Renault Clio 2020" });
  assert.deepEqual(await kitSearchTarget(intent("fiat egea"), garage("Renault", "Clio"), clioGarage), { state: "engine", label: "Fiat Egea" });
  assert.deepEqual(await kitSearchTarget(intent("renault megane"), null, null), { state: "engine", label: "Renault Megane IV" });
  assert.deepEqual(await kitSearchTarget(intent("renault"), null, null), { state: "engine", label: "“renault”" });
  assert.deepEqual(await kitSearchTarget(intent(""), null, null), { state: "pick" });
  assert.deepEqual(await kitSearchTarget(intent(""), garage("Renault", "Clio"), { typeId: null, modelId: null }), { state: "pick" });
  assert.equal(await kitSearchTarget(intent("kaliper"), garage("Renault", "Clio"), clioGarage), null);
});
