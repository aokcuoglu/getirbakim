import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { after, before, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";
import type { CatalogQuery } from "../src/modules/store/catalog-query";

// Rank parity (#1448) in an isolated copy of the schema: a plain search ranks its hits through summarizeSearch (rows read by
// primary key), a filtered one through catalogRank over the catalog view. They are separate expressions that must stay in
// step, so the same hit set is ranked both ways (the filter keeps every row: all shown brands) and must give the same ids
// in the same order, for supplier rows, store products, admin-edited rows, hidden-OEM rows, unavailable rows and rank ties.
// The filtered side reads live (SEARCH_RANK_ORDER=0), so the rank expressions are compared, not the cached order. Fixed
// expected orders guard against both expressions changing together. Nothing is written to the shared database's tables.
type Catalog = typeof import("../src/modules/store/catalog");
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let catalog: Catalog;
let searchVehicleCatalog: typeof import("../src/modules/store/vehicle-catalog.server").searchVehicleCatalog;
let closeDb: () => Promise<void>;
let brands: string[];
const ids: Record<string, string> = {};
const keyOf = new Map<string, string>();
const [basbug] = storefrontCompanies();

let workStorage: typeof import("next/dist/server/app-render/work-async-storage.external").workAsyncStorage;
const inRequest = <T>(run: () => Promise<T>) => workStorage.run({ route: "/test", forceStatic: true } as Parameters<typeof workStorage.run>[0], run);

// Fixed ids: rank ties fall to the id, so the fixed orders below need ids that do not change from run to run.
let nextId = 0;
const fixedId = () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, "0")}`;

type Row = { name: string; brand?: string; code: string; oem?: string; description?: string; ageMinutes?: number; presence?: string };
async function supplierRow(key: string, row: Row) {
  const product = { uk: row.brand ?? "BOSCH", ac: row.name, ac2: row.description ?? "", dc: "TL", ...(row.oem ? { oe: row.oem } : {}) };
  const { rows: [created] } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(id,supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,presence,first_seen_at,last_seen_at,changed_at)
    VALUES($6,'basbug',$1,'G','MRK',$2,$3,'{"nf":100}','{"stok":2}',1,1,1,$4,now()-interval '30 days',now(),$5) RETURNING id::text`,
  [basbug, row.code, product, row.presence ?? "present", new Date(Date.UTC(2026, 10, 20) - (row.ageMinutes ?? 0) * 60_000), fixedId()]);
  ids[key] = created.id;
  keyOf.set(created.id, key);
}
async function storeRow(key: string, name: string, code: string, brand: string, description = "") {
  const { rows: [created] } = await schema.pool.query<{ id: string }>(`INSERT INTO store_products(id,supplier,code,name,brand,description,price_kurus,stock,updated_at)
    VALUES($6,'demo',$1,$2,$3,$4,10000,5,$5) RETURNING id::text`, [code, name, brand, description, new Date(Date.UTC(2026, 10, 19)), fixedId()]);
  ids[key] = created.id;
  keyOf.set(created.id, key);
}
const override = (key: string, column: "name" | "description" | "part_number" | "hide_oem", value: string | boolean) =>
  schema.pool.query(`INSERT INTO commerce_item_overrides(supplier_item_id,product_id,${column}) VALUES($1,$1,$2)
    ON CONFLICT (supplier_item_id) DO UPDATE SET ${column}=$2`, [ids[key], value]);

