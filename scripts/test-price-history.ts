import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { after, before, test } from "node:test";
import type { PoolClient } from "pg";
import { isolatedSchema } from "./isolated-schema";
import { istanbulDay, loadPriceHistory, prunePriceHistory, recordPriceHistory } from "../src/modules/store/price-history";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";

// Daily lowest price history (#1871) in an isolated copy of the schema: change-point rows, the Istanbul day, pruning,
// the series reader, the immediate record after an admin save and the recorder's lock.
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let client: PoolClient;
let store: typeof import("../src/modules/admin/product-override-store");
let closeDb: () => Promise<void>;
let admin: string;
const [basbug, , dinamikCompany] = storefrontCompanies();

const at = (iso: string) => new Date(iso);
async function product(code: string, price = 100) {
  return (await schema.pool.query<{ id: string }>(`INSERT INTO store_products(supplier,code,name,brand,price_kurus,stock)
    VALUES('demo',$1,$1,'TEST',$2,5) RETURNING id::text`, [code, price])).rows[0].id;
}
const setPrice = (id: string, price: number) => schema.pool.query("UPDATE store_products SET price_kurus=$2 WHERE id=$1", [id, price]);
const record = (iso: string, itemIds?: string[]) => recordPriceHistory(client, { at: at(iso), itemIds, guardFloor: 0 });
/** [day, lowest price of the day, last price seen] of the item's rows. */
const rows = async (id: string) => (await schema.pool.query<{ day: string; min: number; last: number | null }>(
  "SELECT to_char(day,'YYYY-MM-DD') AS day,min_price_kurus AS min,last_price_kurus AS last FROM commerce_price_history WHERE item_id=$1 ORDER BY day", [id])).rows
  .map(row => [row.day, row.min, row.last]);
const addRow = (id: string, day: string, min: number, last: number | null, productId: string | null = null) =>
  schema.pool.query("INSERT INTO commerce_price_history VALUES($1,$2,$3,$4,$5)", [id, day, min, last, productId]);

before(async () => {
  schema = await isolatedSchema("price_history_test");
  client = await schema.pool.connect();
  admin = (await schema.pool.query<{ id: string }>(`INSERT INTO accounts(name,email,password_hash,role,approved)
    VALUES('Test Yönetici',$1,'x','admin',true) RETURNING id::text`, [`${randomUUID()}@example.com`])).rows[0].id;
  const [{ db }, storeModule] = await Promise.all([import("../src/lib/db"), import("../src/modules/admin/product-override-store")]);
  store = storeModule;
  closeDb = () => db.end();
});
after(async () => { client?.release(); await closeDb?.(); await schema?.drop(); });

test("istanbulDay follows Istanbul midnight, not UTC", () => {
  assert.equal(istanbulDay(at("2026-03-10T20:59:59Z")), "2026-03-10");
  assert.equal(istanbulDay(at("2026-03-10T21:00:00Z")), "2026-03-11");
  assert.equal(istanbulDay(at("2026-03-10T00:00:00Z")), "2026-03-10");
});

test("the day's lowest price is kept across samples", async () => {
  const id = await product("MIN-1", 100);
  await record("2026-04-01T08:00:00Z", [id]);
  await setPrice(id, 90); await record("2026-04-01T09:00:00Z", [id]);
  await setPrice(id, 100); await record("2026-04-01T10:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-04-01", 90, 100]]);
});

test("only change points are stored", async () => {
  const id = await product("CHG-1", 100);
  await record("2026-04-01T08:00:00Z", [id]);
  assert.deepEqual(await record("2026-04-02T08:00:00Z", [id]), { priced: 1, written: 0, closed: 0, skipped: [] });
  await setPrice(id, 80); await record("2026-04-03T08:00:00Z", [id]);
  await setPrice(id, 100); await record("2026-04-04T08:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-04-01", 100, 100], ["2026-04-03", 80, 80], ["2026-04-04", 80, 100]]);
});

test("the day boundary is Istanbul midnight", async () => {
  const id = await product("DAY-1", 100);
  await record("2026-05-01T20:59:59Z", [id]);
  await setPrice(id, 70); await record("2026-05-01T21:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-05-01", 100, 100], ["2026-05-02", 70, 70]]);
});

