import test from "node:test";
import assert from "node:assert/strict";
import { flattenConnectError } from "../src/lib/db-errors";

test("an AggregateError becomes a plain Error with the first code and every message (#1900)", () => {
  const v6 = Object.assign(new Error("connect ECONNREFUSED ::1:5432"), { code: "ECONNREFUSED" });
  const v4 = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" });
  const flat = flattenConnectError(new AggregateError([v6, v4]));
  assert.ok(!(flat instanceof AggregateError));
  assert.ok(flat instanceof Error);
  assert.equal(flat.message, "connect ECONNREFUSED ::1:5432; connect ECONNREFUSED 127.0.0.1:5432");
  assert.equal((flat as { code?: unknown }).code, "ECONNREFUSED");
  assert.equal("cause" in flat, false);
});

test("an AggregateError's own code wins; an empty one keeps its message", () => {
  const own = Object.assign(new AggregateError([Object.assign(new Error("a"), { code: "EHOSTUNREACH" })]), { code: "ECONNREFUSED" });
  assert.equal((flattenConnectError(own) as { code?: unknown }).code, "ECONNREFUSED");
  const empty = flattenConnectError(new AggregateError([], "nothing answered"));
  assert.equal(empty.message, "nothing answered");
  assert.equal("code" in empty, false);
});

test("any other value passes through unchanged", () => {
  const plain = new Error("password authentication failed");
  assert.equal(flattenConnectError(plain), plain);
  assert.equal(flattenConnectError(null), null);
});

test("db rejects a refused localhost connection with a plain Error (#1900)", async () => {
  // Port 1 is closed on any host this runs on; `localhost` resolves to ::1 and 127.0.0.1, which is what made pg reject
  // with an AggregateError before.
  process.env.DATABASE_URL = "postgresql://nobody:nothing@localhost:1/none";
  process.env.DATABASE_POOL_ACQUIRE_TIMEOUT_MS = "3000";
  const { db } = await import("../src/lib/db");
  try {
    await assert.rejects(db.query("SELECT 1"), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!(error instanceof AggregateError), "still an AggregateError");
      assert.equal((error as { code?: unknown }).code, "ECONNREFUSED");
      return true;
    });
  } finally {
    await db.end();
  }
});
