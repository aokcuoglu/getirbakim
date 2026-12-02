import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  ARTICLE_CATEGORIES_COLUMNS, ARTICLES_COLUMNS, CATEGORIES_COLUMNS, CRAWL_RUNS_COLUMNS, VEHICLE_CATEGORIES_COLUMNS, VEHICLE_CRAWL_COLUMNS,
  assessExportFreshness, checkManifest, directoryStore, EXPORT_PREFIX, exportCrawl, exportFreshness, GAP_MARGIN_MS, importCrawl, newestManifest, s3Store, TRANSFER_TABLES, type TransferTable,
} from "../src/modules/enrichment/parts2world-crawl-transfer";

// Two throwaway schemas per test (p2w_src_<hex> exports, p2w_dst_<hex> imports) built from db/parts2world-catalog.sql with the
// schema name replaced; the shared `parts2world` schema is never touched. Needs DATABASE_URL.
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const schemas: string[] = [];
const dirs: string[] = [];
const ddl = (async () => readFile("db/parts2world-catalog.sql", "utf8"))();
const A_OLD = 9000000000001, A_NEW = 9000000000002;

async function makeSchema(kind: "src" | "dst") {
  const ns = `p2w_${kind}_${randomBytes(4).toString("hex")}`;
  schemas.push(ns);
  await pool.query(`CREATE SCHEMA ${ns}`);
  await pool.query((await ddl).replaceAll("parts2world", ns));
  return ns;
}
async function makeDir() {
  const dir = await mkdtemp(join(tmpdir(), "p2w-transfer-test-"));
  dirs.push(dir);
  return dir;
}
before(async () => { await ddl; });
after(async () => {
  for (const ns of schemas) await pool.query(`DROP SCHEMA IF EXISTS ${ns} CASCADE`);
  await pool.end();
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

async function seedSource(ns: string) {
  await pool.query(`INSERT INTO ${ns}.articles(article_id,first_link_id,first_car_id,first_group_id,brand,brand_id,part_number,brand_key,part_key,
      spare_info,spare_info_id,properties,eans,oe_numbers,oe_keys,image_urls,first_seen_at,last_seen_at) VALUES
    ($1,11,1,5,'BRAND-A',7,'PN-1','branda','pn1','Info "q" \n line \u2028 sep \u2029 end',3,'{"a":[1,2,{"b":null}],"s":"xé"}','{4045385095063}','[{"brand":"X","code":"A-1"}]','{a1}','{http://i/1.jpg}',
      now()-interval '10 days','2026-01-02T03:04:05.123456Z'),
    ($2,12,2,6,'BRAND-B',NULL,'PN-2','brandb','pn2',NULL,NULL,NULL,'{}',NULL,'{}','{}',now(),now())`, [A_OLD, A_NEW]);
  await pool.query(`INSERT INTO ${ns}.categories(id,parent_id,name,name_tr,has_childs) VALUES (1,NULL,'Brakes','Frenler',true),(2,1,'Pads',NULL,false)`);
  await pool.query(`INSERT INTO ${ns}.article_categories VALUES ($1,5),($2,6)`, [A_OLD, A_NEW]);
  await pool.query(`INSERT INTO ${ns}.vehicle_crawl(vehicle_type_id,phase,rank,fitments,status,lane,leaf_group_ids,cursor,failed_group_ids,updated_at,consumable_count,consumables_done_at) VALUES
    (100,'A',1,5,'done','vps','{5,6}',2,'{6}',now()-interval '10 days',1,now()-interval '10 days'),
    (101,'B',2,7,'queued',NULL,'{6}',0,'{}',now(),NULL,NULL)`);
  await pool.query(`UPDATE ${ns}.vehicle_crawl SET last_error='bad \u2028 line \u2029 here' WHERE vehicle_type_id=100`);
  await pool.query(`INSERT INTO ${ns}.vehicle_categories VALUES (100,5),(101,6)`);
  await pool.query(`INSERT INTO ${ns}.crawl_runs(id,lane,started_at,outcome,requests,detail) VALUES (5,'vps',now(),'complete',9,'one'),(9,'vps2',now(),NULL,1,NULL)`);
}
async function baseImport(ns: string, hoursAgo: number) {
  await pool.query(`INSERT INTO ${ns}.crawl_imports(export_id,kind,since,snapshot_at,counts) VALUES ('20200101T000000Z','full',NULL,now()-make_interval(hours=>$1),'{}')`, [hoursAgo]);
}
const dump = async (ns: string, table: TransferTable, cols: readonly string[], order: string) =>
  (await pool.query<{ line: string }>(`SELECT row_to_json(t)::text AS line FROM (SELECT ${cols.join(",")} FROM ${ns}.${table} ORDER BY ${order}) t`)).rows.map(row => row.line);
const COLUMNS = { articles: ARTICLES_COLUMNS, categories: CATEGORIES_COLUMNS, article_categories: ARTICLE_CATEGORIES_COLUMNS,
  vehicle_categories: VEHICLE_CATEGORIES_COLUMNS, vehicle_crawl: VEHICLE_CRAWL_COLUMNS, crawl_runs: CRAWL_RUNS_COLUMNS };
const ORDER = { articles: "article_id", categories: "id", article_categories: "article_id,category_id", vehicle_categories: "vehicle_type_id,category_id",
  vehicle_crawl: "vehicle_type_id", crawl_runs: "id" };
const count = async (ns: string, table: string) => (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${ns}.${table}`)).rows[0].n;
async function scenario() {
  const src = await makeSchema("src"), dst = await makeSchema("dst"), dir = await makeDir(), work = await makeDir();
  await seedSource(src);
  return { src, dst, dir, work, store: directoryStore(dir) };
}

test("column constants match sync.sh and the table definitions", async () => {
  const sync = await readFile("infra/p2w-crawl/sync.sh", "utf8");
  assert.equal(/vehicle_crawl_cols='([^']*)'/.exec(sync)?.[1], VEHICLE_CRAWL_COLUMNS.join(","));
  assert.equal(/crawl_runs_cols='([^']*)'/.exec(sync)?.[1], CRAWL_RUNS_COLUMNS.join(","));
  const ns = await makeSchema("src");
  for (const table of TRANSFER_TABLES) {
    const { rows } = await pool.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2", [ns, table]);
    assert.deepEqual(rows.map(row => row.column_name).sort(), [...COLUMNS[table]].sort(), table);
  }
});

test("a full export imports every table and records the import; the manifest is written last", async () => {
  const { src, dst, dir, work, store } = await scenario();
  const manifest = await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  assert.equal(manifest.kind, "full");
  assert.equal(manifest.since, null);
  const files = await readdir(join(dir, EXPORT_PREFIX, manifest.exportId));
  const times = await Promise.all(files.map(async name => [name, (await stat(join(dir, EXPORT_PREFIX, manifest.exportId, name))).mtimeMs] as const));
  const manifestTime = times.find(([name]) => name === "manifest.json")![1];
  assert.ok(times.every(([, time]) => time <= manifestTime));
  const result = await importCrawl(pool, store, { schema: dst, workDir: work });
  assert.ok("imported" in result);
  for (const table of TRANSFER_TABLES) assert.deepEqual(await dump(dst, table, COLUMNS[table], ORDER[table]), await dump(src, table, COLUMNS[table], ORDER[table]), table);
  const { rows } = await pool.query(`SELECT export_id,kind FROM ${dst}.crawl_imports`);
  assert.deepEqual(rows, [{ export_id: manifest.exportId, kind: "full" }]);
  const sample = await pool.query(`SELECT article_id::text,eans,properties,first_seen_at,last_seen_at::text AS last FROM ${dst}.articles WHERE article_id=$1`, [A_OLD]);
  assert.equal(sample.rows[0].article_id, String(A_OLD));
  assert.deepEqual(sample.rows[0].eans, ["4045385095063"]);
  assert.deepEqual(sample.rows[0].properties, { a: [1, 2, { b: null }], s: "xé" });
  assert.match(sample.rows[0].last, /\.123456/);
  assert.deepEqual(await importCrawl(pool, store, { schema: dst, workDir: work }), { skipped: "already-imported", exportId: manifest.exportId });
});

test("articles are never overwritten or deleted and article_matches stays untouched", async () => {
  const { src, dst, work, store } = await scenario();
  await pool.query(`INSERT INTO ${dst}.articles(article_id,first_link_id,first_car_id,first_group_id,brand,part_number,brand_key,part_key) VALUES ($1,1,1,1,'LOCAL','P','l','p'),(9000000000099,1,1,1,'ONLY-DST','P','l','p')`, [A_OLD]);
  await pool.query(`INSERT INTO ${dst}.article_matches(supplier_item_id,article_id,basis,queued) VALUES (gen_random_uuid(),$1,'oe',false)`, [A_OLD]);
  await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  await importCrawl(pool, store, { schema: dst, workDir: work });
  const { rows } = await pool.query(`SELECT article_id::text,brand FROM ${dst}.articles ORDER BY article_id`);
  assert.deepEqual(rows, [{ article_id: String(A_OLD), brand: "LOCAL" }, { article_id: String(A_NEW), brand: "BRAND-B" }, { article_id: "9000000000099", brand: "ONLY-DST" }]);
  assert.equal(await count(dst, "article_matches"), 1);
});

test("categories keep a set name_tr, fill a missing one and follow the source otherwise", async () => {
  const { src, dst, work, store } = await scenario();
  await pool.query(`INSERT INTO ${dst}.categories(id,parent_id,name,name_tr,has_childs) VALUES (1,99,'Old','Mine',false),(2,NULL,'Old2',NULL,true)`);
  await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  await importCrawl(pool, store, { schema: dst, workDir: work });
  const { rows } = await pool.query(`SELECT id,parent_id,name,name_tr,has_childs FROM ${dst}.categories ORDER BY id`);
  assert.deepEqual(rows, [{ id: 1, parent_id: null, name: "Brakes", name_tr: "Mine", has_childs: true },
    { id: 2, parent_id: 1, name: "Pads", name_tr: null, has_childs: false }]);
  await pool.query(`UPDATE ${src}.categories SET name_tr='Balata' WHERE id=2`);
  await pool.query(`UPDATE ${dst}.categories SET name_tr=NULL WHERE id=2`);
  const next = await makeDir();
  const nextStore = directoryStore(next);
  await new Promise(done => setTimeout(done, 1100));
  await exportCrawl(pool, nextStore, { full: true, schema: src, workDir: work });
  await importCrawl(pool, nextStore, { schema: dst, workDir: work });
  assert.equal((await pool.query(`SELECT name_tr FROM ${dst}.categories WHERE id=2`)).rows[0].name_tr, "Balata");
});

test("vehicle_crawl and crawl_runs are mirrored, a destination-only vehicle stays and the run sequence moves past the source", async () => {
  const { src, dst, work, store } = await scenario();
  await pool.query(`INSERT INTO ${dst}.vehicle_crawl(vehicle_type_id,phase,rank,status) VALUES (100,'B',99,'queued'),(999,'A',1,'queued')`);
  await pool.query(`INSERT INTO ${dst}.crawl_runs(id,lane,outcome) VALUES (5,'direct','failed')`);
  await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  await importCrawl(pool, store, { schema: dst, workDir: work });
  const ids = (await pool.query(`SELECT vehicle_type_id FROM ${dst}.vehicle_crawl ORDER BY 1`)).rows.map(row => row.vehicle_type_id);
  assert.deepEqual(ids, [100, 101, 999]);
  const mirrored = (ns: string) => pool.query(`SELECT ${VEHICLE_CRAWL_COLUMNS.join(",")} FROM ${ns}.vehicle_crawl WHERE vehicle_type_id=100`);
  assert.deepEqual((await mirrored(dst)).rows, (await mirrored(src)).rows);
  assert.equal((await pool.query(`SELECT lane FROM ${dst}.crawl_runs WHERE id=5`)).rows[0].lane, "vps");
  const next = await pool.query<{ id: string }>(`INSERT INTO ${dst}.crawl_runs(lane) VALUES ('vps') RETURNING id::text`);
  assert.ok(Number(next.rows[0].id) > 9);
});

test("an incremental export carries recent articles and the vehicle categories of touched vehicles; orphan article_categories are counted", async () => {
  const { src, dst, work, store } = await scenario();
  await baseImport(dst, 2);
  const manifest = await exportCrawl(pool, store, { full: false, sinceHours: 72, schema: src, workDir: work });
  assert.equal(manifest.kind, "incremental");
  assert.equal(manifest.tables.articles.rows, 1);
  assert.equal(manifest.tables.vehicle_categories.rows, 1);
  const result = await importCrawl(pool, store, { schema: dst, workDir: work });
  assert.ok("imported" in result);
  if (!("imported" in result)) return;
  assert.deepEqual((await pool.query(`SELECT article_id::text FROM ${dst}.articles`)).rows, [{ article_id: String(A_NEW) }]);
  assert.deepEqual((await pool.query(`SELECT vehicle_type_id FROM ${dst}.vehicle_categories`)).rows, [{ vehicle_type_id: 101 }]);
  assert.equal(result.counts.article_categories.orphans, 1);
  assert.equal(result.counts.article_categories.inserted, 1);
  assert.equal(await count(dst, "article_categories"), 1);
});

test("checkManifest decides import, skip and gap", () => {
  const hour = 3_600_000, last = { exportId: "20260101T000000Z", snapshotAt: new Date("2026-01-01T00:00:00Z") };
  const at = (ms: number) => new Date(last.snapshotAt.getTime() + ms).toISOString();
  const incremental = (snapshotMs: number, sinceMs: number) => ({ exportId: "20260102T000000Z", kind: "incremental" as const, snapshotAt: at(snapshotMs), since: at(sinceMs) });
  assert.equal(checkManifest(incremental(hour, -2 * hour), last).action, "import");
  assert.equal(checkManifest(incremental(hour, 0), last).action, "gap");
  assert.deepEqual(checkManifest({ ...incremental(hour, -2 * hour), exportId: last.exportId }, last), { action: "skip", reason: "already-imported" });
  assert.deepEqual(checkManifest(incremental(-hour, -2 * hour), last), { action: "skip", reason: "not-newer" });
  assert.equal(checkManifest({ ...incremental(hour, 0), kind: "full", since: null }, last).action, "import");
  assert.equal(checkManifest({ ...incremental(hour, 0), kind: "full", since: null }, null).action, "import");
  assert.equal(checkManifest(incremental(hour, -GAP_MARGIN_MS), last).action, "import");
  assert.equal(checkManifest(incremental(hour, -GAP_MARGIN_MS + 1000), last).action, "gap");
  assert.equal(checkManifest(incremental(hour, 5 * hour), last).action, "gap");
  assert.equal(checkManifest(incremental(hour, 0), null).action, "gap");
});

test("the CLI exits 2 on a gap and names `export --full`", async () => {
  const { src, dst, dir, work, store } = await scenario();
  await exportCrawl(pool, store, { full: false, schema: src, workDir: work });
  const run = () => spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/parts2world-crawl-transfer.ts", "import", "--dir", dir],
    { encoding: "utf8", env: { ...process.env, P2W_TRANSFER_SCHEMA: dst } });
  const gap = run();
  assert.equal(gap.status, 2, gap.stderr);
  assert.match(gap.stderr, /--full/);
  await new Promise(done => setTimeout(done, 1100));
  const full = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/parts2world-crawl-transfer.ts", "export", "--full", "--dir", dir],
    { encoding: "utf8", env: { ...process.env, P2W_TRANSFER_SCHEMA: src } });
  assert.equal(full.status, 0, full.stderr);
  const done = run();
  assert.equal(done.status, 0, done.stderr);
  assert.equal(await count(dst, "articles"), 2);
});

test("a corrupted file fails its checksum and nothing changes", async () => {
  const { src, dst, dir, work, store } = await scenario();
  const manifest = await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  await appendFile(join(dir, manifest.tables.articles.files[0].key), "x");
  await assert.rejects(importCrawl(pool, store, { schema: dst, workDir: work }), /checksum/);
  assert.equal(await count(dst, "articles"), 0);
  assert.equal(await count(dst, "crawl_imports"), 0);
});

test("a prefix without manifest.json is ignored", async () => {
  const { src, dst, dir, work, store } = await scenario();
  const manifest = await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  await mkdir(join(dir, EXPORT_PREFIX, "29990101T000000Z"), { recursive: true });
  await appendFile(join(dir, EXPORT_PREFIX, "29990101T000000Z", "articles-0001.ndjson.gz"), "partial");
  assert.equal((await newestManifest(store, work))?.exportId, manifest.exportId);
  const result = await importCrawl(pool, store, { schema: dst, workDir: work });
  assert.ok("imported" in result);
});

test("an import skips when another import holds the advisory lock", async () => {
  const { src, dst, work, store } = await scenario();
  const manifest = await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  const holder = await pool.connect();
  try {
    await holder.query("SELECT pg_advisory_lock(hashtextextended('parts2world-crawl-import',0))");
    assert.deepEqual(await importCrawl(pool, store, { schema: dst, workDir: work }), { skipped: "locked", exportId: manifest.exportId });
    assert.equal(await count(dst, "articles"), 0);
  } finally {
    await holder.query("SELECT pg_advisory_unlock(hashtextextended('parts2world-crawl-import',0))");
    holder.release();
  }
});

type LooseManifest = { tables: Record<string, { columns: string[]; files: { rows: number; key: string }[] }> };
async function tamper(dir: string, exportId: string, edit: (manifest: LooseManifest) => void) {
  const path = join(dir, EXPORT_PREFIX, exportId, "manifest.json");
  const manifest = JSON.parse(await readFile(path, "utf8")) as LooseManifest;
  edit(manifest);
  await writeFile(path, JSON.stringify(manifest));
}

test("raw U+2028/U+2029 in a row survive the transfer", async () => {
  const { src, dst, work, store } = await scenario();
  await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  await importCrawl(pool, store, { schema: dst, workDir: work });
  assert.equal((await pool.query(`SELECT spare_info FROM ${dst}.articles WHERE article_id=$1`, [A_OLD])).rows[0].spare_info, 'Info "q" \n line \u2028 sep \u2029 end');
  assert.equal((await pool.query(`SELECT last_error FROM ${dst}.vehicle_crawl WHERE vehicle_type_id=100`)).rows[0].last_error, "bad \u2028 line \u2029 here");
});

test("files rotate at fileRows and still import", async () => {
  const { src, dst, work, store } = await scenario();
  const manifest = await exportCrawl(pool, store, { full: true, schema: src, workDir: work, fileRows: 1 });
  assert.equal(manifest.tables.articles.files.length, 2);
  assert.ok(manifest.tables.articles.files[0].key.endsWith("articles-0001.ndjson.gz"));
  assert.ok(manifest.tables.articles.files[1].key.endsWith("articles-0002.ndjson.gz"));
  await importCrawl(pool, store, { schema: dst, workDir: work });
  assert.equal(await count(dst, "articles"), 2);
});

test("an unknown or missing column and a row count mismatch are rejected without changes", async () => {
  const { src, dst, dir, work, store } = await scenario();
  const manifest = await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  const original = JSON.parse(await readFile(join(dir, EXPORT_PREFIX, manifest.exportId, "manifest.json"), "utf8"));
  const restore = () => tamper(dir, manifest.exportId, current => Object.assign(current, structuredClone(original)));
  await tamper(dir, manifest.exportId, current => current.tables.articles.columns.push("bogus"));
  await assert.rejects(importCrawl(pool, store, { schema: dst, workDir: work }), /does not know \(bogus\)/);
  await restore();
  await tamper(dir, manifest.exportId, current => { current.tables.vehicle_crawl.columns = current.tables.vehicle_crawl.columns.filter((column: string) => column !== "last_error"); });
  await assert.rejects(importCrawl(pool, store, { schema: dst, workDir: work }), /lacks columns \(last_error\)/);
  await restore();
  await tamper(dir, manifest.exportId, current => { current.tables.articles.files[0].rows += 1; });
  await assert.rejects(importCrawl(pool, store, { schema: dst, workDir: work }), /manifest says/);
  assert.equal(await count(dst, "articles"), 0);
  assert.equal(await count(dst, "crawl_imports"), 0);
  await restore();
  await tamper(dir, manifest.exportId, current => { current.tables.articles.files[0].key = "elsewhere/x.gz"; });
  await assert.rejects(importCrawl(pool, store, { schema: dst, workDir: work }));
});

test("s3Store sends the checksum, maps NoSuchKey to false and follows list pages", async () => {
  const work = await makeDir();
  const sent: { name: string; input: Record<string, unknown> }[] = [];
  const pages = [{ CommonPrefixes: [{ Prefix: "a/1/" }], NextContinuationToken: "t1" }, { CommonPrefixes: [{ Prefix: "a/2/" }] }];
  const fake = { send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
    sent.push({ name: command.constructor.name, input: command.input });
    if (command.constructor.name === "GetObjectCommand") throw Object.assign(new Error("gone"), { name: "NoSuchKey" });
    if (command.constructor.name === "ListObjectsV2Command") return pages[command.input.ContinuationToken ? 1 : 0];
    return {};
  } } as unknown as Pick<S3Client, "send">;
  const store = s3Store(fake, "bucket");
  const file = join(work, "f.gz");
  await writeFile(file, "abc");
  const hex = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  await store.put("k/f.gz", file, hex);
  assert.equal(sent[0].input.ChecksumSHA256, Buffer.from(hex, "hex").toString("base64"));
  assert.equal(sent[0].input.ContentLength, 3);
  assert.equal(await store.get("k/missing", join(work, "m")), false);
  assert.deepEqual(await store.listPrefixes("a/"), ["a/1/", "a/2/"]);
  assert.equal(sent.filter(call => call.name === "ListObjectsV2Command").length, 2);
});

test("a full export plus later incrementals rebuild an empty schema (restore chain)", async () => {
  const { src, dst, work, store } = await scenario();
  const full = await exportCrawl(pool, store, { full: true, schema: src, workDir: work });
  const A_LATER = 9000000000003;
  await pool.query(`INSERT INTO ${src}.articles(article_id,first_link_id,first_car_id,first_group_id,brand,part_number,brand_key,part_key,eans,oe_keys,image_urls,first_seen_at,last_seen_at)
    VALUES ($1,13,3,7,'BRAND-C','PN-3','brandc','pn3','{}','{}','{}',now(),now())`, [A_LATER]);
  await pool.query(`INSERT INTO ${src}.article_categories VALUES ($1,7)`, [A_LATER]);
  await pool.query(`INSERT INTO ${src}.vehicle_crawl(vehicle_type_id,phase,rank,fitments,status,leaf_group_ids,cursor,failed_group_ids,updated_at) VALUES (102,'B',3,1,'queued','{7}',0,'{}',now())`);
  await pool.query(`INSERT INTO ${src}.vehicle_categories VALUES (102,7)`);
  await pool.query(`UPDATE ${src}.vehicle_crawl SET cursor=1, updated_at=now() WHERE vehicle_type_id=100`);
  await new Promise(resolve => setTimeout(resolve, 1100)); // export ids have one-second resolution
  const incremental = await exportCrawl(pool, store, { full: false, sinceHours: 72, schema: src, workDir: work });
  assert.equal(incremental.kind, "incremental");
  assert.notEqual(incremental.exportId, full.exportId);
  for (const exportId of [full.exportId, incremental.exportId]) {
    assert.ok("imported" in await importCrawl(pool, store, { schema: dst, workDir: work, exportId }));
  }
  for (const table of TRANSFER_TABLES) assert.deepEqual(await dump(dst, table, COLUMNS[table], ORDER[table]), await dump(src, table, COLUMNS[table], ORDER[table]), table);
  assert.equal(await count(dst, "crawl_imports"), 2);
});

const NOW = new Date("2026-12-02T12:00:00Z");
const HOUR = 3_600_000, DAY = 24 * HOUR, MINUTE = 60_000;
const seen = (ageMs: number, kind: "full" | "incremental" = "incremental") => {
  const at = new Date(NOW.getTime() - ageMs);
  return { exportId: at.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"), kind, snapshotAt: at.toISOString() };
};
const idAt = (ageMs: number) => seen(ageMs).exportId;

async function fakeExport(dir: string, id: string, kind: "full" | "incremental", ageMs: number, now = NOW) {
  const snapshotAt = new Date(now.getTime() - ageMs).toISOString();
  const tables = Object.fromEntries(TRANSFER_TABLES.map(table => [table, { columns: [...COLUMNS[table]], rows: 0, files: [] }]));
  const target = join(dir, EXPORT_PREFIX, id);
  await mkdir(target, { recursive: true });
  await writeFile(join(target, "manifest.json"), JSON.stringify({ formatVersion: 1, exportId: id, kind, since: kind === "full" ? null : snapshotAt, snapshotAt, tables }));
}

test("assessExportFreshness: the 24 hour and 8 day limits are strict", () => {
  const ok = assessExportFreshness(seen(24 * HOUR), seen(8 * DAY, "full"), NOW);
  assert.equal(ok.status, "ok");
  assert.equal(ok.newest?.ageHours, 24);
  assert.equal(ok.newestFull?.ageDays, 8);
  assert.deepEqual(assessExportFreshness(seen(24 * HOUR + MINUTE), seen(DAY, "full"), NOW).problems, ["export-stale"]);
  assert.deepEqual(assessExportFreshness(seen(HOUR), seen(8 * DAY + MINUTE, "full"), NOW).problems, ["full-export-stale"]);
  assert.deepEqual(assessExportFreshness(seen(25 * HOUR), seen(9 * DAY, "full"), NOW).problems, ["export-stale", "full-export-stale"]);
});

test("assessExportFreshness: missing exports, custom limits and invalid limits", () => {
  assert.deepEqual(assessExportFreshness(null, null, NOW).problems, ["no-export", "no-full-export"]);
  assert.deepEqual(assessExportFreshness(seen(HOUR), null, NOW).problems, ["no-full-export"]);
  assert.equal(assessExportFreshness(seen(48 * HOUR), seen(48 * HOUR, "full"), NOW, { maxAgeHours: 72, maxFullAgeDays: 3 }).status, "ok");
  for (const bad of [0, Number.NaN, -1, Infinity]) {
    assert.throws(() => assessExportFreshness(null, null, NOW, { maxAgeHours: bad, maxFullAgeDays: 8 }), /greater than 0/);
    assert.throws(() => assessExportFreshness(null, null, NOW, { maxAgeHours: 24, maxFullAgeDays: bad }), /greater than 0/);
  }
});

test("exportFreshness finds a full export behind many incrementals and ignores unfinished or foreign prefixes", async () => {
  const dir = await makeDir();
  const work = await makeDir();
  await fakeExport(dir, idAt(3 * DAY), "full", 3 * DAY);
  for (let i = 1; i <= 25; i++) await fakeExport(dir, idAt(i * HOUR), "incremental", i * HOUR);
  await mkdir(join(dir, EXPORT_PREFIX, "29990101T000000Z"), { recursive: true });
  await mkdir(join(dir, EXPORT_PREFIX, "tmp"), { recursive: true });
  const result = await exportFreshness(directoryStore(dir), work, { now: NOW });
  assert.equal(result.status, "ok");
  assert.equal(result.newest?.exportId, idAt(HOUR));
  assert.equal(result.newestFull?.exportId, idAt(3 * DAY));
  assert.equal((await exportFreshness(directoryStore(await makeDir()), work, { now: NOW })).problems[0], "no-export");
});

test("the status CLI exits 0 when fresh and 1 when stale, honouring the env limits", async () => {
  const run = (dir: string, env: Record<string, string> = {}, args: string[] = []) =>
    spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/parts2world-crawl-transfer.ts", "status", "--dir", dir, ...args],
      { encoding: "utf8", env: { ...process.env, DATABASE_URL: "postgres://x@127.0.0.1:1/x", P2W_EXPORT_MAX_AGE_HOURS: "", P2W_FULL_EXPORT_MAX_AGE_DAYS: "", ...env } });
  const fresh = await makeDir();
  const real = new Date();
  const idFor = (ageMs: number) => new Date(real.getTime() - ageMs).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  await fakeExport(fresh, idFor(HOUR), "full", HOUR, real);
  const ok = run(fresh);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).status, "ok");
  assert.equal(typeof JSON.parse(ok.stdout).newest.ageHours, "number");
  const stale = await makeDir();
  const staleId = idFor(2 * DAY);
  await fakeExport(stale, staleId, "full", 2 * DAY, real);
  const bad = run(stale);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /p2w_export_stale/);
  assert.equal(run(stale, { P2W_EXPORT_MAX_AGE_HOURS: "72" }).status, 0);
  const usage = run(stale, {}, ["--export", staleId]);
  assert.notEqual(usage.status, 0);
  assert.match(usage.stderr, /--export/);
  const badLimit = run(fresh, { P2W_EXPORT_MAX_AGE_HOURS: "abc" });
  assert.equal(badLimit.status, 1);
  assert.match(badLimit.stderr, /P2W_EXPORT_MAX_AGE_HOURS/);
});

test("exportFreshness names the export whose manifest is unreadable", async () => {
  const dir = await makeDir();
  await fakeExport(dir, idAt(HOUR), "incremental", HOUR);
  await mkdir(join(dir, EXPORT_PREFIX, idAt(2 * HOUR)), { recursive: true });
  await writeFile(join(dir, EXPORT_PREFIX, idAt(2 * HOUR), "manifest.json"), "{not json");
  await assert.rejects(exportFreshness(directoryStore(dir), await makeDir(), { now: NOW }), new RegExp(`p2w export ${idAt(2 * HOUR)}: unreadable manifest`));
});