test("a dry run counts and writes nothing", async () => {
  const id = await product("DRY-1", 100);
  assert.deepEqual(await recordPriceHistory(client, { at: at("2026-04-01T08:00:00Z"), itemIds: [id], dryRun: true }), { priced: 1, written: 1, closed: 0, skipped: [] });
  assert.deepEqual(await rows(id), []);
});

test("a row that leaves the priced catalog gets a NULL marker, and pricing again the same day replaces it", async () => {
  const id = await product("NUL-1", 100);
  await record("2026-06-01T08:00:00Z", [id]);
  await schema.pool.query("DELETE FROM store_products WHERE id=$1", [id]);
  assert.deepEqual(await record("2026-06-02T08:00:00Z", [id]), { priced: 0, written: 0, closed: 1, skipped: [] });
  assert.deepEqual(await record("2026-06-03T08:00:00Z", [id]), { priced: 0, written: 0, closed: 0, skipped: [] }); // already closed
  assert.deepEqual(await rows(id), [["2026-06-01", 100, 100], ["2026-06-02", 100, null]]);
  await schema.pool.query("INSERT INTO store_products(id,supplier,code,name,brand,price_kurus,stock) VALUES($1,'demo','NUL-1','x','TEST',120,5)", [id]);
  await record("2026-06-02T09:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-06-01", 100, 100], ["2026-06-02", 100, 120]]);
});

test("rows a recorder run did not sample are untouched when it is limited to other ids", async () => {
  const a = await product("LIM-A", 100); const b = await product("LIM-B", 100);
  await record("2026-07-01T08:00:00Z", [a, b]);
  await schema.pool.query("DELETE FROM store_products WHERE id=$1", [b]);
  await record("2026-07-02T08:00:00Z", [a]);
  assert.deepEqual(await rows(b), [["2026-07-01", 100, 100]]);
});

test("a rise after an unchanged same-day sample keeps the day's lowest price", async () => {
  const id = await product("RISE-1", 100);
  await record("2026-08-01T08:00:00Z", [id]);
  await record("2026-08-02T05:00:00Z", [id]); // unchanged: no row
  await setPrice(id, 120); await record("2026-08-02T09:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-08-01", 100, 100], ["2026-08-02", 100, 120]]);
  await record("2026-08-03T05:00:00Z", [id]); // the next day starts at 120, not at the old lowest
  assert.deepEqual(await rows(id), [["2026-08-01", 100, 100], ["2026-08-02", 100, 120]]);
  assert.deepEqual((await loadPriceHistory(schema.pool, { itemIds: [id] }, { days: 3, at: at("2026-08-03T09:00:00Z") })).series.map(point => point.minPriceKurus), [100, 100, 120]);
});

test("pricing again the same day after a closing keeps the price it had before", async () => {
  const id = await product("RISE-2", 100);
  await record("2026-08-01T08:00:00Z", [id]);
  await record("2026-08-02T05:00:00Z", [id]); // unchanged
  await schema.pool.query("DELETE FROM store_products WHERE id=$1", [id]);
  await record("2026-08-02T07:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-08-01", 100, 100], ["2026-08-02", 100, null]]);
  await schema.pool.query("INSERT INTO store_products(id,supplier,code,name,brand,price_kurus,stock) VALUES($1,'demo','RISE-2','x','TEST',150,5)", [id]);
  await record("2026-08-02T09:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-08-01", 100, 100], ["2026-08-02", 100, 150]]);
});

