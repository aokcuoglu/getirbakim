import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { after, before, mock, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";
import type { CatalogQuery } from "../src/modules/store/catalog-query";

// Vehicle-independent products in a garage-narrowed listing (#1905), in an isolated copy of the schema. Category 956 (oils,
// flagged by db/source-categories.sql) has the child 957; fren (252) and filtre (241) are not flagged. The garage's Golf is
// linked to one brake pad only; the oils fit no vehicle. Nothing is written to the shared database.
type Catalog = typeof import("../src/modules/store/catalog");
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let catalog: Catalog;
let epoch: typeof import("../src/modules/store/listing-epoch");
let closeDb: () => Promise<void>;
const ids: Record<string, string> = {};
const [basbug] = storefrontCompanies();
const GOLF = 340, CLIO = 900;
const context = { vehicleTypeId: String(GOLF) };

let workStorage: typeof import("next/dist/server/app-render/work-async-storage.external").workAsyncStorage;
// The category tree calls connection(), which needs a request scope: a static work store lets it run.
const inRequest = <T>(run: () => Promise<T>) => workStorage.run({ route: "/test", forceStatic: true } as Parameters<typeof workStorage.run>[0], run);
const list = (query: CatalogQuery, on: Catalog = catalog) => inRequest(() => on.browseProducts(query, context));
const keysOf = (items: { id: string }[]) => items.map(item => Object.entries(ids).find(([, id]) => id === item.id)![0]).sort();

async function item(key: string, brand: string, name: string, category: string, cost: number) {
  const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK',$2,jsonb_build_object('uk',$3::text,'ac',$4::text,'ac2','','dc','TL','category',$5::text),$6::jsonb,'{"stok":2}',
     1,1,1,'present',now()-interval '10 days',now()-interval '1 hour',now()-interval '1 hour') RETURNING id::text`,
  [basbug, `${brand.slice(0, 3)} ${key.toUpperCase()}`, brand, name, category, JSON.stringify({ nf: cost })]);
  ids[key] = rows[0].id;
}

before(async () => {
  schema = await isolatedSchema("independent_fits_test");
  const { rows: [castrol] } = await schema.pool.query<{ id: string }>("INSERT INTO brands(key,name) VALUES('CASTROL','CASTROL') RETURNING id::text");
  await schema.pool.query("INSERT INTO supplier_brands(supplier,label,brand_id,items) VALUES('basbug','CASTROL',$1,4)", [castrol.id]);
  await schema.pool.query(`INSERT INTO vehicle_brands(id,name,display_name) VALUES(1,'VW','VW');
    INSERT INTO vehicle_models(id,brand_id,name,date_from,date_to) VALUES(10,1,'GOLF VII (5G1)','2012-08-01','2017-03-01');
    INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,search_text)
     VALUES(${GOLF},10,'1.6 TDI',1598,'Diesel','Dizel',110,81,'2012-08-01','golf'),(${CLIO},10,'1.5 dCi',1461,'Diesel','Dizel',90,66,'2012-11-01','clio');
    INSERT INTO source_categories(source,category_id,parent_id,name,slug,path_ids,source_url,raw) VALUES
     ('trodo',3,NULL,'Yedek parçalar','yedek-parca','{3}','','{}'),('trodo',241,3,'Filtre','filtre','{3,241}','','{}'),
     ('trodo',252,3,'Fren','fren','{3,252}','','{}'),('trodo',956,NULL,'Yağ ve sıvılar','yag','{956}','','{}'),
     ('trodo',957,956,'Motor yağı','motor-yagi','{956,957}','','{}');
    INSERT INTO source_category_labels(source,category_id,locale,name,slug) VALUES
     ('trodo',3,'tr','Yedek parçalar','yedek-parca'),('trodo',241,'tr','Filtre','filtre'),('trodo',252,'tr','Fren','fren'),
     ('trodo',956,'tr','Yağ ve sıvılar','yag'),('trodo',957,'tr','Motor yağı','motor-yagi')`);
  await item("pad1", "TRW", "TRW FREN BALATASI ON", "fren", 300);
  await item("pad2", "ATE", "ATE FREN BALATASI ARKA", "fren", 200);
  await item("oil1", "CASTROL", "CASTROL EDGE 5W-30 MOTOR YAGI", "yag", 500);
  await item("oilchild", "CASTROL", "CASTROL SANZIMAN SIVISI", "", 400);
  await item("filter", "CASTROL", "CASTROL FILTRE", "filtre", 100);
  await schema.pool.query("SELECT refresh_product_matches()");
  // The oil in the child category is there by an admin's category (#575): flagged only through its parent.
  await schema.pool.query(`INSERT INTO product_overrides(product_id,category_id) SELECT ps.product_id,957 FROM product_sources ps WHERE ps.supplier_item_id=$1`, [ids.oilchild]);
  await schema.pool.query(`INSERT INTO product_override_fitments(product_id,vehicle_type_id,mode)
    SELECT ps.product_id,$2,'add' FROM product_sources ps WHERE ps.supplier_item_id=$1`, [ids.pad1, GOLF]);
  // The make page lists the make's links: pad1 and one oil are linked to the make, not to the garage's engine.
  await schema.pool.query("INSERT INTO storefront_make_fits(brand_id,supplier_item_id) VALUES(1,$1),(1,$2)", [ids.pad1, ids.oil1]);
  Object.assign(globalThis, { AsyncLocalStorage });
  workStorage = (await import("next/dist/server/app-render/work-async-storage.external")).workAsyncStorage;
  const [{ db }, catalogModule, epochModule] = await Promise.all([import("../src/lib/db"), import("../src/modules/store/catalog"), import("../src/modules/store/listing-epoch")]);
  catalog = catalogModule;
  epoch = epochModule;
  closeDb = () => db.end();
});
after(async () => { await closeDb?.(); await schema?.drop(); });

let processes = 0;
/** Another app process: a second copy of the catalog module, with its own process caches, on the same database. */
/** The engine-oil list is a 10-minute process cache: move the clock past it and wait until the refresh lists `id`. */
async function oilsListing(id: string) {
  const oils = await import("../src/modules/store/vehicle-oil.server");
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  try {
    mock.timers.tick(11 * 60 * 1000);
    for (let attempt = 0; attempt < 50 && !(await oils.engineOilIds()).includes(id); attempt++) await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok((await oils.engineOilIds()).includes(id));
  } finally { mock.timers.reset(); }
}

const otherProcess = async () => await import(`../src/modules/store/catalog.ts?independent-${++processes}`) as Catalog;
async function withEnv<T>(name: string, value: string, run: () => Promise<T>) {
  const saved = process.env[name];
  process.env[name] = value;
  try {
    return await run();
  } finally {
    if (saved === undefined) delete process.env[name];
    else process.env[name] = saved;
  }
}
const setFlag = async (value: boolean) => {
  await schema.pool.query("UPDATE storefront_category_fit_settings SET vehicle_independent=$1 WHERE category_id=956", [value]);
  await epoch.invalidateListings();
};

test("the garage's fits=vehicle listing keeps the independent products, also those flagged through a parent", async () => {
  const listing = await list({ fits: "vehicle" });
  assert.deepEqual(keysOf(listing.items), ["oil1", "oilchild", "pad1"]);
  assert.equal(listing.total, 3);
  assert.equal(await catalog.vehicleFitCount({}, String(GOLF)), 3);
});

test("a search narrowed to the vehicle keeps the independent hits; fits=unverified keeps the rest", async () => {
  assert.deepEqual(keysOf((await list({ q: "CASTROL", fits: "vehicle" })).items), ["oil1", "oilchild"]);
  assert.deepEqual(keysOf((await list({ q: "FREN", fits: "vehicle" })).items), ["pad1"]);
  assert.deepEqual(keysOf((await list({ q: "CASTROL", fits: "unverified" })).items), ["filter"]);
  assert.deepEqual(keysOf((await list({ q: "FREN", fits: "unverified" })).items), ["pad2"]);
});

test("the unverified count and listing exclude the independent products, in every order", async () => {
  assert.equal(await catalog.unverifiedCount({}, String(GOLF)), 2);
  assert.equal(await catalog.unverifiedCount({ q: "CASTROL" }, String(GOLF)), 1);
  for (const sort of [undefined, "price-asc", "price-desc"] as const) {
    const unverified = await list({ fits: "unverified", sort });
    assert.deepEqual(keysOf(unverified.items), ["filter", "pad2"], String(sort));
    assert.equal(unverified.total, 2);
  }
  // The live exclusion (no cached plain pages to cut from) reads the same ids.
  const live = await (await otherProcess()).browseProducts({ fits: "unverified", brand: "CASTROL" }, context);
  assert.deepEqual(keysOf(live.items), ["filter"]);
});

test("a manufacturer page follows the same rule", async () => {
  assert.deepEqual(keysOf((await list({ manufacturer: "castrol", fits: "vehicle" })).items), ["oil1", "oilchild"]);
  assert.deepEqual(keysOf((await list({ manufacturer: "castrol", fits: "unverified" })).items), ["filter"]);
});

test("a make page keeps an independent product only when it is linked to the make", async () => {
  assert.deepEqual(keysOf((await list({ make: "vw", fits: "vehicle" })).items), ["oil1", "pad1"]);
  assert.deepEqual(keysOf((await list({ make: "vw", fits: "unverified" })).items), []);
});

test("a category without a flag is unchanged; a flagged category lists its whole subtree", async () => {
  assert.deepEqual(keysOf((await list({ category: "fren", fits: "vehicle" })).items), ["pad1"]);
  assert.deepEqual(keysOf((await list({ category: "fren", fits: "unverified" })).items), ["pad2"]);
  assert.deepEqual(keysOf((await list({ category: "filtre", fits: "vehicle" })).items), []);
  assert.deepEqual(keysOf((await list({ category: "yag", fits: "vehicle" })).items), ["oil1", "oilchild"]);
  assert.deepEqual(keysOf((await list({ category: "motor-yagi", fits: "vehicle" })).items), ["oil1", "oilchild"]);
});

test("the card's fit claim still follows the vehicle's links only", async () => {
  const fitting = await catalog.productsFittingVehicle([ids.pad1, ids.oil1, ids.oilchild, ids.pad2], String(GOLF));
  assert.deepEqual([...fitting], [ids.pad1]);
});

test("turning the flag off and bumping the listing epoch moves the products back to unverified", async () => {
  await schema.pool.query("UPDATE storefront_category_fit_settings SET vehicle_independent=false WHERE category_id=956");
  // Without the bump the cached count and settings stay.
  assert.equal((await list({ fits: "vehicle" })).total, 3);
  try {
    await epoch.invalidateListings();
    assert.deepEqual(keysOf((await list({ fits: "vehicle" })).items), ["pad1"]);
    assert.equal(await catalog.unverifiedCount({}, String(GOLF)), 4);
    assert.deepEqual(keysOf((await list({ q: "CASTROL", fits: "vehicle" })).items), []);
  } finally {
    await setFlag(true);
  }
  assert.deepEqual(keysOf((await list({ fits: "vehicle" })).items), ["oil1", "oilchild", "pad1"]);
});

test("LISTING_INDEPENDENT_FITS=0 restores the fit-only result", async () => {
  await withEnv("LISTING_INDEPENDENT_FITS", "0", async () => {
    const fresh = await otherProcess();
    assert.deepEqual(keysOf((await list({ fits: "vehicle" }, fresh)).items), ["pad1"]);
    assert.deepEqual(keysOf((await list({ q: "CASTROL", fits: "unverified" }, fresh)).items), ["filter", "oil1", "oilchild"].sort());
    assert.equal(await fresh.unverifiedCount({}, String(GOLF)), 4);
  });
});

test("a listing with no flagged category in it binds only the vehicle's fits", async () => {
  await schema.pool.query("UPDATE storefront_category_fit_settings SET vehicle_independent=false");
  await epoch.invalidateListings();
  try {
    const fresh = await otherProcess();
    assert.deepEqual(keysOf((await list({ fits: "vehicle" }, fresh)).items), ["pad1"]);
    assert.deepEqual(keysOf((await list({ fits: "unverified" }, fresh)).items), ["filter", "oil1", "oilchild", "pad2"]);
  } finally {
    await schema.pool.query("UPDATE storefront_category_fit_settings SET vehicle_independent=true WHERE category_id=956");
    await epoch.invalidateListings();
  }
});

test("a vehicle's own fit count leaves the independent products out, so a vehicle without fits is not narrowed", async () => {
  // The fits=vehicle listing of a vehicle with no fit still holds the independent products...
  assert.equal((await catalog.browseProducts({ fits: "vehicle" }, { vehicleTypeId: String(CLIO) })).total, 2);
  // ...but its own count is zero on /katalog and on a search, so the page keeps the plain listing and the no-fit note.
  assert.equal(await inRequest(() => catalog.vehicleOwnFitCount({}, String(CLIO))), 0);
  assert.equal(await inRequest(() => catalog.vehicleOwnFitCount({ q: "FREN" }, String(CLIO))), 0);
  assert.equal(await inRequest(() => catalog.vehicleOwnFitCount({}, String(GOLF))), 1);
  assert.equal(await inRequest(() => catalog.vehicleOwnFitCount({ q: "FREN" }, String(GOLF))), 1);
  assert.equal(await inRequest(() => catalog.vehicleOwnFitCount({ q: "CASTROL" }, String(GOLF))), 0);
  assert.equal(await inRequest(() => catalog.vehicleOwnFitCount({ category: "yag" }, String(GOLF))), 0);
});

test("saving a switch says whether the value changed", async () => {
  const settings = await import("../src/modules/store/category-fit-settings.server");
  const admin = "00000000-0000-0000-0000-000000000001";
  assert.equal(await settings.saveCategoryFitSetting({ categoryId: 4242, field: "vehicleIndependent", value: false }, admin), false);
  assert.equal(await settings.saveCategoryFitSetting({ categoryId: 4242, field: "vehicleIndependent", value: true }, admin), true);
  assert.equal(await settings.saveCategoryFitSetting({ categoryId: 4242, field: "vehicleIndependent", value: true }, admin), false);
  assert.equal(await settings.saveCategoryFitSetting({ categoryId: 4242, field: "hideUnverified", value: true }, admin), true);
  await withEnv("LISTING_INDEPENDENT_FITS", "0", async () => {
    assert.equal(settings.keepsIndependent([{ categoryId: 956, vehicleIndependent: true, hideUnverified: true }], [{ id: 956, path: [956] }]), false);
  });
  assert.equal(settings.keepsIndependent([{ categoryId: 956, vehicleIndependent: true, hideUnverified: true }], [{ id: 956, path: [956] }]), true);
});

test("an oil titled only \"MOTOR YAGI\" (grade in the supplier's description) counts as independent", async () => {
  await item("oil3", "CASTROL", "MOTOR YAGI", "", 450);
  await schema.pool.query("UPDATE supplier_items SET product_data=product_data||jsonb_build_object('ac2','5W-40 1LT TAM SENTETIK') WHERE id=$1", [ids.oil3]);
  // An engine part named with the oil's title, with a grade in its description (#1917): never an oil.
  await item("karter", "CASTROL", "MOTOR YAGI ARA KARTERI", "", 350);
  await schema.pool.query("UPDATE supplier_items SET product_data=product_data||jsonb_build_object('ac2','5W-30 4 LITRE') WHERE id=$1", [ids.karter]);
  await schema.pool.query("SELECT refresh_product_matches()");
  await epoch.invalidateListings();
  await oilsListing(ids.oil3);
  const fresh = await otherProcess();
  assert.ok((await list({ q: "MOTOR YAGI", fits: "vehicle" }, fresh)).items.some(card => card.id === ids.oil3));
  assert.ok(!(await list({ q: "MOTOR YAGI", fits: "unverified" }, fresh)).items.some(card => card.id === ids.oil3));
  assert.ok((await list({ fits: "vehicle" }, fresh)).items.some(card => card.id === ids.oil3));
});

test("the engine-oil category lists the bare \"MOTOR YAGI\" oil but not engine parts named with it (#1917)", async () => {
  const fresh = await otherProcess();
  const category = keysOf((await list({ category: "motor-yagi", fits: "vehicle" }, fresh)).items);
  assert.ok(category.includes("oil3"));
  assert.ok(!category.includes("karter"));
  assert.ok(!keysOf((await list({ fits: "vehicle" }, fresh)).items).includes("karter"));
  // Not independent, not fitted: it is among the unverified ones.
  assert.ok(keysOf((await list({ fits: "unverified" }, fresh)).items).includes("karter"));
});
