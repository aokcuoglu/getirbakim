// Usage: node scripts/harness/js-chunks.mjs [.next] [route ...]   (default routes: / /katalog /urun/[id])
// Initial JS weight probe (#1604), no server and no database: reads the last `next build` and prints, per route, every
// script the first load pulls in (`rootMainFiles` from build-manifest.json plus the root layout, `(store)/layout` and
// page segments of the route's `_client-reference-manifest.js`, i.e. `entryJSFiles`) with raw and gzip -9 bytes and a total.
// Not part of CI.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readManifest } from "./css-chunks.mjs";
import { gzipSize } from "./measure-css.mjs";

export const defaultRoutes = ["/", "/katalog", "/urun/[id]"];

/** Manifest key `/(store)/urun/[id]/page` → public route `/urun/[id]`. */
export function routeOf(key) {
  const route = key
    .split("/")
    .filter((part) => part && !/^\(.*\)$/.test(part) && part !== "page")
    .join("/");
  return `/${route}`;
}

const initialSegments = ["[project]/src/app/layout", "[project]/src/app/(store)/layout"];

/**
 * Unique script paths the first load of `route` needs, in load order: root main files, then the root layout,
 * `(store)/layout` and page segments of its manifest. `manifests` is { key: manifest }.
 */
export function initialFiles(manifests, route, rootMainFiles) {
  const key = Object.keys(manifests).find((candidate) => routeOf(candidate) === route);
  if (!key) return null;
  const segments = manifests[key].entryJSFiles ?? {};
  const files = [...rootMainFiles];
  for (const [segment, list] of Object.entries(segments)) {
    if (!initialSegments.includes(segment) && !segment.endsWith("/page")) continue;
    for (const file of list) if (!files.includes(file)) files.push(file);
  }
  return files;
}

/** Rows { file, raw, gzip } and their totals; `sizeOf(file)` returns { raw, gzip }. */
export function jsTable(files, sizeOf) {
  const rows = files.map((file) => ({ file, ...sizeOf(file) }));
  return { rows, raw: rows.reduce((sum, row) => sum + row.raw, 0), gzip: rows.reduce((sum, row) => sum + row.gzip, 0) };
}

function manifestFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...manifestFiles(full));
    else if (entry.name.endsWith("_client-reference-manifest.js")) found.push(full);
  }
  return found;
}

const kb = (bytes) => (bytes / 1024).toFixed(1);

function main() {
  const args = process.argv.slice(2);
  const root = args[0]?.startsWith(".") ? args.shift() : ".next";
  const routes = args.length ? args : defaultRoutes;
  const buildManifest = path.join(root, "build-manifest.json");
  const appDir = path.join(root, "server/app");
  if (!existsSync(buildManifest) || !existsSync(appDir)) {
    console.error(`js-chunks: no build in ${root} (run npm run build first)`);
    process.exit(2);
  }
  const { rootMainFiles } = JSON.parse(readFileSync(buildManifest, "utf8"));
  const manifests = Object.assign({}, ...manifestFiles(appDir).map((file) => readManifest(readFileSync(file, "utf8"))));
  const sizeOf = (file) => {
    const code = readFileSync(path.join(root, file));
    return { raw: code.length, gzip: gzipSize(code) };
  };
  for (const route of routes) {
    const files = initialFiles(manifests, route, rootMainFiles);
    if (!files) {
      console.error(`js-chunks: no manifest for ${route}`);
      process.exit(1);
    }
    const table = jsTable(files, sizeOf);
    console.log(`${route}  ${table.rows.length} scripts`);
    for (const row of table.rows) console.log(`  ${row.file.padEnd(36)} ${kb(row.raw).padStart(8)} KB  ${kb(row.gzip).padStart(8)} KB gzip`);
    console.log(`  ${"total".padEnd(36)} ${kb(table.raw).padStart(8)} KB  ${kb(table.gzip).padStart(8)} KB gzip\n`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