test("prune keeps each item's anchor row, drops closed old items and old runs", async () => {
  const keep = randomUUID(); const closed = randomUUID(); const recent = randomUUID();
  // Now is 2026-09-30; the cutoff of 45 days is 2026-08-16.
  await schema.pool.query("DELETE FROM commerce_price_history");
  await addRow(keep, "2026-07-01", 100, 100); await addRow(keep, "2026-08-10", 90, 90); await addRow(keep, "2026-09-01", 80, 80);
  await addRow(closed, "2026-07-01", 100, 100); await addRow(closed, "2026-07-20", 100, null);
  await addRow(recent, "2026-09-20", 50, 50); await addRow(recent, "2026-09-25", 50, null);
  await schema.pool.query(`INSERT INTO commerce_price_history_runs(day,started_at,finished_at,priced,written,closed) VALUES
    ('2026-08-01',now(),now(),1,1,0),('2026-09-29',now(),now(),1,1,0)`);
  assert.equal(await prunePriceHistory(client, { at: at("2026-09-30T09:00:00Z") }), 3);
  assert.deepEqual(await rows(keep), [["2026-08-10", 90, 90], ["2026-09-01", 80, 80]]);
  assert.deepEqual(await rows(closed), []);
  assert.deepEqual(await rows(recent), [["2026-09-20", 50, 50], ["2026-09-25", 50, null]]);
  assert.deepEqual((await schema.pool.query("SELECT to_char(day,'YYYY-MM-DD') AS day FROM commerce_price_history_runs ORDER BY day")).rows.map(row => row.day), ["2026-09-29"]);
});

test("loadPriceHistory fills days from the latest row, takes the lowest across offers and reports coverage", async () => {
  await schema.pool.query("DELETE FROM commerce_price_history_runs");
  const a = randomUUID(); const b = randomUUID();
  await addRow(a, "2026-10-02", 100, 100); await addRow(a, "2026-10-05", 80, 80); await addRow(a, "2026-10-08", 80, null);
  await addRow(b, "2026-10-04", 90, 90);
  await schema.pool.query(`INSERT INTO commerce_price_history_runs(day,started_at,finished_at,priced,written,closed)
    VALUES('2026-10-02',now(),now(),1,1,0),('2026-10-03',now(),now(),1,1,0),('2026-10-05',now(),now(),1,1,0)`);
  const { series, coveredSince, unsampledDays } = await loadPriceHistory(schema.pool, { itemIds: [a, b] }, { days: 8, at: at("2026-10-08T09:00:00Z") });
  assert.equal(coveredSince, "2026-10-02");
  assert.deepEqual(unsampledDays, ["2026-10-01", "2026-10-04", "2026-10-06", "2026-10-07", "2026-10-08"]);
  assert.deepEqual(series.map(point => [point.day, point.minPriceKurus]), [
    ["2026-10-01", null], ["2026-10-02", 100], ["2026-10-03", 100], ["2026-10-04", 90],
    ["2026-10-05", 80], ["2026-10-06", 80], ["2026-10-07", 80], ["2026-10-08", 80]]);
  assert.deepEqual((await loadPriceHistory(schema.pool, { itemIds: [a] }, { days: 2, at: at("2026-10-09T09:00:00Z") })).series.map(point => point.minPriceKurus), [80, null]);
});

test("an offer regrouped to another product keeps its earlier days with the old product", async () => {
  const offer = randomUUID(); const other = randomUUID(); const oldProduct = randomUUID(); const newProduct = randomUUID();
  await addRow(offer, "2026-11-01", 100, 100, oldProduct);
  await addRow(offer, "2026-11-05", 100, 100, newProduct); // regrouped on the 5th
  await addRow(other, "2026-11-01", 120, 120, oldProduct);
  const days = (productId: string) => loadPriceHistory(schema.pool, { productId, itemIds: [] }, { days: 6, at: at("2026-11-06T09:00:00Z") })
    .then(history => history.series.map(point => point.minPriceKurus));
  assert.deepEqual(await days(oldProduct), [100, 100, 100, 100, 120, 120]);
  assert.deepEqual(await days(newProduct), [null, null, null, null, 100, 100]);
});

