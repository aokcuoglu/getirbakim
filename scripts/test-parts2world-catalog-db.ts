import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import { articleRow, claimVehicle, consumablesFirst, finishPass, passEnd, planCrawl, releaseConsumableRetry, storeVehicleCategories, upsertArticles, upsertCategories, type ArticleRow } from "../src/modules/enrichment/parts2world-catalog";
import { LaneOutage, retryConsumables, walkGroups, type CrawlContext } from "../src/modules/enrichment/parts2world-crawl";
import { LaneGuard } from "../src/modules/enrichment/parts2world-catalog";
import { gtinValid, matchCatalog } from "../src/modules/enrichment/parts2world-catalog-match";
import { dbCheckpoint } from "../src/modules/enrichment/parts2world-checkpoint";

// Do not run this while a local crawl is active: the claim test selects from the shared vehicle_crawl queue. Its rows are
// synthetic (ids from 2,000,000,001 with negative ranks), so a live claim could pick them up in the window between the
// insert and the delete. Everything else runs in rolled-back transactions.
// Also do not run it locally while `match-catalog` runs: the matchCatalog test holds a TRUNCATE lock on
// parts2world.article_matches until its rollback. Its jobs and collect-queue tables live in an isolated schema built from
// the db/*.sql files (CI's database starts empty, like every other DB test).
// Needs DATABASE_URL. The schema file is additive and idempotent, so it is applied to the database itself; every
// article/category write happens in a rolled-back transaction with synthetic ids, the claim test uses committed
// synthetic vehicle_crawl rows (ids from 2,000,000,001 with negative ranks so they come first) and deletes them.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const SYNTHETIC = [2000000001, 2000000002, 2000000003, 2000000004];
before(async () => { await pool.query(await readFile("db/parts2world-catalog.sql", "utf8")); });
after(async () => {
  await pool.query("DELETE FROM parts2world.vehicle_crawl WHERE vehicle_type_id=ANY($1::int[])", [SYNTHETIC]);
  await pool.end();
});

const article = (id: number, extra: Partial<Parameters<typeof articleRow>[0]> = {}) => articleRow({
  id, articleLinkId: id + 1, name: "TEST-" + id, brand: "TESTBRAND", eanNumbers: ["4045385095063"],
  oenNumbers: [{ brand: "X", code: "ABC-12345" }], ...extra }, 1, 10) as ArticleRow;
async function inTransaction(work: (client: PoolClient) => Promise<void>, source: Pool = pool) {
  const client = await source.connect();
  try { await client.query("BEGIN"); await work(client); } finally { await client.query("ROLLBACK"); client.release(); }
}

