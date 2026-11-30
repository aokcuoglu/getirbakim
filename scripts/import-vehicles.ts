import { readFile } from "node:fs/promises";
import { Pool, type PoolClient } from "pg";
import { rebuildFitmentsBounded } from "../src/modules/store/fitment-rebuild";
import { lockFitmentSync } from "../src/modules/store/fitment-sync";
import { vehicleBrandSlug } from "../src/modules/store/vehicle-catalog";
import { uncoveredSlugLosses, vehicleTreeDelta, type TableDelta } from "../src/modules/store/vehicle-catalog-delta";
import { readVehicleCatalogImport, type VehicleTree } from "../src/modules/store/vehicle-catalog-import";
import { readVehicleTree, refreshVehicleStats, upsertVehicleTree } from "../src/modules/store/vehicle-catalog-upsert";
import type { VehicleModelRedirects } from "../src/modules/store/vehicle-model-redirects";
import { compareSlugSnapshots, treeSlugSnapshot } from "../src/modules/store/vehicle-model-slug-snapshot";
import { parseVehicleImportArgs } from "./vehicle-import-args";

// Import the CSV vehicle tree (data/vehicle_*.csv). Never deletes; DB-only rows stay.
//   (no flags)         add/update the tree (short transaction, plus db/vehicle-schema.sql), then, after the commit, the bounded fitment
//                      rebuild of rebuild-product-fitments.ts (#1523): batches, a write only for products whose matches change.
//                      Tree and fitments are no longer atomic: if the rebuild fails the tree stays committed; re-run the rebuild.
//   --dry-run          read-only: per-table added/updated/DB-only ids, lost model page addresses and whether the redirect table
//                      covers them, and how many enrichments the fitment rebuild would scan. Writes nothing; also accepts the
//                      read-only role (AWS operations task, docs/vehicle-catalog.md "AWS'ye aktarım").
//   --tree-only        add/update the tree only (short transaction, no fitment rebuild, no db/vehicle-schema.sql) — the AWS path.
//   --allow-slug-loss  accept lost model page addresses that the redirect table does not cover (every real run refuses them).
const args = parseVehicleImportArgs(process.argv.slice(2));
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const list = (ids: number[]) => `${ids.slice(0, 50).join(", ")}${ids.length > 50 ? ` … (+${ids.length - 50})` : ""}`;
function printDelta(table: string, delta: TableDelta) {
  console.log(`${table}: added ${delta.insert.length}, updated ${delta.update.length}, only in DB ${delta.onlyInDb.length}`);
  for (const [label, ids] of [["added", delta.insert], ["updated", delta.update], ["only in DB", delta.onlyInDb]] as const) {
    if (ids.length) console.log(`  ${label}: ${list(ids)}`);
  }
}

/** Compares the CSV tree with the database; prints the report and returns what the real run needs. */
async function analyze(client: PoolClient, source: VehicleTree, redirects: VehicleModelRedirects) {
  const dbTree = await readVehicleTree(client);
  const delta = vehicleTreeDelta(dbTree, source);
  printDelta("vehicle_brands", delta.brands);
  printDelta("vehicle_models", delta.models);
  printDelta("vehicle_types", delta.types);
  const slugs = compareSlugSnapshots(treeSlugSnapshot(dbTree), treeSlugSnapshot(delta.merged));
  const makeSlugById = new Map(delta.merged.brands.map(brand => [String(brand.id), vehicleBrandSlug(brand.display_name)]));
  const uncovered = new Set(uncoveredSlugLosses(slugs.lost, redirects, makeSlugById));
  console.log(`Model page addresses: kept ${slugs.kept}, added ${slugs.added}, changed ${slugs.changed.length}, lost ${slugs.lost.length} (${uncovered.size} without a redirect)`);
  for (const loss of slugs.lost) console.log(`LOST ${loss.make}/${loss.slug} -> ${loss.movedTo.join(", ") || "nowhere"} [${uncovered.has(loss) ? "NO REDIRECT" : "redirect covered"}]: ${loss.series.join("; ")}`);
  for (const change of slugs.changed) console.log(`CHANGED ${change.make}/${change.slug}: +[${change.added.join("; ")}] -[${change.removed.join("; ")}]`);
  const enrichments = (await client.query("SELECT CASE WHEN to_regclass('product_enrichments') IS NULL THEN 0 ELSE (SELECT count(*) FROM product_enrichments) END AS count")).rows[0].count;
  console.log(`A fitment rebuild then scans ${enrichments} enrichments and rewrites only products whose matches change (rebuild-product-fitments.ts --dry-run reports the count after the tree import).`);
  return { delta, uncovered: [...uncovered] };
}

