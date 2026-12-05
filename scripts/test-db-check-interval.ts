import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import pg from "pg";
import { databaseClientCheckIntervalMs, db } from "../src/lib/db";

// The connect-time client_connection_check_interval of the main pool (#1734).
test("the setting parses blank and invalid values to 1000 and 0 to off", () => {
  assert.equal(databaseClientCheckIntervalMs(undefined), 1000);
  assert.equal(databaseClientCheckIntervalMs("  "), 1000);
  assert.equal(databaseClientCheckIntervalMs("abc"), 1000);
  assert.equal(databaseClientCheckIntervalMs("-5"), 1000);
  assert.equal(databaseClientCheckIntervalMs("1.5"), 1000);
  assert.equal(databaseClientCheckIntervalMs("0"), 0);
  assert.equal(databaseClientCheckIntervalMs("2500"), 2500);
});

const show = "import { db } from './src/lib/db'; const r = await db.query('SHOW client_connection_check_interval'); console.log(r.rows[0].client_connection_check_interval); await db.end();";

test("a pooled client has the check interval set, and 0 skips it", { skip: !process.env.DATABASE_URL && "no DATABASE_URL" }, async (t) => {
  t.after(() => db.end());
  assert.equal((await db.query<{ client_connection_check_interval: string }>("SHOW client_connection_check_interval")).rows[0].client_connection_check_interval, "1s");
  const run = (interval: string) => {
    const child = spawnSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "--input-type=module", "-e", show], {
      env: { ...process.env, DATABASE_CLIENT_CHECK_INTERVAL_MS: interval }, encoding: "utf8",
    });
    assert.equal(child.status, 0, child.stderr);
    assert.doesNotMatch(child.stderr, /DeprecationWarning/);
    return child.stdout.trim();
  };
  // Skipping leaves the server's own default (whatever the role or database sets), read through a plain client.
  const plain = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await plain.connect();
  const base = (await plain.query<{ client_connection_check_interval: string }>("SHOW client_connection_check_interval")).rows[0].client_connection_check_interval;
  await plain.end();
  assert.equal(run("0"), base);
  assert.equal(run("2000"), "2s");
});