test("the schema file runs twice without error", async () => {
  await pool.query(await readFile("db/parts2world-catalog.sql", "utf8"));
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='parts2world'");
  assert.equal(rows[0].n, 7);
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

test("upsertArticles links an article to every group it is listed under, once each (#1517)", async () => {
  await inTransaction(async client => {
    const id = 9000000000003;
    await upsertArticles(client, [article(id)]);
    await upsertArticles(client, [{ ...article(id), first_group_id: 11 }, { ...article(id), first_group_id: 11 }]);
    await upsertArticles(client, [article(id)]);
    const { rows } = await client.query("SELECT category_id FROM parts2world.article_categories WHERE article_id=$1 ORDER BY 1", [id]);
    assert.deepEqual(rows.map(r => r.category_id), [10, 11]);
    const first = await client.query("SELECT first_group_id FROM parts2world.articles WHERE article_id=$1", [id]);
    assert.equal(first.rows[0].first_group_id, 10);
  });
});

test("storeVehicleCategories keeps every leaf of a vehicle and adds nothing twice (#1517)", async () => {
  await inTransaction(async client => {
    const id = SYNTHETIC[3];
    await storeVehicleCategories(client, id, [30, 10, 20, 10]);
    await storeVehicleCategories(client, id, [20]);
    await storeVehicleCategories(client, id, []);
    const { rows } = await client.query("SELECT category_id FROM parts2world.vehicle_categories WHERE vehicle_type_id=$1 ORDER BY 1", [id]);
    assert.deepEqual(rows.map(r => r.category_id), [10, 20, 30]);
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
  await pool.query(`INSERT INTO parts2world.vehicle_crawl(vehicle_type_id,phase,rank) SELECT id,'A',-2000000000+n FROM unnest($1::int[]) WITH ORDINALITY AS t(id,n)`, [SYNTHETIC.slice(0, 3)]);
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

test("claimVehicle: a vehicle parked without a group list is skipped until --retry-failed, queued ones stay first", async () => {
  await pool.query("DELETE FROM parts2world.vehicle_crawl WHERE vehicle_type_id=ANY($1::int[])", [SYNTHETIC]);
  await pool.query(`INSERT INTO parts2world.vehicle_crawl(vehicle_type_id,phase,rank,status,group_attempts,last_error,leaf_group_ids) VALUES
    ($1,'A',-2000000000,'partial',3,'timeout',NULL),($2,'A',-1999999999,'queued',0,NULL,NULL)`, [SYNTHETIC[3], SYNTHETIC[0]]);
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const normal = await claimVehicle(db, "test-park", "A");
    assert.equal(normal?.vehicle_type_id, SYNTHETIC[0], "the queued vehicle comes first although the parked one ranks lower");
    await db.query("ROLLBACK");
    await db.query("BEGIN");
    const retry = await claimVehicle(db, "test-park", "A", { retry: true });
    assert.equal(retry?.vehicle_type_id, SYNTHETIC[3]);
    assert.equal(retry?.leaf_group_ids, null);
    assert.equal(retry?.group_attempts, 0);
    await db.query("ROLLBACK");
  } finally { await db.query("ROLLBACK").catch(() => undefined); db.release(); }
});

// Consumables-first crawl (#1539). The rows are inserted inside the rolled-back transaction, so nothing is committed;
// their ranks come before every planned vehicle of phase A.
const crawlRow = (client: PoolClient, id: number, rank: number, columns: Record<string, unknown> = {}) => {
  const names = Object.keys(columns);
  return client.query(`INSERT INTO parts2world.vehicle_crawl(vehicle_type_id,phase,rank${names.map(n => "," + n).join("")})
    VALUES($1,'A',$2${names.map((_, i) => `,$${i + 3}`).join("")})`, [id, rank, ...Object.values(columns)]);
};
const crawlState = async (client: PoolClient, id: number) => (await client.query(
  "SELECT status,lane,cursor,failed_group_ids,consumables_done_at IS NOT NULL AS consumables_done,finished_at IS NOT NULL AS finished FROM parts2world.vehicle_crawl WHERE vehicle_type_id=$1", [id])).rows[0];
const clearSynthetic = () => pool.query("DELETE FROM parts2world.vehicle_crawl WHERE vehicle_type_id=ANY($1::int[])", [SYNTHETIC]);

test("two passes: the consumable prefix, back to the queue, then the full pass from the cursor (#1539)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const id = SYNTHETIC[0];
    await crawlRow(client, id, -2000000000);
    const claimed = await claimVehicle(client, "test-two-pass", "A");
    assert.equal(claimed?.vehicle_type_id, id);
    assert.equal(claimed?.leaf_group_ids, null);
    // The walk stores the leaf list consumables first (what walkVehicle does after spare-groups).
    const { leaves, consumableCount } = consumablesFirst([10, 100259, 20, 100133]);
    await client.query("UPDATE parts2world.vehicle_crawl SET leaf_group_ids=$2,consumable_count=$3 WHERE vehicle_type_id=$1", [id, leaves, consumableCount]);
    const first = (await claimVehicle(client, "test-two-pass", "A"))!;
    assert.deepEqual(first.leaf_group_ids, [100259, 100133, 10, 20]);
    const end = passEnd(first, leaves.length);
    assert.equal(end, 2, "the first pass stops after the consumable groups");
    await client.query("UPDATE parts2world.vehicle_crawl SET cursor=$2,failed_group_ids='{100133}' WHERE vehicle_type_id=$1", [id, end]);
    assert.equal(await finishPass(client, id, { consumablesOnly: end < leaves.length, failed: true }), "consumables");
    assert.deepEqual(await crawlState(client, id),
      { status: "queued", lane: null, cursor: 2, failed_group_ids: [100133], consumables_done: true, finished: false });
    // The full pass (claimed later) resumes at the cursor and walks the rest once.
    await client.query("UPDATE parts2world.vehicle_crawl SET status='running',lane='test-two-pass' WHERE vehicle_type_id=$1", [id]);
    const full = (await claimVehicle(client, "test-two-pass", "A"))!;
    assert.equal(full.cursor, 2);
    assert.equal(passEnd(full, leaves.length), 4);
    await client.query("UPDATE parts2world.vehicle_crawl SET cursor=4 WHERE vehicle_type_id=$1", [id]);
    assert.equal(await finishPass(client, id, { consumablesOnly: false, failed: true }), "partial");
    assert.deepEqual(await crawlState(client, id),
      { status: "partial", lane: "test-two-pass", cursor: 4, failed_group_ids: [100133], consumables_done: true, finished: true });
  });
});

test("claimVehicle: every consumable-pending vehicle comes before full-pass work (#1539)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const [done, pending] = SYNTHETIC;
    await crawlRow(client, done, -2000000000, { leaf_group_ids: [100259, 10], consumable_count: 1, cursor: 1, consumables_done_at: new Date() });
    await crawlRow(client, pending, -1999999000);
    const first = await claimVehicle(client, "test-order", "A");
    assert.equal(first?.vehicle_type_id, pending, "a pending vehicle wins over a consumables-done one of lower rank");
    // Next: any other consumable-pending vehicle of the local queue, else the consumables-done one.
    const next = (await claimVehicle(client, "test-order", "A", { skip: [pending] }))!;
    assert.ok(next.vehicle_type_id === done || next.consumables_done_at === null, `claimed ${next.vehicle_type_id} before the full pass`);
  });
});

