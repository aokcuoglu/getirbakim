import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { checkpointMode, latestBlockedAt, triedFromAttempts, workDir } from "../src/modules/enrichment/attempt-checkpoint";
import { blockCooldownActive } from "../src/modules/enrichment/parts2world-run-budget";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";

// The spareto collectors' database checkpoint (#1582): what was asked comes from enrichment_source_attempts, in an
// isolated copy of the schema. The CLI runs use --limit 0 or no search at all: nothing here talks to spareto.com.
const skip = !process.env.DATABASE_URL;
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let work: string;
const ids: Record<string, string> = {};
const [basbug] = storefrontCompanies();

async function job(key: string, status: string) {
  const { rows } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK',$2,'{}','{"nf":100}','{"stok":1}',1,1,1,false,'present',now(),now(),now()) RETURNING id::text`, [basbug, `${key.toUpperCase()} 1`]);
  ids[key] = rows[0].id;
  await schema.pool.query("INSERT INTO product_enrichment_jobs(supplier_item_id,status,supplier_code,supplier_brand) VALUES($1,$2,$3,'B')", [ids[key], status, `${key.toUpperCase()} 1`]);
}
async function attempt(key: string, queue: string, outcome: string, daysAgo: number, source = "spareto") {
  await schema.pool.query("INSERT INTO enrichment_source_attempts(source,queue,supplier_item_id,outcome,attempted_at) VALUES($1,$2,$3,$4,now()-make_interval(days=>$5))",
    [source, queue, ids[key], outcome, daysAgo]);
}
const keys = (set: Set<string>) => Object.keys(ids).filter((key) => set.has(ids[key])).sort();

before(async () => {
  if (skip) return;
  schema = await isolatedSchema("attempt_checkpoint_test");
  work = await mkdtemp(join(tmpdir(), "attempt-checkpoint-"));
  for (const [key, status] of [["notfound", "pending"], ["foundnew", "not_found"], ["foundold", "review"], ["failed", "pending"], ["blocked", "pending"], ["closed", "complete"],
    ["othersource", "pending"], ["partialnf", "partial"], ["partialnew", "partial"], ["partialold", "partial"]]) await job(key, status);
  await attempt("notfound", "pending", "not_found", 30);
  await attempt("foundnew", "not_found", "found", 1);
  await attempt("foundold", "review", "found", 10);
  await attempt("failed", "pending", "error", 20);
  await attempt("blocked", "pending", "blocked", 0);
  await attempt("closed", "pending", "not_found", 1);
  await attempt("othersource", "pending", "not_found", 1, "otoparcasan");
  await attempt("partialnf", "partial", "not_found", 30);
  await attempt("partialnew", "partial", "found", 1);
  await attempt("partialold", "partial", "found", 10);
});
after(async () => {
  await schema?.drop();
  if (work) await rm(work, { recursive: true, force: true });
});

test("open scope: failed and unanswered searches stay tried, a closed job and another source drop out", { skip }, async () => {
  assert.deepEqual(keys(await triedFromAttempts(schema.pool, "open")), ["failed", "foundnew", "notfound"]);
});

test("a found attempt on a still-open job is asked again after seven days", { skip }, async () => {
  const tried = await triedFromAttempts(schema.pool, "open");
  assert.ok(tried.has(ids.foundnew), "found yesterday: tried");
  assert.ok(!tried.has(ids.foundold), "found ten days ago and the job is still open: asked again");
});

test("an item that completes drops out of the tried set", { skip }, async () => {
  await schema.pool.query("UPDATE product_enrichment_jobs SET status='complete' WHERE supplier_item_id=$1", [ids.notfound]);
  try { assert.ok(!(await triedFromAttempts(schema.pool, "open")).has(ids.notfound)); }
  finally { await schema.pool.query("UPDATE product_enrichment_jobs SET status='pending' WHERE supplier_item_id=$1", [ids.notfound]); }
});

test("retry keeps only the recent found attempts", { skip }, async () => {
  assert.deepEqual(keys(await triedFromAttempts(schema.pool, "open", true)), ["foundnew"]);
  assert.deepEqual(keys(await triedFromAttempts(schema.pool, "partial", true)), ["partialnew"]);
});

