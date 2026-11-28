import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { test } from "node:test";

// /api/health answers on its own database connection (#1471): with every client of the main pool checked out it still
// says ok, and with a database that does not answer it says 503 within the probe's own 2 s limit.
const hasDatabase = Boolean(process.env.DATABASE_URL);
process.env.DATABASE_POOL_MAX = "2";

test("the health check answers while every pool client is busy", { skip: !hasDatabase && "DATABASE_URL is not set" }, async () => {
  // The probe reads `accounts`, which a bare database (CI's) lacks in public: a throwaway schema holds one, and both pools
  // of src/lib/db (main and health) reach it through the search_path of DATABASE_URL. Nothing is created in public.
  const original = process.env.DATABASE_URL!;
  const schema = `health_test_${randomBytes(6).toString("hex")}`;
  const root = new Pool({ connectionString: original, max: 1 });
  await root.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(original);
  url.searchParams.set("options", `-c search_path=${schema}`);
  process.env.DATABASE_URL = url.toString();
  const { db } = await import("../src/lib/db");
  const { GET } = await import("../src/app/api/health/route");
  const held = [await db.connect(), await db.connect()];
  try {
    await root.query(`CREATE TABLE ${schema}.accounts (id int)`);
    const started = Date.now();
    const response = await GET();
    assert.ok(Date.now() - started < 2000, "answered within 2 s");
    assert.equal(response.status, 200);
    const body = await response.json() as Record<string, unknown>;
    assert.equal(body.status, "ok");
    for (const field of ["version", "release", "commit"]) assert.ok(field in body, field);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  } finally {
    for (const client of held) client.release();
    await db.end();
    process.env.DATABASE_URL = original;
    await root.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await root.end();
  }
});

test("the health check answers 503 within 4 s when the database does not answer", () => {
  const child = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", `
    const { GET } = await import("./src/app/api/health/route.ts");
    const started = Date.now();
    const response = await GET();
    const ms = Date.now() - started;
    console.log(JSON.stringify({ ms, status: response.status, body: await response.json(), cache: response.headers.get("Cache-Control") }));
    process.exit(0);
  `], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "postgres://nobody:none@10.255.255.1:5432/none" }, timeout: 20_000 });
  assert.equal(child.status, 0, child.stderr);
  const { ms, ...answer } = JSON.parse(child.stdout.trim().split("\n").pop()!) as { ms: number };
  assert.ok(ms < 4000, `GET() took ${ms} ms`);
  assert.deepEqual(answer, { status: 503, body: { status: "unavailable" }, cache: "no-store" });
});
