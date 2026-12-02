import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { rebuildFitmentsBounded } from "../src/modules/store/fitment-rebuild";
import { lockFitmentSync } from "../src/modules/store/fitment-sync";
import { parseRebuildArgs } from "./fitment-rebuild-args";

// Derives product_vehicle_fitments from the stored enrichment payloads.
// No arguments: bounded rebuild of every enrichment (npm run fitment:rebuild, or the AWS operations task, #1523).
//   Keyset batches capped by payload bytes, one short transaction and advisory-lock hold per batch, and a write only for
//   products whose matches change. A product with an invalid payload is skipped (listed, exit code 1).
//   --dry-run   read-only, no lock (also works with the read-only role): reports what would change.
//   --after=ID  resume after that supplier item id (the previous run's lastId); a catalog change mid-run aborts it.
const args = parseRebuildArgs(process.argv.slice(2));
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  if (!args.dryRun) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await lockFitmentSync(client);
      await client.query(await readFile("db/product-fitments.sql", "utf8"));
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
  const result = await rebuildFitmentsBounded(pool, {
    dryRun: args.dryRun, after: args.after ?? undefined,
    onProgress: progress => { if (progress.batch % 20 === 0) console.log(JSON.stringify({ progress })); },
  });
  console.log(JSON.stringify(result));
  if (result.vanished > 0) console.log(`${result.vanished} product(s) were deleted during the run and skipped (benign).`);
  if (result.invalidCount > 0) {
    console.error(`${result.invalidCount} product(s) with an invalid payload were skipped (first ${result.invalid.length}: ${result.invalid.join(", ")}).`);
    process.exitCode = 1;
  }
} finally { await pool.end(); }