test("partial scope follows the partial queue and partial jobs only", { skip }, async () => {
  assert.deepEqual(keys(await triedFromAttempts(schema.pool, "partial")), ["partialnew", "partialnf"]);
});

test("image-fill scope: found and not_found of the partial queue, whatever their age", { skip }, async () => {
  assert.deepEqual(keys(await triedFromAttempts(schema.pool, "image-fill")), ["partialnew", "partialnf", "partialold"]);
  assert.deepEqual(keys(await triedFromAttempts(schema.pool, "image-fill", true)), ["partialnew"]);
});

test("the block cooldown comes from the latest blocked attempt", { skip }, async () => {
  const at = await latestBlockedAt(schema.pool);
  assert.ok(at, "the blocked attempt is found");
  assert.equal(blockCooldownActive(at, 6), true);
  assert.equal(blockCooldownActive(at, 0), false);
  assert.equal(blockCooldownActive(new Date(Date.now() - 7 * 3600000), 6), false);
  await schema.pool.query("DELETE FROM enrichment_source_attempts WHERE outcome='blocked'");
  assert.equal(await latestBlockedAt(schema.pool), null);
  await attempt("blocked", "pending", "blocked", 0);
});

test("mode and work directory come from the environment, file and artifacts by default", () => {
  assert.equal(checkpointMode({}), "file");
  assert.equal(checkpointMode({ ENRICHMENT_CHECKPOINT: "db" }), "db");
  assert.throws(() => checkpointMode({ ENRICHMENT_CHECKPOINT: "disk" }), /db or file/);
  assert.equal(workDir("spareto", {}), resolve("artifacts/spareto"));
  assert.equal(workDir("image-fill", { ENRICHMENT_WORK_DIR: "/tmp/enrichment" }), "/tmp/enrichment/image-fill");
});

/** Runs a CLI against the isolated schema (isolatedSchema points DATABASE_URL at it). */
async function cli(script: string, args: string[], env: Record<string, string> = {}) {
  const child = spawn(process.execPath, ["--conditions=react-server", "--import", "tsx", script, ...args],
    { env: { ...process.env, ENRICHMENT_CHECKPOINT: "db", ENRICHMENT_WORK_DIR: work, ...env }, stdio: ["ignore", "pipe", "pipe"], timeout: 60000, killSignal: "SIGKILL" });
  let stdout = "", stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const [code] = await once(child, "close");
  return { code, stdout, stderr };
}

test("a recent blocked attempt makes the collector skip the run without touching the site", { skip }, async () => {
  const run = await cli("scripts/spareto-enrichment.ts", ["collect", "--status", "not_found", "--limit", "0"], { SPARETO_BLOCK_COOLDOWN_HOURS: "6" });
  assert.equal(run.code, 0, run.stderr);
  assert.match(run.stdout, /"skipped":"block-cooldown"/);
  const image = await cli("scripts/enrichment-image-fill.ts", ["collect", "--limit", "0"], { SPARETO_BLOCK_COOLDOWN_HOURS: "6" });
  assert.equal(image.code, 0, image.stderr);
  assert.match(image.stdout, /"skipped":"block-cooldown"/);
});

test("database mode leaves no checkpoint or image files in the work directory", { skip }, async () => {
  const report = await cli("scripts/spareto-enrichment.ts", ["report"]);
  assert.equal(report.code, 0, report.stderr);
  assert.match(report.stdout, /enrichment_source_attempts/);
  // A pending pass with no products to search: it only reads, and another run holding its lock skips it.
  const collect = await cli("scripts/spareto-enrichment.ts", ["collect", "--status", "pending", "--limit", "0"]);
  assert.equal(collect.code, 0, collect.stderr);
  assert.match(collect.stdout, /enrichment_source_attempts|another pending pass/);
  assert.deepEqual(await readdir(work), []);
});

test("image-fill refuses own-spareto in database mode", { skip }, async () => {
  const run = await cli("scripts/enrichment-image-fill.ts", ["own-spareto", "--limit", "0"]);
  assert.notEqual(run.code, 0);
  assert.match(run.stderr, /own-spareto needs ENRICHMENT_CHECKPOINT=file/);
});
