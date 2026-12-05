import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { isolatedSchema } from "./isolated-schema";
import { syncSharedLinks } from "./test-helpers/shared-links";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";
import { parseSearchQuery, prefixTsQuery, wholeWords } from "../src/modules/search/query";

// The partner product search (#1093) in an isolated copy of the schema: limit past one storefront page, the vehicle's
// fits first (engine type, then model), nothing dropped, the short answer cache, and a search's vehicle reading from
// whole models and single types (#1395), read from the hits or the types, broad readings last (#1407). Nothing is
// written to the shared database's tables. The ordering and filter
// rules themselves are unit-tested in scripts/test-partner.ts.
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let partner: typeof import("../src/modules/partner/catalog");
let catalog: typeof import("../src/modules/store/catalog");
let epoch: typeof import("../src/modules/store/listing-epoch");
let closeDb: () => Promise<void>;
const ids: string[] = [];
const [basbug, , dinamik] = storefrontCompanies();
const groupIds: Record<string, string> = {};
const vehicleTypeId = 100;
// ATE brake discs and the SKODA types their enrichments name (#1395): `fits` are matched fitments (agreeing with the
// payload), `stale` ones disagree with it, `remove`/`add` are an admin's decisions, `name` names a model as Dinamik's
// names do (default "ATE FREN DISKI"). Types: 200 OCTAVIA III 1.6 TDI,
// 201 OCTAVIA III 1.4 TSI (model 20), 210 SUPERB II 2.0 TDI, 211 SUPERB II 1.8 TSI (model 21), 110 PASSAT 2.0 TDI (model 11, its only type).
const ateDiscs: Record<string, { fits?: number[]; stale?: number[]; remove?: number[]; add?: number[]; name?: string }> = {
  octaviaTdi: { fits: [200] }, octaviaTsi: { fits: [201] }, superbTdi: { fits: [210] }, superbTsi: { fits: [211] },
  bothTdiRemoved: { fits: [200, 210], remove: [210] }, octaviaRemoved: { fits: [201], remove: [201] },
  superbAdded: { add: [210] }, octaviaAdded: { add: [201] }, octaviaStale: { stale: [200] }, passat: { fits: [110] },
  superbInName: { fits: [200], name: "ATE FREN DISKI SUPERB" },
};
const ate: Record<string, string> = {};
const typeNames: Record<number, [string, string]> = { 200: ["OCTAVIA III", "1.6 TDI"], 201: ["OCTAVIA III", "1.4 TSI"], 210: ["SUPERB II", "2.0 TDI"],
  211: ["SUPERB II", "1.8 TSI"], 110: ["PASSAT", "2.0 TDI"] };

