import assert from "node:assert/strict";
import test from "node:test";
import { compressedJson } from "../src/lib/compressed-json";

const big = { groups: Array.from({ length: 200 }, (_, i) => ({ name: `Araç ${i}`, years: "2010-2020" })) };
const req = (encoding?: string) => new Request("http://x/api", encoding ? { headers: { "Accept-Encoding": encoding } } : {});

test("returns plain JSON with the caller's headers and Vary, never a Content-Encoding (Next gzips it, #1603)", async () => {
  const response = compressedJson(req("br, gzip"), big, { headers: { "Cache-Control": "public, max-age=60" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Encoding"), null);
  assert.equal(response.headers.get("Vary"), "Accept-Encoding");
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=60");
  assert.equal(response.headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.deepEqual(await response.json(), big);
});

test("keeps a custom status and works without Accept-Encoding", async () => {
  const err = compressedJson(req(), { error: "x" }, { status: 500 });
  assert.equal(err.status, 500);
  assert.equal(err.headers.get("Vary"), "Accept-Encoding");
  assert.deepEqual(await err.json(), { error: "x" });
});