before(async () => {
  schema = await isolatedSchema("search_rank_parity_test");
  for (const name of ["BOSCH", "TRW", "FEBI"]) {
    const { rows: [brand] } = await schema.pool.query<{ id: string }>("INSERT INTO brands(key,name) VALUES($1,$1) RETURNING id::text", [name]);
    await schema.pool.query("INSERT INTO supplier_brands(supplier,label,brand_id,items) VALUES('basbug',$1,$2,10)", [name, brand.id]);
  }
  await supplierRow("exact", { name: "FREN BALATASI", code: "BOS A100", ageMinutes: 5 });
  await supplierRow("longer", { name: "FREN BALATASI ON TAKIM SERAMIK", brand: "TRW", code: "TRW A200", ageMinutes: 6 });
  await supplierRow("disc", { name: "FREN DISKI", brand: "TRW", code: "TRW A300", description: "balatasi ile uyumlu", ageMinutes: 7 });
  await supplierRow("weak", { name: "YAG FILTRESI", brand: "FEBI", code: "FEB A400", description: "fren sistemi icin degil", ageMinutes: 8 });
  await supplierRow("renamed", { name: "YAG FILTRESI", brand: "FEBI", code: "FEB R500", ageMinutes: 9 });
  await supplierRow("described", { name: "HAVA FILTRESI", brand: "FEBI", code: "FEB D600", ageMinutes: 10 });
  await supplierRow("recoded", { name: "FREN HORTUMU ON", code: "BOS C700", ageMinutes: 11 });
  await supplierRow("hiddenOem", { name: "SILECEK", code: "BOS H800", oem: "FREN BALATASI 7788", ageMinutes: 12 });
  await supplierRow("shownOem", { name: "SILECEK", code: "BOS H801", oem: "FREN BALATASI 7788", ageMinutes: 13 });
  await supplierRow("gone", { name: "FREN BALATASI", code: "BOS G900", presence: "inactive", ageMinutes: 14 });
  // Rank ties: the same name and age, so the id tie-break decides.
  for (const n of [1, 2, 3]) await supplierRow(`tie${n}`, { name: "FREN HORTUMU", brand: "FEBI", code: `FEB T${n}00`, ageMinutes: 20 });
  // Generation numerals (#1861): "clio 6" and "clio vi" are one search; "VITES" is not a "vi" word.
  await supplierRow("wiperVi", { name: "SILECEK KOLU RENAULT CLIO VI", code: "BOS V100", ageMinutes: 30 });
  await supplierRow("beltSix", { name: "ALTERNATOR KASNAGI 6 KANAL RENAULT CLIO", code: "BOS V101", ageMinutes: 31 });
  await supplierRow("lamp", { name: "FAR LAMBASI RENAULT CLIO", code: "BOS V103", ageMinutes: 33 });
  await supplierRow("gearBoot", { name: "VITES KORUGU RENAULT CLIO", code: "BOS V102", ageMinutes: 32 });
  await schema.pool.query("INSERT INTO vehicle_brands(id,name,display_name) VALUES(9001,'RENAULT','Renault')");
  await schema.pool.query("INSERT INTO vehicle_brands(id,name,display_name) VALUES(9002,'BMW','BMW')");
  await schema.pool.query("INSERT INTO vehicle_models(id,brand_id,name) VALUES(9101,9001,'CLIO VI'),(9102,9001,'CLIO V'),(9103,9002,'X5')");
  for (const [id, model, name] of [[9201, 9101, "1.2 TCe"], [9202, 9102, "1.0 TCe"], [9203, 9103, "3.0d"]] as const) {
    await schema.pool.query(`INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,search_text)
      VALUES($1,$2,$3,1200,'petrol','Benzin',100,74,'2019-01-01',$4)`, [id, model, name, `${model === 9103 ? "bmw bmw x5" : `renault renault ${model === 9101 ? "clio vi" : "clio v"}`} ${name.toLowerCase()}`]);
  }
  // The catalog calls the make VW, the make page's address is its display name (Volkswagen, #1873).
  await schema.pool.query("INSERT INTO vehicle_brands(id,name,display_name) VALUES(9003,'VW','VOLKSWAGEN')");
  await schema.pool.query("INSERT INTO vehicle_models(id,brand_id,name) VALUES(9104,9003,'GOLF VII (5G1)')");
  await schema.pool.query(`INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,search_text)
    VALUES(9204,9104,'1.4 TSI',1400,'petrol','Benzin',125,92,'2012-08-01','vw volkswagen golf vii 1.4 tsi')`);
  await storeRow("storeSet", "FREN BALATASI SETI", "STR 1", "BOSCH");
  await storeRow("storeFluid", "FREN SIVISI DOT 4", "STR 2", "TRW", "fren balatasi sistemi icin");
  await schema.pool.query("SELECT refresh_product_matches()");
  // An admin-added fit lists the headlamp for the Clio VI type (its name carries no numeral).
  await schema.pool.query(`INSERT INTO product_override_fitments(product_id,vehicle_type_id,mode)
    SELECT product_id,t,'add' FROM product_sources, unnest(ARRAY[9201,9204]) t WHERE supplier_item_id=$1`, [ids.lamp]);
  await schema.pool.query("SELECT storefront_make_fits_refresh()");
  await override("renamed", "name", "FREN BALATASI OZEL SERI");
  await override("described", "description", "fren balatasi ile uyumlu");
  await override("recoded", "part_number", "FRN 5555");
  await override("hiddenOem", "hide_oem", true);
  await schema.pool.query("INSERT INTO search_vocabulary(scope,word,frequency) VALUES('product','fren',100),('product','balatasi',100),('product','hortumu',50)");
  Object.assign(globalThis, { AsyncLocalStorage });
  workStorage = (await import("next/dist/server/app-render/work-async-storage.external")).workAsyncStorage;
  const [{ db }, catalogModule, vehicleModule] = await Promise.all([import("../src/lib/db"), import("../src/modules/store/catalog"), import("../src/modules/store/vehicle-catalog.server")]);
  catalog = catalogModule;
  searchVehicleCatalog = vehicleModule.searchVehicleCatalog;
  closeDb = () => db.end();
  brands = (await schema.pool.query<{ brand: string }>("SELECT DISTINCT display_brand AS brand FROM storefront_catalog_entries")).rows.map(row => row.brand);
});
after(async () => { await closeDb?.(); await schema?.drop(); });