test("a vehicle walked before the consumable order keeps its list and finishes in one pass (#1539)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const id = SYNTHETIC[0];
    await crawlRow(client, id, -2000000000, { leaf_group_ids: [10, 20, 100259], cursor: 1, status: "running", lane: "test-legacy" });
    const legacy = (await claimVehicle(client, "test-legacy", "A"))!;
    assert.equal(legacy.vehicle_type_id, id);
    assert.deepEqual(legacy.leaf_group_ids, [10, 20, 100259]);
    assert.equal(legacy.cursor, 1);
    assert.equal(passEnd(legacy, 3), 3, "no consumable prefix: the walk goes on to the end");
    assert.equal(await finishPass(client, id, { consumablesOnly: false, failed: false }), "done");
    assert.equal((await crawlState(client, id)).consumables_done, true);
  });
});

test("--retry-failed walks only the failed groups of a consumables-done vehicle, to the end (#1539)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const id = SYNTHETIC[0];
    await crawlRow(client, id, -2000000000, { status: "partial", leaf_group_ids: [100259, 10, 20], consumable_count: 1, cursor: 3,
      failed_group_ids: [10], consumables_done_at: new Date() });
    const retry = (await claimVehicle(client, "test-retry", "A", { retry: true }))!;
    assert.equal(retry.vehicle_type_id, id);
    assert.deepEqual(retry.leaf_group_ids, [10]);
    assert.equal(retry.cursor, 0);
    assert.equal(passEnd(retry, retry.leaf_group_ids!.length), 1);
  });
});

test("the schema file marks vehicles finished before #1539 as consumables-done", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const [done, empty, parked, partial] = SYNTHETIC;
    await crawlRow(client, done, -2000000000, { status: "done", leaf_group_ids: [10] });
    await crawlRow(client, empty, -1999999999, { status: "empty", leaf_group_ids: [] });
    await crawlRow(client, parked, -1999999998, { status: "partial" });
    await crawlRow(client, partial, -1999999997, { status: "partial", leaf_group_ids: [10, 20], failed_group_ids: [20] });
    await client.query(await readFile("db/parts2world-catalog.sql", "utf8"));
    const { rows } = await client.query("SELECT consumables_done_at IS NOT NULL AS done FROM parts2world.vehicle_crawl WHERE vehicle_type_id=ANY($1::int[]) ORDER BY rank", [SYNTHETIC]);
    assert.deepEqual(rows.map(r => r.done), [true, true, false, true], "a vehicle parked without a group list still needs its consumable pass");
  });
});