try {
  const source = await readVehicleCatalogImport();
  const redirects: VehicleModelRedirects = JSON.parse(await readFile("data/vehicle-model-redirects.json", "utf8"));
  const client = await pool.connect();
  let committed = false;
  try {
    const { rows } = await client.query("SELECT current_database() AS name, current_user AS owner");
    const owners = args.dryRun ? ["getirbakim_app", "getirbakim_readonly"] : ["getirbakim_app"];
    if (rows[0].name !== "getirbakim" || !owners.includes(rows[0].owner)) throw new Error("Independent database check failed");
    if (args.dryRun) {
      await client.query("BEGIN TRANSACTION READ ONLY");
      await analyze(client, source, redirects);
      await client.query("ROLLBACK");
      console.log("--dry-run: nothing was written.");
    } else {
      await client.query("BEGIN");
      await lockFitmentSync(client);
      if (!args.treeOnly) await client.query(await readFile("db/vehicle-schema.sql", "utf8"));
      const { delta, uncovered } = await analyze(client, source, redirects);
      if (uncovered.length && !args.allowSlugLoss) {
        throw new Error(`${uncovered.length} lost model page address(es) have no redirect in data/vehicle-model-redirects.json; pass --allow-slug-loss to accept them. Refused, nothing written.`);
      }
      const counts = await upsertVehicleTree(client, source);
      for (const [table, { source: rows, changed }, expected] of [
        ["vehicle_brands", counts.brands, delta.brands], ["vehicle_models", counts.models, delta.models], ["vehicle_types", counts.types, delta.types],
      ] as const) {
        console.log(`${table}: ${rows} source rows, ${changed} added/updated (pending commit)`);
        if (changed !== expected.insert.length + expected.update.length) {
          throw new Error(`${table}: wrote ${changed} rows but the delta predicted ${expected.insert.length + expected.update.length}; rolled back, nothing written.`);
        }
      }
      await client.query("COMMIT");
      committed = true;
      console.log(args.treeOnly ? "Tree-only import committed; product vehicle links were not rebuilt." : "TecDoc import committed; brands, models and vehicle types are ready.");
      // Committed data stays whatever happens next: a failing stats refresh (e.g. a concurrent refresh_search_vocabulary(), 23505) is only a warning.
      try { await refreshVehicleStats(client); }
      catch (error) { console.warn(`Stats refresh after the commit failed (${error instanceof Error ? error.message : String(error)}); the import is committed, re-running is safe.`); }
      if (!args.treeOnly) {
        const installed = (await client.query("SELECT to_regclass('product_vehicle_fitments') IS NOT NULL AS installed")).rows[0].installed;
        if (installed) {
          try {
            const result = await rebuildFitmentsBounded(pool, { onProgress: progress => { if (progress.batch % 20 === 0) console.log(JSON.stringify({ progress })); } });
            console.log(`Product vehicle links: ${JSON.stringify(result)}`);
            if (result.vanished > 0) console.log(`${result.vanished} product(s) were deleted during the rebuild and skipped (benign).`);
            if (result.invalidCount > 0) process.exitCode = 1;
          } catch (error) {
            throw new Error(`The tree is committed but the fitment rebuild failed: ${error instanceof Error ? error.message : String(error)}. Re-run scripts/rebuild-product-fitments.ts.`, { cause: error });
          }
        }
      }
    }
  } catch (error) { if (!committed) await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
} finally { await pool.end(); }
