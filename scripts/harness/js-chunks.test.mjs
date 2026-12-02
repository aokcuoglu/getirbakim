import assert from "node:assert/strict";
import test from "node:test";
import { initialFiles, jsTable, routeOf } from "./js-chunks.mjs";

const manifests = {
  "/(store)/page": {
    entryJSFiles: {
      "[project]/src/app/layout": ["a.js"],
      "[project]/src/app/error": ["a.js", "err.js"],
      "[project]/src/app/(store)/layout": ["a.js", "shell.js"],
      "[project]/src/app/(store)/page": ["a.js", "home.js"],
    },
  },
  "/(store)/urun/[id]/page": {
    entryJSFiles: {
      "[project]/src/app/layout": ["a.js"],
      "[project]/src/app/(store)/layout": ["a.js", "shell.js"],
      "[project]/src/app/(store)/urun/[id]/page": ["product.js"],
    },
  },
};

test("maps manifest keys to public routes", () => {
  assert.equal(routeOf("/(store)/page"), "/");
  assert.equal(routeOf("/(store)/urun/[id]/page"), "/urun/[id]");
});

test("collects root, layout and page scripts once, skipping error segments", () => {
  assert.deepEqual(initialFiles(manifests, "/", ["main.js"]), ["main.js", "a.js", "shell.js", "home.js"]);
  assert.deepEqual(initialFiles(manifests, "/urun/[id]", ["main.js"]), ["main.js", "a.js", "shell.js", "product.js"]);
  assert.equal(initialFiles(manifests, "/yok", []), null);
});

test("sums raw and gzip bytes", () => {
  const sizes = { "a.js": { raw: 10, gzip: 4 }, "b.js": { raw: 5, gzip: 2 } };
  const table = jsTable(["a.js", "b.js"], (file) => sizes[file]);
  assert.deepEqual([table.raw, table.gzip, table.rows.length], [15, 6, 2]);
});
