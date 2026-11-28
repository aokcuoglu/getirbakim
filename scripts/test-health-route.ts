import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

// /api/health answers on its own database connection (#1471): with every client of the main pool checked out it still
// says ok, and with a database that does not answer it says 503 within the probe's own 2 s limit.
const hasDatabase = Boolean(process.env.DATABASE_URL);
process.env.DATABASE_POOL_MAX = "2";

test("the health check answers while every pool client is busy", { skip: !hasDatabase && "DATABASE_URL is not set" }, async () => {
  const { db } = await import("../src/lib/db");
  const { GET } = await import("../src/app/api/health/route");
  const held = [await db.connect(), await db.connect()];
  try {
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
  }
});

test("the health check answers 503 within 4 s when the database does not answer", () => {
  const started = Date.now();
  const child = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", `
    const { GET } = await import("./src/app/api/health/route.ts");
    const response = await GET();
    console.log(JSON.stringify({ status: response.status, body: await response.json(), cache: response.headers.get("Cache-Control") }));
    process.exit(0);
  `], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "postgres://nobody:none@10.255.255.1:5432/none" }, timeout: 20_000 });
  assert.equal(child.status, 0, child.stderr);
  assert.ok(Date.now() - started < 4000 + 1500, "answered within the probe limit (plus process start)");
  assert.deepEqual(JSON.parse(child.stdout.trim().split("\n").pop()!), { status: 503, body: { status: "unavailable" }, cache: "no-store" });
});