before(async () => {
  schema = await isolatedSchema("partner_search_test");
  // 40 brake pads: more than one storefront page (24) and than the partner's limit (30).
  for (let index = 0; index < 40; index++) {
    const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
      VALUES('basbug',$1,'G','MRK',$2,$3,'{"nf":100}','{"stok":2}',1,1,1,false,'present',now()-interval '10 days',now()-interval '1 hour',now()-interval '1 hour') RETURNING id::text`,
    [basbug, `TEX ${1000 + index}`, { uk: "TEXTAR", ac: "TEXTAR FREN BALATASI ON", ac2: "", dc: "TL" }]);
    ids.push(rows[0].id);
  }
  // One brake disc sold by Başbuğ and, cheaper, by Dinamik (one listing, two offers); another the admin hid.
  for (const [key, supplier, code, cost] of [["basbug", "basbug", "TEX 92000", 100], ["dinamik", "dinamik", "TEXTAR 92000", 60],
    ["hidden", "basbug", "TEX 93000", 10]] as const) {
    const name = "TEXTAR FREN DISKI";
    const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
      VALUES($1,$2,'G',$3,$4,$5,$6,'{"stok":2}',1,1,1,false,'present',now()-interval '10 days',now()-interval '1 hour',now()-interval '1 hour') RETURNING id::text`,
    [supplier, supplier === "basbug" ? basbug : dinamik, supplier === "basbug" ? "MRK" : "ALL", code,
      { uk: "TEXTAR", ac: name, ac2: "", dc: "TL", ...(supplier === "dinamik" ? { marka: "TEXTAR", stokAdi: name } : {}) }, { nf: cost }]);
    groupIds[key] = rows[0].id;
  }
  // 300 oil filters (#1119): a broad search, deeper than rankedSearchDepth (200). The oldest ranks last among equals.
  await schema.pool.query(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    SELECT 'basbug',$1,'G','MRK','MAN W'||n,'{"uk":"MANN","ac":"MANN YAG FILTRESI","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',
     now()-interval '30 days',now()-interval '1 hour',now()-make_interval(mins=>n) FROM generate_series(1,300) n`, [basbug]);
  // One more oil filter sold by Başbuğ and Dinamik, ranked last (older than every other): only the Dinamik row's own
  // enrichment links it to a vehicle type.
  for (const [key, supplier, code] of [["deepBasbug", "basbug", "MAN HU900"], ["deepDinamik", "dinamik", "MANN HU900"]] as const) {
    const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
      VALUES($1,$2,'G',$3,$4,$5,'{"nf":100}','{"stok":2}',1,1,1,false,'present',now()-interval '30 days',now()-interval '1 hour',now()-interval '3 days') RETURNING id::text`,
    [supplier, supplier === "basbug" ? basbug : dinamik, supplier === "basbug" ? "MRK" : "ALL", code,
      { uk: "MANN", ac: "MANN YAG FILTRESI", ac2: "", dc: "TL", ...(supplier === "dinamik" ? { marka: "MANN", stokAdi: "MANN YAG FILTRESI" } : {}) }]);
    groupIds[key] = rows[0].id;
  }
  for (const [index, [key, disc]] of Object.entries(ateDiscs).entries()) {
    const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
      VALUES('basbug',$1,'G','MRK',$2,$3,'{"nf":100}','{"stok":2}',1,1,1,false,'present',
       now()-interval '10 days',now()-interval '1 hour',now()-interval '1 hour') RETURNING id::text`,
    [basbug, `ATE 2401${500 + index}`, { uk: "ATE", ac: disc.name ?? "ATE FREN DISKI", ac2: "", dc: "TL" }]);
    ate[key] = rows[0].id;
  }
  // A disc whose name leads with the broad engine word (#1407), as "BENZIN POMPASI" or "DIZEL ENJEKTOR" do: there the
  // word qualifies the part. No vehicle fits it.
  groupIds.tdiNamed = (await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK','TRW DF4000',$2,'{"nf":100}','{"stok":2}',1,1,1,false,'present',now()-interval '10 days',now()-interval '1 hour',now()-interval '1 hour')
    RETURNING id::text`, [basbug, { uk: "TRW", ac: "TDI FREN DISKI", ac2: "", dc: "TL" }])).rows[0].id;
  await schema.pool.query("SELECT refresh_product_matches()");
  await schema.pool.query("INSERT INTO product_overrides(product_id,hidden) SELECT product_id,true FROM product_sources WHERE supplier_item_id=$1", [groupIds.hidden]);
  await schema.pool.query("SELECT product_overrides_project(ARRAY(SELECT product_id FROM product_sources WHERE supplier_item_id=$1))", [groupIds.hidden]);
  await schema.pool.query(`INSERT INTO vehicle_brands(id,name,display_name) VALUES(1,'VW','VOLKSWAGEN');
    INSERT INTO vehicle_models(id,brand_id,name) VALUES(10,1,'GOLF VII'),(11,1,'PASSAT');
    INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,year_of_constr_to,search_text) VALUES
     (100,10,'1.6 TDI',1598,'Diesel','Dizel',110,81,'2013-01-01','2020-12-01','1.6 TDI'),
     (101,10,'1.4 TSI',1395,'Petrol','Benzin',125,92,'2013-01-01','2020-12-01','1.4 TSI'),
     (102,10,'2.0 TDI',1968,'Diesel','Dizel',150,110,'2013-01-01','2020-12-01','2.0 TDI'),
     (103,10,'1.2 TSI',1197,'Petrol','Benzin',105,77,'2013-01-01','2020-12-01','1.2 TSI'),
     (110,11,'2.0 TDI',1968,'Diesel','Dizel',150,110,'2015-01-01','2020-12-01','2.0 TDI');
    INSERT INTO vehicle_brands(id,name,display_name) VALUES(2,'SKODA','SKODA');
    INSERT INTO vehicle_models(id,brand_id,name) VALUES(20,2,'OCTAVIA III'),(21,2,'SUPERB II');
    INSERT INTO vehicle_types(id,model_id,name,cc,fuel_type,fuel_name,hp,kwt,year_of_constr_from,year_of_constr_to,search_text) VALUES
     (200,20,'1.6 TDI',1598,'Diesel','Dizel',110,81,'2013-01-01','2020-12-01','SKODA OCTAVIA III 1.6 TDI'),
     (201,20,'1.4 TSI',1395,'Petrol','Benzin',150,110,'2013-01-01','2020-12-01','SKODA OCTAVIA III 1.4 TSI'),
     (210,21,'2.0 TDI',1968,'Diesel','Dizel',150,110,'2015-01-01','2020-12-01','SKODA SUPERB II 2.0 TDI'),
     (211,21,'1.8 TSI',1798,'Petrol','Benzin',160,118,'2015-01-01','2020-12-01','SKODA SUPERB II 1.8 TSI');`);
  await schema.pool.query(`INSERT INTO product_enrichment_jobs(supplier_item_id,supplier_code,supplier_brand,status)
    SELECT id,code,product_data->>'uk','complete' FROM supplier_items WHERE id=$1`, [groupIds.deepDinamik]);
  await schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload,match_basis)
    SELECT id,code,product_data->>'uk','https://www.trodo.com/x','test','MANN','HU900',$2,'{"type":"exact_part"}' FROM supplier_items WHERE id=$1`,
  [groupIds.deepDinamik, JSON.stringify({ vehicles: [{ model: "GOLF VII" }], specifications: [], oemNumbers: {} })]);
  await schema.pool.query(`INSERT INTO product_vehicle_fitments(supplier_item_id,source_index,source_vehicle,vehicle_type_id,match_status,matcher_version)
    VALUES($1,0,'{"model":"GOLF VII"}',103,'matched','t')`, [groupIds.deepDinamik]);
  for (const [key, disc] of Object.entries(ateDiscs)) {
    const fitted = [...disc.fits ?? [], ...disc.stale ?? []];
    if (fitted.length) {
      // A stale fitment names the type's engine while the payload now holds another one at the same index.
      const vehicles = fitted.map(typeId => ({ model: typeNames[typeId][0], engine: disc.stale?.includes(typeId) ? "2.0 TFSI" : typeNames[typeId][1] }));
      await schema.pool.query(`INSERT INTO product_enrichment_jobs(supplier_item_id,supplier_code,supplier_brand,status)
        SELECT id,code,product_data->>'uk','complete' FROM supplier_items WHERE id=$1`, [ate[key]]);
      await schema.pool.query(`INSERT INTO product_enrichments(supplier_item_id,supplier_code,supplier_brand,source_url,source_method,manufacturer,manufacturer_part_number,payload,match_basis)
        SELECT id,code,product_data->>'uk','https://www.trodo.com/x','test','ATE',code,$2,'{"type":"exact_part"}' FROM supplier_items WHERE id=$1`,
      [ate[key], JSON.stringify({ vehicles, specifications: [], oemNumbers: {} })]);
      for (const [index, typeId] of fitted.entries())
        await schema.pool.query(`INSERT INTO product_vehicle_fitments(supplier_item_id,source_index,source_vehicle,vehicle_type_id,match_status,matcher_version)
          VALUES($1,$2,$3,$4,'matched','t')`, [ate[key], index, { model: typeNames[typeId][0], engine: typeNames[typeId][1] }, typeId]);
    }
    for (const [mode, typeIds] of [["remove", disc.remove ?? []], ["add", disc.add ?? []]] as const)
      for (const typeId of typeIds)
        await schema.pool.query(`INSERT INTO product_override_fitments(product_id,vehicle_type_id,mode)
          SELECT product_id,$2,$3 FROM product_sources WHERE supplier_item_id=$1`, [ate[key], typeId, mode]);
  }
  await syncSharedLinks(schema.pool);
  // The refresh shares the enrichment with the Başbuğ row of the same product; without that link (an enrichment the
  // Başbuğ row does not get), only the secondary offer fits.
  await schema.pool.query("DELETE FROM product_enrichment_shared_links WHERE supplier_item_id=$1", [groupIds.deepBasbug]);
  const [{ db }, partnerModule, catalogModule] = await Promise.all([
    import("../src/lib/db"), import("../src/modules/partner/catalog"), import("../src/modules/store/catalog")]);
  epoch = await import("../src/modules/store/listing-epoch");
  partner = partnerModule;
  catalog = catalogModule;
  closeDb = () => db.end();
});
after(async () => { await closeDb?.(); await schema?.drop(); });

const search = (q: string, input: { limit?: number; vehicleTypeId?: number | null; partNo?: string; discountBps?: number } = {}) =>
  partner.searchPartnerProducts({ q, partNo: input.partNo, limit: input.limit ?? 30, vehicleTypeId: input.vehicleTypeId ?? null, discountBps: input.discountBps ?? 0 });

test("limit 30 returns 30 parts in the storefront's order, past one storefront page (#1093)", async () => {
  const ranked = await catalog.rankedSearchIds("textar fren balatasi", "all");
  assert.equal(ranked.length, 40);
  const { products } = await search("textar fren balatasi");
  assert.equal(products.length, 30);
  assert.deepEqual(products.map(product => product.id), ranked.slice(0, 30));
  assert.ok(products.every(product => product.contractVersion === "1.3" && product.fitmentLevel === null && product.exactFitment.status === "NOT_REQUESTED"));
});

test("an exact part number returns that part only", async () => {
  const { products, source } = await search("", { partNo: "tex-1033" });
  assert.equal(source, "part_no");
  assert.deepEqual(products.map(product => product.partNo), ["TEX 1033"]);
});

test("with a vehicle: the engine type's fits first, then the model's, then the rest, none dropped (#1093)", async () => {
  // Deep in the ranking: an admin linked the 36th part to the type, the 26th fits another type of the model (engine
  // level), the 31st names the model in its description.
  const ranked = await catalog.rankedSearchIds("textar balata", "all");
  const product = async (id: string) => (await schema.pool.query<{ product_id: string }>("SELECT product_id::text FROM product_sources WHERE supplier_item_id=$1", [id])).rows[0].product_id;
  await schema.pool.query("INSERT INTO product_override_fitments(product_id,vehicle_type_id,mode) VALUES($1,$2,'add')", [await product(ranked[35]), vehicleTypeId]);
  await schema.pool.query("INSERT INTO storefront_model_fits(model_id,supplier_item_id) VALUES(10,$1)", [ranked[25]]);
  await schema.pool.query("INSERT INTO product_model_fitments(supplier_item_id,model_id,source_text) VALUES($1,10,'GOLF VII')", [ranked[30]]);
  const { products } = await search("textar balata", { vehicleTypeId });
  assert.equal(products.length, 30);
  assert.deepEqual(products.slice(0, 3).map(item => [item.id, item.fitmentLevel, item.exactFitment.status]), [
    [ranked[35], "guaranteed", "CONFIRMED"], [ranked[25], "likely", "NOT_CONFIRMED"], [ranked[30], "likely", "NOT_CONFIRMED"]]);
  assert.deepEqual(products[0].exactFitment.matchedVehicleTypeIds, [vehicleTypeId]);
  assert.deepEqual(products.slice(3).map(item => item.id), ranked.slice(0, 28).filter(id => id !== ranked[25]));
  assert.ok(products.slice(3).every(item => item.fitmentLevel === "unknown"));
  // The admin removed the type from a product that fits another type of the model: a storefront mismatch, so not
  // likely and not put first.
  await schema.pool.query("INSERT INTO storefront_model_fits(model_id,supplier_item_id) VALUES(10,$1)", [ranked[33]]);
  await schema.pool.query("INSERT INTO product_override_fitments(product_id,vehicle_type_id,mode) VALUES($1,$2,'remove')", [await product(ranked[33]), vehicleTypeId]);
  const removed = await search("textar balata", { vehicleTypeId, limit: 29 });
  assert.deepEqual(removed.products.slice(0, 3).map(item => item.id), [ranked[35], ranked[25], ranked[30]]);
  assert.ok(!removed.products.slice(0, 3).some(item => item.id === ranked[33]));
  const all = await search("textar balata", { vehicleTypeId: 101 });
  // Type 101 (same model, not removed) still counts it as likely.
  assert.equal(all.products.find(item => item.id === ranked[33])?.fitmentLevel, "likely");
  // Another model's vehicle: nothing fits, the search's order stays.
  const other = await search("textar balata", { vehicleTypeId: 110 });
  assert.deepEqual(other.products.map(item => item.id), ranked.slice(0, 30));
});

test("an identical request within the window is answered from memory; another limit is not (#1093)", async () => {
  const first = await search("tex balata", { limit: 10 });
  const again = await search("TEX BALATA", { limit: 10 });
  assert.equal(again.products, first.products);
  const other = await search("tex balata", { limit: 11 });
  assert.notEqual(other.products, first.products);
  assert.deepEqual(other.products.slice(0, 10).map(item => item.id), first.products.map(item => item.id));
});

test("a changed partner discount (#1130) is not answered from the cached prices", async () => {
  const before = await search("tex balata", { limit: 5 });
  const discounted = await search("tex balata", { limit: 5, discountBps: 1000 });
  assert.notEqual(discounted.products, before.products);
  assert.deepEqual(discounted.products.map(item => item.id), before.products.map(item => item.id));
  for (const [index, product] of discounted.products.entries()) {
    const list = before.products[index];
    assert.equal(list.discountBps, 0);
    assert.equal(product.listPriceKurus, list.listPriceKurus);
    assert.equal(product.discountBps, 1000);
    assert.equal(product.b2bPriceKurus, Math.round((list.listPriceKurus ?? 0) * 0.9));
  }
});

test("X-Partner-Customer-Id (#1207): the products route prices per customer from a short cache a save drops; an invalid one is 400", async () => {
  const saved = { keys: process.env.PARTNER_API_KEYS, fallback: process.env.PARTNER_B2B_DISCOUNT_BPS };
  process.env.PARTNER_API_KEYS = `bakimx:${"k".repeat(24)},other:${"o".repeat(24)}`;
  delete process.env.PARTNER_B2B_DISCOUNT_BPS;
  try {
    const [{ NextRequest }, route, customers, discounts] = await Promise.all([import("next/server"), import("../src/app/api/partner/v1/products/route"),
      import("../src/modules/partner/customers"), import("../src/modules/partner/discounts")]);
    const get = (headers: Record<string, string> = {}) => route.GET(new NextRequest("https://getirbakim.com/api/partner/v1/products?q=tex%20balata&limit=3",
      { headers: { authorization: `Bearer ${"k".repeat(24)}`, ...headers } }));
    const rates = async (customer?: string) => {
      const response = await get(customer ? { "x-partner-customer-id": customer } : {});
      assert.equal(response.status, 200);
      return [...new Set(((await response.json()) as { products: { discountBps: number }[] }).products.map(product => product.discountBps))];
    };
    for (const bad of ["1234567890", "12345678901", "ws 42", "-ws"]) {
      const response = await get({ "x-partner-customer-id": bad });
      assert.deepEqual([response.status, await response.json()], [400, { error: { code: "VALIDATION_ERROR", message: "Invalid X-Partner-Customer-Id." } }], bad);
    }
    assert.equal((await schema.pool.query("SELECT 1 FROM partner_customers")).rowCount, 0);
    // A new customer is registered and gets the partner's discount (none here).
    assert.deepEqual(await rates("ws_1"), [0]);
    assert.deepEqual((await schema.pool.query("SELECT partner_code,external_ref,discount_bps FROM partner_customers")).rows,
      [{ partner_code: "bakimx", external_ref: "ws_1", discount_bps: null }]);
    await customers.saveCustomerDiscount("bakimx", "ws_1", 1000, null);
    assert.deepEqual([await rates("ws_1"), await rates("ws_2"), await rates()], [[1000], [0], [0]]);
    // Cached per (partner, customer): a write behind the panel's back is not seen yet, other keys are their own.
    await schema.pool.query("UPDATE partner_customers SET discount_bps=1500 WHERE external_ref='ws_1'");
    assert.deepEqual(await customers.cachedCustomerDiscount("bakimx", "ws_1", 0), { discountBps: 1000, source: "customer" });
    assert.deepEqual(await customers.cachedCustomerDiscount("other", "ws_1", 0), { discountBps: 0, source: "none" });
    // A customer save drops it at once in this process, and so does a partner save.
    await customers.saveCustomerDiscount("bakimx", "ws_1", 1200, null);
    assert.deepEqual(await rates("ws_1"), [1200]);
    await schema.pool.query("UPDATE partner_customers SET discount_bps=NULL WHERE external_ref='ws_1'");
    await discounts.savePartnerDiscount("bakimx", 500, null);
    assert.deepEqual([await rates("ws_1"), await rates("ws_2"), await rates()], [[500], [500], [500]]);
    await discounts.savePartnerDiscount("bakimx", null, null);
    // #1537: a mandatory header refuses a headerless search and still answers one with it; switching off is seen at once.
    const required = await import("../src/modules/partner/customer-required");
    assert.equal((await get()).status, 200);
    await required.setCustomerRefRequired("bakimx", true, null);
    const refused = await get();
    assert.deepEqual([refused.status, await refused.json()], [400, { error: { code: "VALIDATION_ERROR", message: "X-Partner-Customer-Id is required." } }]);
    assert.equal((await get({ "x-partner-customer-id": "ws_1" })).status, 200);
    await required.setCustomerRefRequired("bakimx", false, null);
    assert.equal((await get()).status, 200);
    // The requirement lookup failing is not a pass: a headerless search fails closed.
    discounts.bumpDiscountGeneration();
    await schema.pool.query("ALTER TABLE partner_settings RENAME TO partner_settings_away");
    const quiet = console.error;
    console.error = () => undefined;
    try {
      assert.notEqual((await get()).status, 200);
    } finally {
      console.error = quiet;
      await schema.pool.query("ALTER TABLE partner_settings_away RENAME TO partner_settings");
    }
    // A customer read that fails is logged and answered with the partner's discount.
    await schema.pool.query("ALTER TABLE partner_customers RENAME TO partner_customers_away");
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => { errors.push(args); };
    try {
      assert.deepEqual(await customers.cachedCustomerDiscount("bakimx", "ws_3", 700), { discountBps: 700, source: "env" });
    } finally {
      console.error = original;
      await schema.pool.query("ALTER TABLE partner_customers_away RENAME TO partner_customers");
    }
    assert.equal(errors.length, 1);
  } finally {
    if (saved.keys === undefined) delete process.env.PARTNER_API_KEYS; else process.env.PARTNER_API_KEYS = saved.keys;
    if (saved.fallback !== undefined) process.env.PARTNER_B2B_DISCOUNT_BPS = saved.fallback;
  }
});

test("a product sold by two suppliers is one result with both offers, priced by the cheaper; a hidden product is not listed", async () => {
  const offers = (await schema.pool.query<{ item_id: string; primary_id: string }>("SELECT item_id::text,primary_id::text FROM product_offers WHERE primary_id=$1", [groupIds.basbug])).rows;
  assert.deepEqual(offers.map(row => row.item_id).sort(), [groupIds.basbug, groupIds.dinamik].sort());
  const { products } = await search("textar fren diski");
  assert.deepEqual(products.map(item => item.id), [groupIds.basbug]);
  const [disc] = products;
  assert.deepEqual(disc.offers.map(offer => offer.supplierDisplayName), ["Başbuğ", "Dinamik"]);
  const [basbugOffer, dinamikOffer] = disc.offers.map(offer => offer.informationalPriceKurus!);
  assert.ok(dinamikOffer < basbugOffer, "Dinamik is cheaper");
  assert.deepEqual([disc.listPriceKurus, disc.b2bPriceKurus], [dinamikOffer, dinamikOffer]);
  assert.equal(disc.partNo, "TEX 92000");
  // The hidden disc is a real match the storefront drops: found by its own number only while not hidden.
  assert.equal((await schema.pool.query("SELECT hidden FROM commerce_item_overrides WHERE supplier_item_id=$1", [groupIds.hidden])).rows[0]?.hidden, true);
  assert.equal((await search("", { partNo: "TEX 93000" })).products.length, 0);
  assert.equal((await search("", { partNo: "TEX 92000" })).products.length, 1);
});

test("with a vehicle, a part linked to its type is found in the whole match set, below the ranked depth (#1119)", async () => {
  const ranked = await catalog.rankedSearchIds("mann yag filtresi", "all");
  assert.equal(ranked.length, 200);
  // MAN W250 ranks 250th of 300 (changed 250 minutes ago, newest first among equal matches): outside the ranked depth.
  const deep = (await schema.pool.query<{ id: string; product_id: string }>(`SELECT s.id::text,ps.product_id::text FROM supplier_items s
    JOIN product_sources ps ON ps.supplier_item_id=s.id WHERE s.code='MAN W250'`)).rows[0];
  assert.ok(!ranked.includes(deep.id));
  await schema.pool.query("INSERT INTO product_override_fitments(product_id,vehicle_type_id,mode) VALUES($1,102,'add')", [deep.product_id]);
  const { products } = await search("mann yag filtresi", { vehicleTypeId: 102 });
  assert.equal(products.length, 30);
  assert.deepEqual([products[0].partNo, products[0].fitmentLevel, products[0].exactFitment.status], ["MAN W250", "guaranteed", "CONFIRMED"]);
  // The rest are the search's top matches, none dropped.
  assert.deepEqual(products.slice(1).map(item => item.id), ranked.slice(0, 29));
  assert.ok(products.slice(1).every(item => item.fitmentLevel === "unknown"));
  // Without the vehicle it stays out of the first page.
  assert.ok(!(await search("mann yag filtresi")).products.some(item => item.id === deep.id));
});

test("a fit of the secondary offer alone lists the product, ranked below the depth, first as guaranteed (#1119)", async () => {
  const offers = (await schema.pool.query<{ item_id: string }>("SELECT item_id::text FROM product_offers WHERE primary_id=$1", [groupIds.deepBasbug])).rows;
  assert.deepEqual(offers.map(row => row.item_id).sort(), [groupIds.deepBasbug, groupIds.deepDinamik].sort());
  // Only the Dinamik row is linked to the type; the Başbuğ primary, which the search lists, is not, and ranks below 200.
  const fitted = await catalog.typeFittedIds(103);
  assert.ok(fitted.includes(groupIds.deepDinamik) && !fitted.includes(groupIds.deepBasbug));
  assert.ok(!(await catalog.rankedSearchIds("mann yag filtresi", "all")).includes(groupIds.deepBasbug));
  const { products } = await search("mann yag filtresi", { vehicleTypeId: 103 });
  assert.equal(products.length, 30);
  assert.deepEqual([products[0].id, products[0].fitmentLevel, products[0].offers.length], [groupIds.deepBasbug, "guaranteed", 2]);
  assert.ok(products.slice(1).every(item => item.fitmentLevel !== "guaranteed"));
});

/** The rows fittedProductIds read before #1395, live over every type the vehicle words match: the reference. */
async function fittedBefore(words: string) {
  return new Set((await schema.pool.query<{ id: string }>(`WITH types AS MATERIALIZED (SELECT v.id FROM vehicle_types v
     WHERE to_tsvector('simple', search_normalize(v.search_text)) @@ to_tsquery('simple', $1)),
    fits AS MATERIALIZED (SELECT f.supplier_item_id,f.source_index,f.source_vehicle,f.vehicle_type_id FROM types JOIN product_vehicle_fitments f ON f.vehicle_type_id=types.id),
    trusted AS MATERIALIZED (SELECT e.supplier_item_id,e.donor_item_id,e.payload->'vehicles' AS vehicles FROM storefront_enrichments e
     JOIN supplier_items s ON s.id=e.supplier_item_id AND s.code=e.supplier_code AND s.product_data->>'uk'=e.supplier_brand
     AND (e.match_basis->>'type'='exact_part' OR e.match_basis->>'supplierOem'=e.donor_oem)
     WHERE e.donor_item_id IN (SELECT supplier_item_id FROM fits)),
    decided AS MATERIALIZED (SELECT ps.supplier_item_id,o.vehicle_type_id,o.mode FROM types
     JOIN product_override_fitments o ON o.vehicle_type_id=types.id JOIN product_sources ps ON ps.product_id=o.product_id)
    SELECT id::text FROM (SELECT t.supplier_item_id AS id FROM fits f JOIN trusted t ON t.donor_item_id=f.supplier_item_id AND f.source_vehicle=t.vehicles->f.source_index
     WHERE (t.supplier_item_id,f.vehicle_type_id) NOT IN (SELECT supplier_item_id,vehicle_type_id FROM decided WHERE mode='remove')
    UNION SELECT supplier_item_id FROM decided WHERE mode='add') fitted`, [prefixTsQuery(vehicleWords(words))])).rows.map(row => row.id));
}
const vehicleWords = (words: string) => wholeWords(parseSearchQuery(words, { years: true }));
/** vehicleFittedHits for the vehicle words over `hits`, read from the hits or from the types (#1407). */
async function fittedHits(words: string, hits: string[], by: "hits" | "types") {
  return catalog.vehicleFittedHits(await catalog.vehicleSearchScope(vehicleWords(words)), hits, words, undefined, by);
}
const discsOf = (rowIds: Iterable<string>) => Object.keys(ate).filter(key => new Set(rowIds).has(ate[key])).sort();
const reads = ["hits", "types"] as const;
/** The statements `run` sends on any connection, with its value. */
async function sentBy<T>(run: () => Promise<T>) {
  const original = pg.Client.prototype.query;
  const sent: string[] = [];
  pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
    const config = args[0];
    sent.push(typeof config === "string" ? config : (config as { text?: string } | undefined)?.text ?? "");
    return (original as (...rest: unknown[]) => unknown).apply(this, args);
  } as typeof original;
  try { return { value: await run(), sent }; }
  finally { pg.Client.prototype.query = original; }
}
/** Runs `run` with the given settings, restoring them after. */
async function withEnv<T>(settings: Record<string, string>, run: () => Promise<T>) {
  const saved = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  Object.assign(process.env, settings);
  try { return await run(); }
  finally { for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value; }
}
const withLimit = <T>(limit: string, run: () => Promise<T>) => withEnv({ VEHICLE_SEARCH_MAX_LIVE_TYPES: limit }, run);
/** The search's ranked ids under `settings`, reloaded (an edit's bump): the cached rankings do not follow the settings. */
async function rankedUnder(settings: Record<string, string>, q: string) {
  await epoch.invalidateListings();
  return withEnv(settings, () => catalog.rankedSearchIds(q, "all"));
}
const tdiDiscs = ["bothTdiRemoved", "octaviaTdi", "passat", "superbAdded", "superbInName", "superbTdi"];

test("a search's vehicle reading (#1395, #1407): whole models from the model fits, other types from the hits or the types, the rows the live read gave before", async () => {
  // Whole: both OCTAVIA III types. Partial: one of SUPERB II's two types. Mixed: "tdi" is PASSAT's only type (a whole
  // model) and one or two types of GOLF VII, OCTAVIA III and SUPERB II.
  const cases: [string, string[]][] = [
    ["octavia", ["bothTdiRemoved", "octaviaAdded", "octaviaTdi", "octaviaTsi", "superbInName"]],
    ["superb tdi", ["superbAdded", "superbTdi"]],
    ["tdi", ["bothTdiRemoved", "octaviaTdi", "passat", "superbAdded", "superbInName", "superbTdi"]],
  ];
  // The ATE discs and a few pads, in an order of their own: the fitted ones come back in it.
  const hits = [...Object.values(ate), ...ids.slice(0, 3)].reverse();
  for (const [words, discs] of cases) {
    const before = await fittedBefore(words);
    for (const by of reads) {
      const fitted = await fittedHits(words, hits, by);
      // A removed type drops its fitment only (bothTdiRemoved still fits 200), a stale one never counts, an added type lists the row.
      assert.deepEqual(discsOf(fitted), discs, `${words} from the ${by}`);
      assert.deepEqual(fitted, hits.filter(id => before.has(id)), `${words} from the ${by}`);
    }
  }
  // No hits: nothing is read.
  const tdiScope = await catalog.vehicleSearchScope(vehicleWords("tdi"));
  for (const by of [...reads, undefined]) assert.deepEqual(await catalog.vehicleFittedHits(tdiScope, [], "tdi", undefined, by), [], by);
  // The whole model is not read live: the model fits alone decide it, so a row the refresh has not written yet is missing.
  await schema.pool.query("DELETE FROM storefront_model_fits WHERE model_id=20 AND supplier_item_id=$1", [ate.octaviaTsi]);
  for (const by of reads) assert.deepEqual(discsOf(await fittedHits("octavia", hits, by)), ["bothTdiRemoved", "octaviaAdded", "octaviaTdi", "superbInName"], by);
  await schema.pool.query("SELECT storefront_make_fits_refresh($1::uuid[])", [[ate.octaviaTsi]]);
  for (const by of reads) assert.deepEqual(discsOf(await fittedHits("octavia", hits, by)), ["bothTdiRemoved", "octaviaAdded", "octaviaTdi", "octaviaTsi", "superbInName"], by);
});

test("without `by`, many hits per partly matched type read from the types, fewer from the hits; the same rows (#1407)", async () => {
  // "superb tdi": one type (210). Every supplier row is a hit: at least 300 per type, so the type-driven read.
  const scope = await catalog.vehicleSearchScope(vehicleWords("superb tdi"));
  assert.deepEqual(scope, { models: [], types: [210] });
  const everyRow = (await schema.pool.query<{ id: string }>("SELECT id::text FROM supplier_items ORDER BY code")).rows.map(row => row.id);
  assert.ok(everyRow.length >= 300, `${everyRow.length} rows`);
  const before = await fittedBefore("superb tdi");
  const fromTypes = (text: string) => text.includes("array_agg(f.source_index) AS idx"), fromHits = (text: string) => text.includes("unnest($1::uuid[]) h(id)");
  for (const [hits, typeDriven] of [[everyRow, true], [everyRow.slice(0, 299), false]] as const) {
    const { value, sent } = await sentBy((): Promise<string[]> => catalog.vehicleFittedHits(scope, [...hits], "superb tdi"));
    assert.deepEqual(value, hits.filter(id => before.has(id)), `${hits.length} hits`);
    assert.deepEqual([sent.some(fromTypes), sent.some(fromHits)], [typeDriven, !typeDriven], `${hits.length} hits`);
  }
  assert.deepEqual(discsOf(await catalog.vehicleFittedHits(scope, everyRow, "superb tdi")), ["superbAdded", "superbTdi"]);
});

test("part + vehicle searches list the fitted discs (#1395): a whole model, a single type and a mixed reading", async () => {
  for (const [q, discs] of [
    ["ate fren diski octavia", ["bothTdiRemoved", "octaviaAdded", "octaviaTdi", "octaviaTsi", "superbInName"]],
    // The first split that finds fitted parts wins: "tdi" after "ate fren diski superb" (a name match), before "superb tdi".
    ["ate fren diski superb tdi", ["superbInName"]],
    ["ate fren diski tdi", ["bothTdiRemoved", "octaviaTdi", "passat", "superbAdded", "superbInName", "superbTdi"]],
  ] as const) {
    assert.deepEqual(discsOf(await catalog.rankedSearchIds(q, "all")), discs, q);
    const { products } = await search(q);
    assert.deepEqual(discsOf(products.map(product => product.id)), discs, q);
    assert.equal(products.length, discs.length, q);
  }
});

test("a reading past VEHICLE_SEARCH_MAX_LIVE_TYPES partly matched types is read after the other splits, longest vehicle first; without fitted parts it is a plain search (#1395, #1407)", async () => {
  const ranked = async (limit: string, q: string) => discsOf(await rankedUnder({ VEHICLE_SEARCH_MAX_LIVE_TYPES: limit }, q));
  const tdi = tdiDiscs;
  // "tdi": four types of partly matched models (GOLF VII 100 and 102, OCTAVIA III 200, SUPERB II 210) and PASSAT, whole;
  // "superb tdi" one. Under 3 the "tdi" split is deferred, so "superb tdi" is read in its turn and wins; under 500
  // (blank or invalid settings) "tdi" is read first and "ate fren diski superb" finds the disc named SUPERB.
  const superbTdi = "ate fren diski superb tdi";
  assert.deepEqual(await ranked("3", superbTdi), ["superbAdded", "superbTdi"]);
  for (const setting of ["", " ", "abc", "-1", "2.5"]) assert.deepEqual(await ranked(setting, superbTdi), ["superbInName"], JSON.stringify(setting));
  // 0 defers both "tdi" and "superb tdi": the longer vehicle phrase is read first.
  assert.deepEqual(await ranked("0", superbTdi), ["superbAdded", "superbTdi"]);
  const longest = await withLimit("0", () => catalog.suggestProducts(superbTdi, "all"));
  assert.deepEqual(longest.vehicleScope, { productText: "ate fren diski", vehicleText: "superb tdi", fitted: true });
  // A whole model is never deferred.
  assert.deepEqual(await ranked("0", "ate fren diski octavia"), ["bothTdiRemoved", "octaviaAdded", "octaviaTdi", "octaviaTsi", "superbInName"]);
  // "tdi" the only vehicle reading and deferred: its fitted discs, with the vehicle notice, as when it is read in its turn.
  assert.deepEqual(await ranked("3", "ate fren diski tdi"), tdi);
  const suggested = await withLimit("3", () => catalog.suggestProducts("ate fren diski tdi", "all"));
  assert.deepEqual([suggested.vehicleScope, suggested.correctedQuery], [{ productText: "ate fren diski", vehicleText: "tdi", fitted: true }, undefined]);
  assert.ok(suggested.products.length > 0 && suggested.products.every(item => item.kind === "product" && tdi.includes(discsOf([item.id])[0])));
  // A deferred reading without fitted parts is not a "not fitted" reading: the product part's matches, as a plain search
  // without a vehicle notice. No TEXTAR disc fits a TDI.
  const textar = await withLimit("3", () => catalog.rankedSearchIds("textar fren diski tdi", "all"));
  assert.deepEqual(textar, await catalog.rankedSearchIds("textar fren diski", "all"));
  assert.deepEqual(textar, [groupIds.basbug]);
  const plain = await withLimit("3", () => catalog.suggestProducts("textar fren diski tdi", "all"));
  assert.deepEqual([plain.vehicleScope, plain.correctedQuery, plain.products.map(item => item.kind === "product" && item.id)], [undefined, undefined, [groupIds.basbug]]);
  // The corrected pass: "diskj" matches nothing as typed; the corrected product part is read with the deferred "tdi",
  // and the notice names the correction.
  await schema.pool.query("SELECT refresh_search_vocabulary()");
  assert.deepEqual(await ranked("3", "ate fren diskj tdi"), tdi);
  const corrected = await withLimit("3", () => catalog.suggestProducts("ate fren diskj tdi", "all"));
  assert.deepEqual([corrected.vehicleScope, corrected.correctedQuery], [{ productText: "ate fren diski", vehicleText: "tdi", fitted: true }, undefined]);
});

test("next to a name match, a deferred word leading the query qualifies the part; trailing, it still reads fitted (#1407)", async () => {
  const limit = { VEHICLE_SEARCH_MAX_LIVE_TYPES: "3" };
  // "tdi fren diski" matches the TRW disc's name; "tdi" leads, so it is no vehicle: the name match alone, no notice
  // (as "benzin pompası", "dizel enjektör" list their pumps and injectors).
  assert.deepEqual(await rankedUnder(limit, "tdi fren diski"), [groupIds.tdiNamed]);
  const leading = await withEnv(limit, () => catalog.suggestProducts("tdi fren diski", "all"));
  assert.deepEqual([leading.vehicleScope, leading.correctedQuery], [undefined, undefined]);
  // Trailing ("fren diski tdi", the same name match): the discs linked to a TDI type with the notice, the name match too.
  const trailing = await rankedUnder(limit, "fren diski tdi");
  assert.deepEqual(discsOf(trailing), tdiDiscs);
  assert.ok(trailing.includes(groupIds.tdiNamed));
  const notice = await withEnv(limit, () => catalog.suggestProducts("fren diski tdi", "all"));
  assert.deepEqual(notice.vehicleScope, { productText: "fren diski", vehicleText: "tdi", fitted: true });
  // Without a name match a leading deferred word is still read: "tdi ate fren diski" lists the TDI discs.
  assert.deepEqual(discsOf(await rankedUnder(limit, "tdi ate fren diski")), tdiDiscs);
  const unnamed = await withEnv(limit, () => catalog.suggestProducts("tdi ate fren diski", "all"));
  assert.deepEqual(unnamed.vehicleScope, { productText: "ate fren diski", vehicleText: "tdi", fitted: true });
});

test("VEHICLE_SEARCH_MAX_DEFERRED_HITS: a deferred split whose product part has more hits is no vehicle reading (#1407)", async () => {
  const values: unknown[] = [];
  const hitCount = (await schema.pool.query(catalog.searchHitIdsSql(parseSearchQuery("ate fren diski"), values, "all"), values)).rowCount ?? 0;
  assert.equal(hitCount, Object.keys(ate).length);
  const under = (setting: string) => ({ VEHICLE_SEARCH_MAX_LIVE_TYPES: "3", VEHICLE_SEARCH_MAX_DEFERRED_HITS: setting });
  const everyDisc = Object.keys(ate).sort();
  // At the limit the deferred "tdi" is read; one below, or 0, it is not: the product part's matches, plain. Blank or
  // invalid: 25000.
  for (const [setting, discs] of [[String(hitCount), tdiDiscs], [String(hitCount - 1), everyDisc], ["0", everyDisc],
    ["", tdiDiscs], [" ", tdiDiscs], ["abc", tdiDiscs], ["-1", tdiDiscs], ["2.5", tdiDiscs]] as const)
    assert.deepEqual(discsOf(await rankedUnder(under(setting), "ate fren diski tdi")), discs, JSON.stringify(setting));
  await epoch.invalidateListings();
  const plain = await withEnv(under(String(hitCount - 1)), () => catalog.suggestProducts("ate fren diski tdi", "all"));
  assert.deepEqual([plain.vehicleScope, plain.correctedQuery], [undefined, undefined]);
  // Only deferred splits: "superb tdi" (one type) is read in its turn whatever the setting.
  assert.deepEqual(discsOf(await rankedUnder(under("0"), "ate fren diski superb tdi")), ["superbAdded", "superbTdi"]);
});
