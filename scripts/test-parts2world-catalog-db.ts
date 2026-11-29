import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import { articleRow, claimVehicle, upsertArticles, upsertCategories, type ArticleRow } from "../src/modules/enrichment/parts2world-catalog";

// Needs DATABASE_URL. The schema file is additive and idempotent, so it is applied to the database itself; every
// article/category write happens in a rolled-back transaction with synthetic ids, the claim test uses committed
// synthetic vehicle_crawl rows (ids from 2,000,000,001 with negative ranks so they come first) and deletes them.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const SYNTHETIC = [2000000001, 2000000002, 2000000003];
before(async () => { await pool.query(await readFile("db/parts2world-catalog.sql", "utf8")); });
after(async () => {
  await pool.query("DELETE FROM parts2world.vehicle_crawl WHERE vehicle_type_id=ANY($1::int[])", [SYNTHETIC]);
  await pool.end();
});

const article = (id: number, extra: Partial<Parameters<typeof articleRow>[0]> = {}) => articleRow({
  id, articleLinkId: id + 1, name: "TEST-" + id, brand: "TESTBRAND", eanNumbers: ["4045385095063"],
  oenNumbers: [{ brand: "X", code: "ABC-12345" }], ...extra }, 1, 10) as ArticleRow;
async function inTransaction(work: (client: PoolClient) => Promise<void>) {
  const client = await pool.connect();
  try { await client.query("BEGIN"); await work(client); } finally { await client.query("ROLLBACK"); client.release(); }
}

test("the schema file runs twice without error", async () => {
  await pool.query(await readFile("db/parts2world-catalog.sql", "utf8"));
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='parts2world'");
  assert.equal(rows[0].n, 5);
});

test("upsertArticles keeps the first-seen link, car and group and counts an insert once", async () => {
  await inTransaction(async client => {
    const id = 9000000000001;
    const first = await upsertArticles(client, [article(id), article(id)]);
    assert.deepEqual(first, { seen: 1, inserted: 1 });
    const again = await upsertArticles(client, [{ ...article(id), first_link_id: 777, first_car_id: 888, first_group_id: 999, brand: "OTHER" }]);
    assert.deepEqual(again, { seen: 1, inserted: 0 });
    const { rows } = await client.query("SELECT first_link_id::text,first_car_id,first_group_id,brand FROM parts2world.articles WHERE article_id=$1", [id]);
    assert.deepEqual(rows[0], { first_link_id: String(id + 1), first_car_id: 1, first_group_id: 10, brand: "TESTBRAND" });
  });
});

test("last_seen_at moves only past the seven-day guard", async () => {
  await inTransaction(async client => {
    const id = 9000000000002;
    await upsertArticles(client, [article(id)]);
    await client.query("UPDATE parts2world.articles SET last_seen_at=now()-interval '1 day' WHERE article_id=$1", [id]);
    await upsertArticles(client, [article(id)]);
    const recent = await client.query("SELECT last_seen_at<now()-interval '12 hours' AS old FROM parts2world.articles WHERE article_id=$1", [id]);
    assert.equal(recent.rows[0].old, true);
    await client.query("UPDATE parts2world.articles SET last_seen_at=now()-interval '8 days' WHERE article_id=$1", [id]);
    await upsertArticles(client, [article(id)]);
    const moved = await client.query("SELECT last_seen_at>now()-interval '1 minute' AS fresh FROM parts2world.articles WHERE article_id=$1", [id]);
    assert.equal(moved.rows[0].fresh, true);
  });
});

test("upsertCategories updates the tree and keeps the Turkish name", async () => {
  await inTransaction(async client => {
    const id = 2000000000;
    await client.query("INSERT INTO parts2world.categories(id,parent_id,name,name_tr,has_childs) VALUES($1,NULL,'Old','Eski',true)", [id]);
    await upsertCategories(client, [{ id, name: "New", hasChilds: false, parentId: 5 }]);
    const { rows } = await client.query("SELECT parent_id,name,name_tr,has_childs FROM parts2world.categories WHERE id=$1", [id]);
    assert.deepEqual(rows[0], { parent_id: 5, name: "New", name_tr: "Eski", has_childs: false });
  });
});

test("claimVehicle: queue order, own-lane resume and SKIP LOCKED between two lanes", async () => {
  await pool.query("DELETE FROM parts2world.vehicle_crawl WHERE vehicle_type_id=ANY($1::int[])", [SYNTHETIC]);
  await pool.query(`INSERT INTO parts2world.vehicle_crawl(vehicle_type_id,phase,rank) SELECT id,'A',-2000000000+n FROM unnest($1::int[]) WITH ORDINALITY AS t(id,n)`, [SYNTHETIC]);
  const a = await pool.connect(), b = await pool.connect();
  try {
    await a.query("BEGIN");
    const first = await claimVehicle(a, "test-a", "A");
    assert.equal(first?.vehicle_type_id, SYNTHETIC[0]);
    // The first row is locked by lane a's open transaction: lane b skips it.
    const second = await claimVehicle(b, "test-b", "A");
    assert.equal(second?.vehicle_type_id, SYNTHETIC[1]);
    // Lane b's claim is committed (autocommit): it resumes its own running row first.
    const resumed = await claimVehicle(b, "test-b", "A");
    assert.equal(resumed?.vehicle_type_id, SYNTHETIC[1]);
    const skipped = await claimVehicle(b, "test-b", "A", { skip: [SYNTHETIC[1]] });
    assert.equal(skipped?.vehicle_type_id, SYNTHETIC[2]);
    await a.query("ROLLBACK");
    const running = await pool.query("SELECT vehicle_type_id,status,lane FROM parts2world.vehicle_crawl WHERE vehicle_type_id=ANY($1::int[]) ORDER BY 1", [SYNTHETIC]);
    assert.deepEqual(running.rows.map(r => `${r.status}:${r.lane}`), ["queued:null", "running:test-b", "running:test-b"]);
  } finally { await a.query("ROLLBACK").catch(() => undefined); a.release(); b.release(); }
});