test("a recorder run writes a row when an offer moves to another product", async () => {
  const productA = (await schema.pool.query<{ id: string }>("INSERT INTO products(brand,part_number,variant,brand_label,code) VALUES('mvA','MOVE0001',0,'A','MOVE0001') RETURNING id::text")).rows[0].id;
  const productB = (await schema.pool.query<{ id: string }>("INSERT INTO products(brand,part_number,variant,brand_label,code) VALUES('mvB','MOVE0002',0,'B','MOVE0002') RETURNING id::text")).rows[0].id;
  const { rows: [item] } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK','MOV 99001','{"uk":"TEST","ac":"MOVE ITEM","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now()) RETURNING id::text`, [basbug]);
  await schema.pool.query("DELETE FROM product_sources WHERE supplier_item_id=$1", [item.id]);
  await schema.pool.query("INSERT INTO product_sources(supplier_item_id,product_id) VALUES($1,$2)", [item.id, productA]);
  await record("2026-11-10T08:00:00Z", [item.id]);
  await schema.pool.query("UPDATE product_sources SET product_id=$2 WHERE supplier_item_id=$1", [item.id, productB]);
  await record("2026-11-11T08:00:00Z", [item.id]);
  const stored = (await schema.pool.query<{ day: string; product_id: string }>("SELECT to_char(day,'YYYY-MM-DD') AS day,product_id::text FROM commerce_price_history WHERE item_id=$1 ORDER BY day", [item.id])).rows;
  assert.deepEqual(stored.map(row => [row.day, row.product_id]), [["2026-11-10", productA], ["2026-11-11", productB]]);
});

test("full runs: change points without itemIds, the empty-catalog and collapsed-supplier guards, --force", async () => {
  await schema.pool.query("DELETE FROM store_products");
  await schema.pool.query("DELETE FROM supplier_items");
  await schema.pool.query("DELETE FROM commerce_price_history");
  const demo: string[] = []; const dinamik: string[] = [];
  for (let n = 0; n < 6; n++) {
    demo.push(await product(`FULL-D${n}`, 100));
    dinamik.push((await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
      VALUES('dinamik',$1,'G','ALL',$2,'{"marka":"TEST","uk":"TEST","stokAdi":"FULL ITEM","ac":"FULL ITEM","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now()) RETURNING id::text`,
    [dinamikCompany, `FULL K${n} 10010`])).rows[0].id);
  }
  assert.deepEqual(await record("2026-12-01T08:00:00Z"), { priced: 12, written: 12, closed: 0, skipped: [] });
  assert.deepEqual(await record("2026-12-01T09:00:00Z"), { priced: 12, written: 0, closed: 0, skipped: [] });
  await setPrice(demo[0], 90); // a full run writes a change point
  assert.deepEqual(await record("2026-12-02T08:00:00Z"), { priced: 12, written: 1, closed: 0, skipped: [] });
  assert.deepEqual(await rows(demo[0]), [["2026-12-01", 100, 100], ["2026-12-02", 90, 90]]);
  // One demo row is deleted (its supplier is gone, so it always closes). Four of six dinamik rows lose their price:
  // that supplier is skipped, not closed.
  await schema.pool.query("DELETE FROM store_products WHERE id=$1", [demo[1]]);
  await schema.pool.query("UPDATE supplier_items SET price_data=NULL WHERE id=ANY($1)", [dinamik.slice(0, 4)]);
  assert.deepEqual(await record("2026-12-03T08:00:00Z"), { priced: 7, written: 0, closed: 1, skipped: ["dinamik"] });
  assert.equal((await rows(dinamik[0])).length, 1);
  // A dry run reports the guard too and writes nothing.
  assert.equal((await recordPriceHistory(client, { at: at("2026-12-03T09:00:00Z"), dryRun: true, guardFloor: 0 })).skipped[0], "dinamik");
  // The default floor of 50 rows keeps a small list from being stuck: the four rows close.
  assert.deepEqual(await recordPriceHistory(client, { at: at("2026-12-03T09:00:00Z"), dryRun: true }), { priced: 7, written: 0, closed: 4, skipped: [] });
  // --force=<supplier> closes just that supplier; another name leaves it skipped.
  assert.equal((await recordPriceHistory(client, { at: at("2026-12-03T09:00:00Z"), dryRun: true, guardFloor: 0, force: ["basbug"] })).skipped[0], "dinamik");
  assert.deepEqual(await recordPriceHistory(client, { at: at("2026-12-03T09:00:00Z"), dryRun: true, guardFloor: 0, force: ["dinamik"] }), { priced: 7, written: 0, closed: 4, skipped: [] });
  // Nothing priced at all: refused, nothing written, unless forced.
  await schema.pool.query("DELETE FROM store_products");
  await schema.pool.query("UPDATE supplier_items SET price_data=NULL");
  await assert.rejects(record("2026-12-04T08:00:00Z"), /no priced rows/);
  assert.equal((await rows(demo[2])).length, 1);
  const forced = await recordPriceHistory(client, { at: at("2026-12-04T08:00:00Z"), force: true });
  assert.deepEqual([forced.priced, forced.closed], [0, 11]);
  const closedRows = await rows(dinamik[0]);
  assert.deepEqual([closedRows.length, closedRows[1][0], closedRows[1][2]], [2, "2026-12-04", null]);
});

test("an admin price or campaign save records today's price at once", async () => {
  const { rows: [item] } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK','ADM 10010','{"uk":"TEST","ac":"ADMIN FREN BALATASI","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now()) RETURNING id::text`, [basbug]);
  await schema.pool.query("SELECT refresh_product_matches()");
  const productId = (await schema.pool.query<{ product_id: string }>("SELECT product_id::text FROM product_sources WHERE supplier_item_id=$1", [item.id])).rows[0].product_id;
  const today = istanbulDay(new Date());
  assert.equal((await store.persistProductOverride(schema.pool, productId, { price_kurus: 20000 }, admin)).ok, true);
  assert.deepEqual(await rows(item.id), [[today, 20000, 20000]]);
  assert.equal((await store.persistProductOverride(schema.pool, productId, { sale_price_kurus: 15000 }, admin)).ok, true);
  assert.deepEqual(await rows(item.id), [[today, 15000, 15000]]);
  // A save of a text field records nothing new.
  assert.equal((await store.persistProductOverride(schema.pool, productId, { name: "Yeni ad" }, admin)).ok, true);
  assert.deepEqual(await rows(item.id), [[today, 15000, 15000]]);
});

test("the recorder exits busy while another run holds the lock", async () => {
  const holder = await schema.pool.connect();
  try {
    await holder.query("SELECT pg_advisory_lock(20261001,schema_lock_key(13))");
    const result = await promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/record-price-history.ts", "record"], { env: process.env })
      .then(() => ({ code: 0, out: "" }), (error: { code: number; stdout: string }) => ({ code: error.code, out: error.stdout }));
    assert.equal(result.code, 3);
    assert.match(result.out, /"status":"busy"/);
  } finally { await holder.query("SELECT pg_advisory_unlock_all()"); holder.release(); }
  const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/record-price-history.ts", "record", "--dry-run"], { env: process.env });
  assert.match(stdout, /"status":"(ok|partial)"/);
});

test("the recorder reports status partial with exit code 2 when a supplier is skipped", async () => {
  await schema.pool.query("DELETE FROM commerce_price_history");
  await schema.pool.query("DELETE FROM store_products");
  await schema.pool.query("DELETE FROM supplier_items");
  // 60 priced dinamik rows, then 55 lose their price: above 20% and above the floor of 50.
  const marker = (await schema.pool.query<{ id: string }>("SELECT gen_random_uuid()::text AS id")).rows[0].id;
  await schema.pool.query(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    SELECT 'dinamik',$1,'G','ALL','BULK '||n||' '||$2,'{"marka":"TEST","uk":"TEST","stokAdi":"BULK ITEM","ac":"BULK ITEM","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now()
    FROM generate_series(1,60) n`, [dinamikCompany, marker]);
  const run = (...args: string[]) => promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/record-price-history.ts", "record", ...args], { env: process.env })
    .then(({ stdout }) => ({ code: 0, out: stdout }), (error: { code: number; stdout: string }) => ({ code: error.code, out: error.stdout }));
  assert.equal((await run()).code, 0);
  await schema.pool.query("UPDATE supplier_items SET price_data=NULL WHERE code LIKE 'BULK %'");
  await schema.pool.query(`UPDATE supplier_items SET price_data='{"nf":100}' WHERE code ~ '^BULK [1-5] '`);
  const partial = await run();
  assert.equal(partial.code, 2);
  assert.match(partial.out, /"status":"partial"/);
  assert.match(partial.out, /"skipped":\["dinamik"\]/);
  const forced = await run("--force=dinamik");
  assert.equal(forced.code, 0);
  assert.match(forced.out, /"closed":55/);
});
