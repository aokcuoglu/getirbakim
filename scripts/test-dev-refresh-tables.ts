import assert from "node:assert/strict";
import test from "node:test";
import {
  findUnclassified,
  parseClassifiedTables,
  parseCreatedTables,
} from "./lib/dev-refresh-tables";

test("parses CREATE TABLE variants and normalises to public", () => {
  const sql = `
    CREATE TABLE IF NOT EXISTS a (id int);
    create unlogged table public.b (id int);
    CREATE TABLE "c"(id int);
    CREATE TABLE other.d (id int);
    CREATE TEMP TABLE tmp_x ON COMMIT DROP AS SELECT 1;
    -- CREATE TABLE commented (id int);
    /* CREATE TABLE blockcomment (id int); */
  `;
  assert.deepEqual(parseCreatedTables(sql), ["other.d", "public.a", "public.b", "public.c"]);
});

test("parses tables.tsv ignoring comments and classes", () => {
  const tsv = "# header\npublic.a\tkeep\n\npublic.b\tempty-bulk\n";
  assert.deepEqual([...parseClassifiedTables(tsv)], ["public.a", "public.b"]);
});

test("reports only unclassified tables", () => {
  assert.deepEqual(findUnclassified(["public.a", "public.z"], new Set(["public.a"])), ["public.z"]);
});