const browse = (query: CatalogQuery) => inRequest(() => catalog.browseProducts(query, {}));
const key = (id: string) => keyOf.get(id) ?? id;
/** The ids of a search ranked by summarizeSearch (plain) and by catalogRank (every shown brand as the filter, live), as fixture keys. */
async function rankedBoth(q: string, searchBy?: "code") {
  const plain = await browse({ q, searchBy });
  const filtered = await withLiveRank(() => browse({ q, searchBy, brands: JSON.stringify(brands) }));
  return { plain: plain.items.map(item => key(item.id)), filtered: filtered.items.map(item => key(item.id)), plainTotal: plain.total, filteredTotal: filtered.total };
}
async function withLiveRank<T>(run: () => Promise<T>) {
  const saved = { price: process.env.SEARCH_PRICE_ORDER, rank: process.env.SEARCH_RANK_ORDER };
  process.env.SEARCH_PRICE_ORDER = "0";
  process.env.SEARCH_RANK_ORDER = "0";
  try { return await run(); } finally {
    for (const [name, value] of [["SEARCH_PRICE_ORDER", saved.price], ["SEARCH_RANK_ORDER", saved.rank]] as const) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
}

// Fixed orders for the fixture: guard against both expressions changing together (change one only after reading why the order moved).
const cases: [string, { q: string; searchBy?: "code" }, string[]][] = [
  ["one word", { q: "fren" }, ["storeFluid", "exact", "longer", "disc", "renamed", "recoded", "tie1", "tie2", "tie3", "storeSet", "weak", "described", "shownOem", "gone"]],
  ["two words", { q: "fren balatasi" }, ["exact", "longer", "renamed", "storeSet", "storeFluid", "disc", "described", "shownOem", "gone"]],
  ["three words", { q: "fren balatasi seramik" }, ["longer"]],
  ["admin-edited description", { q: "balatasi uyumlu" }, ["disc", "described"]],
  ["hidden OEM", { q: "7788" }, ["shownOem"]],
  ["code", { q: "BOS A100", searchBy: "code" }, ["exact"]],
  ["edited part number", { q: "FRN5555", searchBy: "code" }, ["recoded"]],
  ["code prefix", { q: "FEB", searchBy: "code" }, ["weak", "renamed", "described", "tie1", "tie2", "tie3"]],
  ["ties", { q: "hortumu" }, ["recoded", "tie1", "tie2", "tie3"]],
  ["misspelt, corrected", { q: "frenx balatasi" }, ["exact", "longer", "renamed", "storeSet", "storeFluid", "disc", "described", "shownOem", "gone"]],
  ["store products", { q: "sivisi" }, ["storeFluid"]],
];

test("plain and filtered searches rank the same hit set in the same order", async () => {
  for (const [label, search, expected] of cases) {
    const { plain, filtered, plainTotal, filteredTotal } = await rankedBoth(search.q, search.searchBy);
    assert.equal(plainTotal, filteredTotal, `${label}: hit count`);
    assert.deepEqual(filtered, plain, `${label}: plain (summarizeSearch) and filtered (catalogRank) orders differ`);
    assert.deepEqual(plain, expected, `${label}: fixed order`);
  }
});

test("a roman generation numeral reads like its number (#1861)", async () => {
  const read = async (q: string) => {
    const result = await browse({ q });
    return { ids: result.items.map(item => key(item.id)), fitted: result.vehicleScope?.fitted, vehicleText: result.vehicleScope?.vehicleText };
  };
  for (const [number, roman] of [["renault clio 6", "renault clio vi"], ["renault clio 6", "Renault Clio VI"], ["clio 6", "clio vi"]]) {
    const [byNumber, byRoman] = [await read(number), await read(roman)];
    assert.ok(!byRoman.ids.includes("gearBoot"), `${roman}: VITES is not a "vi" hit`);
    assert.notEqual(byRoman.vehicleText, "vi", roman);
    assert.equal(byRoman.fitted, byNumber.fitted, roman);
    assert.deepEqual(number.startsWith("clio") ? byRoman.ids.toSorted() : byRoman.ids, number.startsWith("clio") ? byNumber.ids.toSorted() : byNumber.ids, roman);
  }
});

test("a vehicle reading is the same for a roman numeral and its number, and a bare numeral names no vehicle (#1861)", async () => {
  const read = async (q: string) => (await browse({ q })).vehicleScope;
  const byNumber = await read("far lambasi renault clio 6");
  const byRoman = await read("far lambasi renault clio vi");
  assert.ok(byNumber, "the number reads as a vehicle");
  // Without a product word the numeral alone must not become the vehicle ("renault clio" + vehicle "vi").
  const [bare, bareNumber] = [await read("renault clio vi"), await read("renault clio 6")];
  assert.ok(bare && bareNumber, "both read as a vehicle");
  assert.equal(bare.fitted, bareNumber.fitted);
  assert.equal(bare.productText, bareNumber.productText);
  assert.notEqual(bare.vehicleText, "vi");
  assert.equal(byRoman?.fitted, true);
  assert.equal(byRoman?.fitted, byNumber.fitted);
  assert.equal(byRoman?.productText, byNumber.productText);
  assert.notEqual(byRoman?.vehicleText, "vi");
});

test("the vehicle picker reads a roman numeral whole, but as a model prefix when nothing else matches (#1861)", async () => {
  const names = async (q: string) => (await searchVehicleCatalog(q)).vehicles.map(vehicle => `${vehicle.model} ${vehicle.engine}`);
  assert.deepEqual((await names("renault clio vi")).map(name => name.split(" ")[0]), ["CLIO"]);
  assert.equal((await names("renault clio vi")).length, 1);
  assert.equal((await names("clio vi")).length, 1);
  assert.equal((await names("bmw x")).length, 1);
  assert.match((await names("bmw x"))[0], /X5/);
});

test("a search naming only a vehicle leads to the model, a search with a part word does not (#1873)", async () => {
  const { vehicleOnlySearch } = await import("../src/modules/store/vehicle-only-search.server");
  const read = (q: string) => inRequest(() => vehicleOnlySearch(q, "all"));
  // Clio VI is the one listed Clio unit (the admin-added headlamp fit); Clio V has no listed product, so it has no page.
  for (const q of ["renault clio 6", "clio vi", "Renault Clio VI", "reno clio vi"]) {
    const match = await read(q);
    assert.equal(match?.kind, "model", q);
    assert.equal(match?.kind === "model" && match.unit.path, "/yedek-parca/renault/clio-6", q);
    assert.equal(match?.kind === "model" && match.redirect, true, q);
  }
  // The make page answers to the display name: VW is Volkswagen.
  for (const q of ["golf 7", "vw golf 7", "volkswagen golf vii"]) {
    const golf = await read(q);
    assert.equal(golf?.kind === "model" && golf.unit.path, "/yedek-parca/volkswagen/golf-7", q);
    assert.equal(golf?.kind === "model" && golf.unit.label, "Volkswagen Golf 7", q);
  }
  assert.equal(await read("vw"), null, "a make alone, either spelling");
  assert.equal(await read("volkswagen"), null);
  const single = await read("clio");
  assert.equal(single?.kind === "model" && single.redirect, false, "one word does not redirect");
  for (const q of ["far lambasi renault clio 6", "fren balatasi", "buji", "renault", "clio 6 fren balatasi"]) assert.equal(await read(q), null, q);
  assert.equal(await inRequest(() => vehicleOnlySearch("renault clio 6", "code")), null);
  // An engine word names some types of the model, not the model: "renault clio 1.2" is no vehicle-only search.
  await schema.pool.query(`INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,search_text)
    VALUES(9299,9101,'1.5 dCi',1500,'diesel','Dizel',90,66,'2019-01-01','renault renault clio vi 1.5 dci')`);
  try { assert.equal(await read("renault clio 1.2"), null); } finally { await schema.pool.query("DELETE FROM vehicle_types WHERE id=9299"); }
  // The product search itself is unchanged: the same hits as without the vehicle reading.
  assert.equal((await browse({ q: "renault clio 6" })).items.length > 0, true);
});