test("matchCatalog: archive row wins, OE rows carry the archive link, EAN is not fed, complete jobs are left alone", async () => {
  const ns = "p2w_catalog_match_" + randomBytes(6).toString("hex");
  await pool.query(`CREATE SCHEMA ${ns}`);
  const isolated = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, options: `-c search_path=${ns},public` });
  try {
    for (const file of ["schema", "vehicle-schema", "commerce", "product-enrichment", "enrichment-worker", "product-matching"]) await isolated.query(await readFile(`db/${file}.sql`, "utf8"));
    const gtin = (() => {
      for (let n = 100000000000; ; n++) { const c = String(n).padStart(13, "0") + "0"; for (let d = 0; d < 10; d++) { const g = c.slice(0, 13) + d; if (gtinValid(g)) return g; } }
    })();
    const ids = { part: 9100000000001, oe: 9100000000002, ean: 9100000000003, done: 9100000000004, filter: 9100000000005 };
    await inTransaction(async client => {
      const rows = [
        article(ids.part, { name: "ZZPART100", eanNumbers: [], oenNumbers: [{ brand: "X", code: "ZQ-98765-X" }] }),
        article(ids.ean, { name: "ZZEAN300", eanNumbers: [gtin], oenNumbers: [] }),
        article(ids.done, { name: "ZZDONE400", eanNumbers: [], oenNumbers: [] }),
      ];
      await upsertArticles(client, rows);
      // An oil filter: listed under consumable group 100259 (#1539).
      await upsertArticles(client, [{ ...article(ids.filter, { name: "ZZFILT500", eanNumbers: [], oenNumbers: [] }), first_group_id: 100259 }]);
      // The archive already knows the key of the first article, under other ids.
      await client.query("INSERT INTO parts2world_articles(brand_key,part_key,brand,part_number,article_id,link_id,vehicle_type_id) VALUES($1,$2,'TESTBRAND','ZZPART100',9200000000001,9300000000001,1)",
        [rows[0].brand_key, rows[0].part_key]);
      const item = async (code: string, status: string, productData: object, supplier = "basbug") => {
        const { rows: r } = await client.query(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,product_count,price_count,stock_count,first_seen_at,last_seen_at,changed_at)
          VALUES($1,'TEST-1507','TEST','TEST',$2,$3::jsonb,1,0,0,now(),now(),now()) RETURNING id`, [supplier, code, JSON.stringify(productData)]);
        await client.query("INSERT INTO product_enrichment_jobs(supplier_item_id,status,supplier_code,supplier_brand) VALUES($1,$2,$3,'TESTBRAND')", [r[0].id, status, code]);
        return r[0].id as string;
      };
      const byPart = await item("ZZPART100", "pending", { uk: "TESTBRAND" });
      const byOe = await item("NOPE-OE-1", "not_found", { uk: "TESTBRAND", oe: "ZQ98765X" });
      const byEan = await item("NOPE-EAN-1", "pending", { uk: "TESTBRAND", barkod1: gtin }, "dinamik");
      const done = await item("ZZDONE400", "complete", { uk: "TESTBRAND" });
      const byFilter = await item("ZZFILT500", "pending", { uk: "TESTBRAND" });

      await matchCatalog(isolated, { client });
      const matches = await client.query("SELECT supplier_item_id,article_id::text,basis,queued FROM parts2world.article_matches WHERE supplier_item_id=ANY($1::uuid[]) ORDER BY basis", [[byPart, byOe, byEan, done]]);
      const by = Object.fromEntries(matches.rows.map(r => [r.supplier_item_id, r]));
      assert.equal(by[byPart].basis, "part_number");
      assert.equal(by[byOe].basis, "oe");
      assert.equal(by[byOe].article_id, String(ids.part));
      assert.equal(by[byEan].basis, "ean");
      assert.equal(by[byEan].queued, false);
      assert.equal(by[done], undefined, "a complete job is never matched");

      const archive = await client.query("SELECT article_id::text,link_id::text FROM parts2world_articles WHERE brand_key=$1 AND part_key=$2", [rows[0].brand_key, rows[0].part_key]);
      assert.deepEqual(archive.rows, [{ article_id: "9200000000001", link_id: "9300000000001" }], "the archive row of a key is kept");
      const oem = await client.query("SELECT link_id::text FROM parts2world_article_oems WHERE oem_key='ZQ98765X'");
      assert.deepEqual(oem.rows, [{ link_id: "9300000000001" }]);
      const fedEan = await client.query("SELECT 1 FROM parts2world_articles WHERE brand_key=$1 AND part_key=$2", [rows[1].brand_key, rows[1].part_key]);
      assert.equal(fedEan.rowCount, 0, "an EAN match is not fed to the collect queue");
      const queue = await client.query("SELECT supplier_item_id FROM parts2world_job_articles WHERE supplier_item_id=ANY($1::uuid[])", [[byPart, byOe, byEan, done]]);
      assert.deepEqual(queue.rows.map(r => r.supplier_item_id).sort(), [byPart, byOe].sort());
      const consumable = await client.query("SELECT supplier_item_id,consumable FROM parts2world_job_articles WHERE supplier_item_id=ANY($1::uuid[])", [[byPart, byFilter]]);
      assert.deepEqual(Object.fromEntries(consumable.rows.map(r => [r.supplier_item_id, r.consumable])), { [byPart]: false, [byFilter]: true },
        "a match listed under a consumable group goes first in the collect queue");
    }, isolated);
  } finally {
    await isolated.end();
    await pool.query(`DROP SCHEMA ${ns} CASCADE`);
  }
});

test("planCrawl refuses a database without the vehicle catalog (crawl-only VPS database)", async () => {
  await inTransaction(async client => {
    await client.query("SET LOCAL search_path=parts2world");
    await assert.rejects(planCrawl(client), /no vehicle catalog/);
  });
});

// Consumable retry sweep (#1541). Every claim passes the non-synthetic queued ids as skip, so a populated local queue
// cannot interfere.
const othersQueued = async (client: PoolClient) => (await client.query<{ id: number }>(
  "SELECT vehicle_type_id AS id FROM parts2world.vehicle_crawl WHERE vehicle_type_id<>ALL($1::int[])", [SYNTHETIC])).rows.map(r => r.id);
const sweepRow = (client: PoolClient, id: number, rank: number, columns: Record<string, unknown> = {}) =>
  crawlRow(client, id, rank, { leaf_group_ids: [100259, 100133, 10], consumable_count: 2, cursor: 3, failed_group_ids: [100133], consumables_done_at: new Date(), ...columns });

test("claimVehicle: consumable-pending, then the retry sweep, then the full pass (#1541)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const [full, sweep, pending] = SYNTHETIC;
    const skip = await othersQueued(client);
    await crawlRow(client, full, -2000000000, { leaf_group_ids: [100259, 10], consumable_count: 1, cursor: 1, consumables_done_at: new Date() });
    await sweepRow(client, sweep, -1999999000);
    await crawlRow(client, pending, -1999998000);
    const first = (await claimVehicle(client, "test-sweep", "A", { skip }))!;
    assert.deepEqual([first.vehicle_type_id, first.pass], [pending, "walk"]);
    await client.query("UPDATE parts2world.vehicle_crawl SET status='queued',lane=NULL,consumables_done_at=now() WHERE vehicle_type_id=$1", [pending]);
    const second = (await claimVehicle(client, "test-sweep", "A", { skip: [...skip, pending] }))!;
    assert.deepEqual([second.vehicle_type_id, second.pass], [sweep, "consumable-retry"]);
    assert.equal(second.consumable_retries, 1);
    assert.ok(second.consumables_retried_at);
    const third = (await claimVehicle(client, "test-sweep", "A", { skip: [...skip, pending, sweep] }))!;
    assert.deepEqual([third.vehicle_type_id, third.pass], [full, "walk"]);
  });
});

test("claimVehicle: a sweep leaves status, lane, cursor and group list alone (#1541)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const id = SYNTHETIC[0];
    const skip = await othersQueued(client);
    await sweepRow(client, id, -2000000000);
    const claimed = (await claimVehicle(client, "test-sweep", "A", { skip }))!;
    assert.equal(claimed.pass, "consumable-retry");
    assert.deepEqual(claimed.failed_group_ids, [100133]);
    const row = (await client.query("SELECT status,lane,cursor,leaf_group_ids,consumable_retries,consumables_retried_at IS NOT NULL AS stamped FROM parts2world.vehicle_crawl WHERE vehicle_type_id=$1", [id])).rows[0];
    assert.deepEqual(row, { status: "queued", lane: null, cursor: 3, leaf_group_ids: [100259, 100133, 10], consumable_retries: 1, stamped: true });
  });
});

test("claimVehicle: which rows a sweep may take (#1541)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const [other, capped, leased] = SYNTHETIC;
    const skip = await othersQueued(client);
    await sweepRow(client, other, -2000000000, { failed_group_ids: [10] });
    await sweepRow(client, capped, -1999999000, { consumable_retries: 2 });
    await sweepRow(client, leased, -1999998000, { consumable_retries: 1, consumables_retried_at: new Date() });
    // Only a non-consumable group failed: full pass. Cap reached: full pass. Swept just now: neither.
    const first = (await claimVehicle(client, "test-sweep", "A", { skip }))!;
    assert.deepEqual([first.vehicle_type_id, first.pass], [other, "walk"]);
    const second = (await claimVehicle(client, "test-sweep", "A", { skip: [...skip, other] }))!;
    assert.deepEqual([second.vehicle_type_id, second.pass], [capped, "walk"]);
    assert.equal(await claimVehicle(client, "test-sweep", "A", { skip: [...skip, other, capped] }), null, "a leased row is claimable by neither pass");
    await client.query("UPDATE parts2world.vehicle_crawl SET consumables_retried_at=now()-interval '7 hours' WHERE vehicle_type_id=$1", [leased]);
    const again = (await claimVehicle(client, "test-sweep", "A", { skip: [...skip, other, capped] }))!;
    assert.deepEqual([again.vehicle_type_id, again.pass, again.consumable_retries], [leased, "consumable-retry", 2], "after the backoff it is swept again");
  });
});

test("claimVehicle: consumableRetry false never gives a sweep-eligible row to the full pass (#1541)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const skip = await othersQueued(client);
    await sweepRow(client, SYNTHETIC[0], -2000000000);
    assert.equal(await claimVehicle(client, "test-sweep", "A", { skip, consumableRetry: false }), null);
    assert.equal((await crawlState(client, SYNTHETIC[0])).status, "queued");
  });
});

test("claimVehicle: two lanes never sweep the same vehicle, before or after the commit (#1541)", async () => {
  await clearSynthetic();
  const a = await pool.connect(), b = await pool.connect();
  try {
    const skip = await othersQueued(b);
    await sweepRow(b, SYNTHETIC[0], -2000000000);
    await a.query("BEGIN");
    const first = await claimVehicle(a, "test-a", "A", { skip });
    assert.deepEqual([first?.vehicle_type_id, first?.pass], [SYNTHETIC[0], "consumable-retry"]);
    assert.equal(await claimVehicle(b, "test-b", "A", { skip }), null, "locked by lane a's open transaction");
    await a.query("COMMIT");
    assert.equal(await claimVehicle(b, "test-b", "A", { skip }), null, "the stamp leases it for the backoff window");
  } finally { await a.query("ROLLBACK").catch(() => undefined); a.release(); b.release(); await clearSynthetic(); }
});

test("releaseConsumableRetry gives the attempt back; array_remove drops only the retried group (#1541)", async () => {
  await clearSynthetic();
  await inTransaction(async client => {
    const id = SYNTHETIC[0];
    const skip = await othersQueued(client);
    await sweepRow(client, id, -2000000000, { failed_group_ids: [100133, 100259, 10] });
    await claimVehicle(client, "test-sweep", "A", { skip });
    await releaseConsumableRetry(client, id);
    const row = (await client.query("SELECT consumable_retries,consumables_retried_at FROM parts2world.vehicle_crawl WHERE vehicle_type_id=$1", [id])).rows[0];
    assert.deepEqual(row, { consumable_retries: 0, consumables_retried_at: null });
    await releaseConsumableRetry(client, id);
    assert.equal((await client.query("SELECT consumable_retries FROM parts2world.vehicle_crawl WHERE vehicle_type_id=$1", [id])).rows[0].consumable_retries, 0, "never below zero");
    await client.query("UPDATE parts2world.vehicle_crawl SET failed_group_ids=array_remove(failed_group_ids,$2) WHERE vehicle_type_id=$1", [id, 100133]);
    assert.deepEqual((await crawlState(client, id)).failed_group_ids, [100259, 10]);
  });
});

// The crawl loop's per-group steps with a stub client (#1541). Rows are committed (the steps open their own
// transactions) and removed again; the console output of the steps is silenced.
const stubContext = (answers: Array<"ok" | "fail">, overrides: Partial<CrawlContext> = {}) => {
  const queue = [...answers];
  const client = { requests: 0, catalog: async () => { client.requests++; if (queue.shift() === "fail") throw new Error("boom"); return { data: [] }; } };
  const ctx: CrawlContext = { pool, client, guard: new LaneGuard(10), sweepGuard: new LaneGuard(10), sweep: { on: true },
    pause: async () => undefined, stopping: () => false, budgetLeft: () => true, ...overrides };
  return ctx;
};
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log; console.log = () => undefined; try { return await work(); } finally { console.log = log; } };
const crawlRowOf = async (id: number) => (await pool.query(
  "SELECT status,lane,cursor,failed_group_ids,requests,consumable_retries,consumables_retried_at,last_error FROM parts2world.vehicle_crawl WHERE vehicle_type_id=$1", [id])).rows[0];
const claimSweep = async (id: number) => {
  const claimed = await claimVehicle(pool, "test-sweep", "A", { skip: await pool.query<{ id: number }>("SELECT vehicle_type_id AS id FROM parts2world.vehicle_crawl WHERE vehicle_type_id<>ALL($1::int[])", [SYNTHETIC]).then(r => r.rows.map(x => x.id)) });
  assert.equal(claimed?.vehicle_type_id, id);
  assert.equal(claimed?.pass, "consumable-retry");
  return claimed!;
};

test("walkGroups: a failed request lands in failed_group_ids, the cursor advances, the guard counts (#1541)", async () => {
  await clearSynthetic();
  try {
    const id = SYNTHETIC[0];
    await pool.query(`INSERT INTO parts2world.vehicle_crawl(vehicle_type_id,phase,rank,status,lane,leaf_group_ids,consumable_count,cursor) VALUES($1,'A',-2000000000,'running','test-walk',$2,1,0)`, [id, [100259, 10, 20]]);
    const ctx = stubContext(["fail", "ok", "ok"]);
    const failed: number[] = [];
    const walked = await quietly(() => walkGroups(ctx, { id, leaves: [100259, 10, 20], cursor: 0, end: 3, failed, delta: () => 1 }));
    assert.equal(walked.state, "walked");
    assert.deepEqual(failed, [100259]);
    const row = await crawlRowOf(id);
    assert.deepEqual([row.cursor, row.failed_group_ids, row.requests, row.last_error], [3, [100259], 3, "Error: boom"]);
    assert.equal(ctx.guard.failure().stop, false, "a success after the failure reset the streak");
    const tripping = stubContext(["fail", "fail"], { guard: new LaneGuard(2) });
    await assert.rejects(quietly(() => walkGroups(tripping, { id, leaves: [1, 2, 3], cursor: 0, end: 3, failed: [], delta: () => 1 })), LaneOutage);
  } finally { await clearSynthetic(); }
});

test("retryConsumables: success removes only that group, failure keeps the attempt (#1541)", async () => {
  await clearSynthetic();
  try {
    const id = SYNTHETIC[0];
    await pool.query(`INSERT INTO parts2world.vehicle_crawl(vehicle_type_id,phase,rank,leaf_group_ids,consumable_count,cursor,failed_group_ids,consumables_done_at)
      VALUES($1,'A',-2000000000,$2,3,4,$3,now())`, [id, [100259, 100133, 102205, 10], [100259, 100133, 10]]);
    const ctx = stubContext(["ok", "fail"]);
    const result = await quietly(async () => retryConsumables(ctx, await claimSweep(id)));
    assert.equal(result.state, "retried");
    const row = await crawlRowOf(id);
    assert.deepEqual([row.status, row.lane, row.cursor, row.failed_group_ids, row.consumable_retries, row.requests], ["queued", null, 4, [100133, 10], 1, 2]);
    assert.ok(row.consumables_retried_at, "the lease stays while a consumable group is still failed");
    assert.equal(row.last_error, "Error: boom");
  } finally { await clearSynthetic(); }
});

test("retryConsumables: the lease is cleared once no consumable group is left failed (#1541)", async () => {
  await clearSynthetic();
  try {
    const id = SYNTHETIC[0];
    await pool.query(`INSERT INTO parts2world.vehicle_crawl(vehicle_type_id,phase,rank,leaf_group_ids,consumable_count,cursor,failed_group_ids,consumables_done_at)
      VALUES($1,'A',-2000000000,$2,1,2,$3,now())`, [id, [100259, 10], [100259, 10]]);
    await quietly(async () => retryConsumables(stubContext(["ok"]), await claimSweep(id)));
    const row = await crawlRowOf(id);
    assert.deepEqual([row.failed_group_ids, row.consumable_retries, row.consumables_retried_at], [[10], 1, null]);
  } finally { await clearSynthetic(); }
});

test("retryConsumables: no outcome refunds the attempt; ten failures switch the sweep off without an outage (#1541)", async () => {
  await clearSynthetic();
  try {
    const stopped = SYNTHETIC[0];
    await pool.query(`INSERT INTO parts2world.vehicle_crawl(vehicle_type_id,phase,rank,leaf_group_ids,consumable_count,cursor,failed_group_ids,consumables_done_at)
      VALUES($1,'A',-2000000000,$2,1,1,$2,now())`, [stopped, [100259]]);
    const refused = await quietly(async () => retryConsumables(stubContext([], { stopping: () => true }), await claimSweep(stopped)));
    assert.equal(refused.state, "stopped");
    const row = await crawlRowOf(stopped);
    assert.deepEqual([row.consumable_retries, row.consumables_retried_at, row.failed_group_ids], [0, null, [100259]]);
    const ctx = stubContext(["fail"], { sweepGuard: new LaneGuard(1) });
    const result = await quietly(async () => retryConsumables(ctx, await claimSweep(stopped)));
    assert.equal(result.state, "retried", "no LaneOutage and no stop of the run");
    assert.equal(ctx.sweep.on, false);
    assert.equal(ctx.guard.failure().stop, false, "the main guard is untouched by sweep failures");
    assert.equal((await crawlRowOf(stopped)).consumable_retries, 1, "an attempt that asked is kept");
  } finally { await clearSynthetic(); }
});

test("parts2world_collect_state: the schema applies twice and the db checkpoint keeps the latest outcome per item and lane (#1567)", async () => {
  const ns = "p2w_collect_state_" + randomBytes(6).toString("hex");
  await pool.query(`CREATE SCHEMA ${ns}`);
  const isolated = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, options: `-c search_path=${ns},public` });
  try {
    for (const file of ["schema", "vehicle-schema", "commerce", "product-enrichment", "enrichment-worker", "enrichment-worker"]) await isolated.query(await readFile(`db/${file}.sql`, "utf8"));
    const first = "00000000-0000-4000-8000-000000000001", second = "00000000-0000-4000-8000-000000000002";
    const direct = dbCheckpoint(isolated, "direct"), proxy = dbCheckpoint(isolated, "proxy");
    await direct.record({ supplierItemId: first, outcome: "error", error: "Error: HTTP 529 for /x" });
    await direct.record({ supplierItemId: first, outcome: "not_found", error: "second HTTP 529" });
    await direct.record({ supplierItemId: second, outcome: "collected", url: "https://www.parts2world.com/tecdoc/#/product?mod=3&link=2&id=1", package: { big: true } });
    let latest = await direct.latest();
    assert.equal(latest.size, 1, "a collected package is not stored: its write follows, a failed write leaves the item open");
    assert.equal(latest.get(first)?.outcome, "not_found");
    await direct.record({ supplierItemId: second, outcome: "imported" });
    latest = await direct.latest();
    assert.equal(latest.get(second)?.outcome, "imported");
    assert.equal(latest.get(second)?.url, "https://www.parts2world.com/tecdoc/#/product?mod=3&link=2&id=1", "the collected url is kept for the canary");
    assert.deepEqual(await direct.unwritten(), []);
    assert.equal((await proxy.latest()).size, 0, "lanes keep their own entries");
    await dbCheckpoint(isolated, "direct", true).record({ supplierItemId: "00000000-0000-4000-8000-000000000003", outcome: "error", error: "x" });
    assert.equal((await direct.latest()).size, 2, "a read-only (dry run) checkpoint writes nothing");
  } finally {
    await isolated.end();
    await pool.query(`DROP SCHEMA ${ns} CASCADE`);
  }
});
