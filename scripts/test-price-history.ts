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
const [basbug] = storefrontCompanies();

const at = (iso: string) => new Date(iso);
async function product(code: string, price = 100) {
  return (await schema.pool.query<{ id: string }>(`INSERT INTO store_products(supplier,code,name,brand,price_kurus,stock)
    VALUES('demo',$1,$1,'TEST',$2,5) RETURNING id::text`, [code, price])).rows[0].id;
}
const setPrice = (id: string, price: number) => schema.pool.query("UPDATE store_products SET price_kurus=$2 WHERE id=$1", [id, price]);
const record = (iso: string, itemIds?: string[]) => recordPriceHistory(client, { at: at(iso), itemIds });
const rows = async (id: string) => (await schema.pool.query<{ day: string; price: number | null }>(
  "SELECT to_char(day,'YYYY-MM-DD') AS day,min_price_kurus AS price FROM commerce_price_history WHERE item_id=$1 ORDER BY day", [id])).rows
  .map(row => [row.day, row.price]);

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
  assert.deepEqual(await rows(id), [["2026-04-01", 90]]);
});

test("only change points are stored", async () => {
  const id = await product("CHG-1", 100);
  await record("2026-04-01T08:00:00Z", [id]);
  assert.deepEqual(await record("2026-04-02T08:00:00Z", [id]), { priced: 1, written: 0, closed: 0 });
  await setPrice(id, 80); await record("2026-04-03T08:00:00Z", [id]);
  await setPrice(id, 100); await record("2026-04-04T08:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-04-01", 100], ["2026-04-03", 80], ["2026-04-04", 100]]);
});

test("the day boundary is Istanbul midnight", async () => {
  const id = await product("DAY-1", 100);
  await record("2026-05-01T20:59:59Z", [id]);
  await setPrice(id, 70); await record("2026-05-01T21:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-05-01", 100], ["2026-05-02", 70]]);
});

test("a dry run counts and writes nothing", async () => {
  const id = await product("DRY-1", 100);
  assert.deepEqual(await recordPriceHistory(client, { at: at("2026-04-01T08:00:00Z"), itemIds: [id], dryRun: true }), { priced: 1, written: 1, closed: 0 });
  assert.deepEqual(await rows(id), []);
});

test("a row that leaves the priced catalog gets a NULL marker, and pricing again the same day replaces it", async () => {
  const id = await product("NUL-1", 100);
  await record("2026-06-01T08:00:00Z", [id]);
  await schema.pool.query("DELETE FROM store_products WHERE id=$1", [id]);
  assert.deepEqual(await record("2026-06-02T08:00:00Z", [id]), { priced: 0, written: 0, closed: 1 });
  assert.deepEqual(await record("2026-06-03T08:00:00Z", [id]), { priced: 0, written: 0, closed: 0 }); // already closed
  assert.deepEqual(await rows(id), [["2026-06-01", 100], ["2026-06-02", null]]);
  await schema.pool.query("INSERT INTO store_products(id,supplier,code,name,brand,price_kurus,stock) VALUES($1,'demo','NUL-1','x','TEST',120,5)", [id]);
  await record("2026-06-02T09:00:00Z", [id]);
  assert.deepEqual(await rows(id), [["2026-06-01", 100], ["2026-06-02", 120]]);
});

test("rows a recorder run did not sample are untouched when it is limited to other ids", async () => {
  const a = await product("LIM-A", 100); const b = await product("LIM-B", 100);
  await record("2026-07-01T08:00:00Z", [a, b]);
  await schema.pool.query("DELETE FROM store_products WHERE id=$1", [b]);
  await record("2026-07-02T08:00:00Z", [a]);
  assert.deepEqual(await rows(b), [["2026-07-01", 100]]);
});

