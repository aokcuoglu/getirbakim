import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { Pool, type PoolClient } from "pg";
import { articleRow, claimVehicle, planCrawl, storeVehicleCategories, upsertArticles, upsertCategories, type ArticleRow } from "../src/modules/enrichment/parts2world-catalog";
import { gtinValid, matchCatalog } from "../src/modules/enrichment/parts2world-catalog-match";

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

test("matchCatalog: archive row wins, OE rows carry the archive link, EAN is not fed, complete jobs are left alone", async () => {
  const ns = "p2w_catalog_match_" + randomBytes(6).toString("hex");
  await pool.query(`CREATE SCHEMA ${ns}`);
  const isolated = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, options: `-c search_path=${ns},public` });
  try {
    for (const file of ["schema", "vehicle-schema", "commerce", "product-enrichment", "enrichment-worker", "product-matching"]) await isolated.query(await readFile(`db/${file}.sql`, "utf8"));
    const gtin = (() => {
      for (let n = 100000000000; ; n++) { const c = String(n).padStart(13, "0") + "0"; for (let d = 0; d < 10; d++) { const g = c.slice(0, 13) + d; if (gtinValid(g)) return g; } }
    })();
    const ids = { part: 9100000000001, oe: 9100000000002, ean: 9100000000003, done: 9100000000004 };
    await inTransaction(async client => {
      const rows = [
        article(ids.part, { name: "ZZPART100", eanNumbers: [], oenNumbers: [{ brand: "X", code: "ZQ-98765-X" }] }),
        article(ids.ean, { name: "ZZEAN300", eanNumbers: [gtin], oenNumbers: [] }),
        article(ids.done, { name: "ZZDONE400", eanNumbers: [], oenNumbers: [] }),
      ];
      await upsertArticles(client, rows);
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