test("prune keeps each item's anchor row, drops closed old items and old runs", async () => {
  const keep = randomUUID(); const closed = randomUUID(); const recent = randomUUID();
  const insert = (id: string, day: string, price: number | null) => schema.pool.query("INSERT INTO commerce_price_history VALUES($1,$2,$3)", [id, day, price]);
  // Now is 2026-09-30; the cutoff of 45 days is 2026-08-16.
  await schema.pool.query("DELETE FROM commerce_price_history");
  await insert(keep, "2026-07-01", 100); await insert(keep, "2026-08-10", 90); await insert(keep, "2026-09-01", 80);
  await insert(closed, "2026-07-01", 100); await insert(closed, "2026-07-20", null);
  await insert(recent, "2026-09-20", 50); await insert(recent, "2026-09-25", null);
  await schema.pool.query(`INSERT INTO commerce_price_history_runs(day,started_at,finished_at,priced,written,closed) VALUES
    ('2026-08-01',now(),now(),1,1,0),('2026-09-29',now(),now(),1,1,0)`);
  assert.equal(await prunePriceHistory(client, { at: at("2026-09-30T09:00:00Z") }), 3);
  assert.deepEqual(await rows(keep), [["2026-08-10", 90], ["2026-09-01", 80]]);
  assert.deepEqual(await rows(closed), []);
  assert.deepEqual(await rows(recent), [["2026-09-20", 50], ["2026-09-25", null]]);
  assert.deepEqual((await schema.pool.query("SELECT to_char(day,'YYYY-MM-DD') AS day FROM commerce_price_history_runs ORDER BY day")).rows.map(row => row.day), ["2026-09-29"]);
});

test("loadPriceHistory fills days from the latest row, takes the lowest across offers and reports coverage", async () => {
  await schema.pool.query("DELETE FROM commerce_price_history_runs");
  const a = randomUUID(); const b = randomUUID();
  const insert = (id: string, day: string, price: number | null) => schema.pool.query("INSERT INTO commerce_price_history VALUES($1,$2,$3)", [id, day, price]);
  await insert(a, "2026-10-02", 100); await insert(a, "2026-10-05", 80); await insert(a, "2026-10-08", null);
  await insert(b, "2026-10-04", 90);
  await schema.pool.query("INSERT INTO commerce_price_history_runs(day,started_at,finished_at,priced,written,closed) VALUES('2026-10-02',now(),now(),1,1,0)");
  const { series, coveredSince } = await loadPriceHistory(schema.pool, [a, b], { days: 8, at: at("2026-10-08T09:00:00Z") });
  assert.equal(coveredSince, "2026-10-02");
  assert.deepEqual(series.map(point => [point.day, point.minPriceKurus]), [
    ["2026-10-01", null], ["2026-10-02", 100], ["2026-10-03", 100], ["2026-10-04", 90],
    ["2026-10-05", 80], ["2026-10-06", 80], ["2026-10-07", 80], ["2026-10-08", 90]]);
  assert.deepEqual((await loadPriceHistory(schema.pool, [a], { days: 2, at: at("2026-10-08T09:00:00Z") })).series.map(point => point.minPriceKurus), [80, null]);
});

test("an admin price or campaign save records today's price at once", async () => {
  const { rows: [item] } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK','ADM 10010','{"uk":"TEST","ac":"ADMIN FREN BALATASI","ac2":"","dc":"TL"}','{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now()) RETURNING id::text`, [basbug]);
  await schema.pool.query("SELECT refresh_product_matches()");
  const productId = (await schema.pool.query<{ product_id: string }>("SELECT product_id::text FROM product_sources WHERE supplier_item_id=$1", [item.id])).rows[0].product_id;
  const today = istanbulDay(new Date());
  assert.equal((await store.persistProductOverride(schema.pool, productId, { price_kurus: 20000 }, admin)).ok, true);
  assert.deepEqual(await rows(item.id), [[today, 20000]]);
  assert.equal((await store.persistProductOverride(schema.pool, productId, { sale_price_kurus: 15000 }, admin)).ok, true);
  assert.deepEqual(await rows(item.id), [[today, 15000]]);
  // A save of a text field records nothing new.
  assert.equal((await store.persistProductOverride(schema.pool, productId, { name: "Yeni ad" }, admin)).ok, true);
  assert.deepEqual(await rows(item.id), [[today, 15000]]);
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
  assert.match(stdout, /"status":"ok"/);
});
