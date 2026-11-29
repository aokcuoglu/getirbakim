import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { lockFitmentSync, loadFitmentMatcher, syncProductFitments } from "../src/modules/store/fitment-sync";
import { readVehicleCatalogImport } from "../src/modules/store/vehicle-catalog-import";
import { refreshVehicleStats, upsertVehicleTree } from "../src/modules/store/vehicle-catalog-upsert";

// Add/update in one transaction. Existing IDs are never deleted by an import.
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const source = await readVehicleCatalogImport();
  const client = await pool.connect();
  try {
    const { rows } = await client.query("SELECT current_database() AS name, current_user AS owner");
    if (rows[0].name !== "getirbakim" || rows[0].owner !== "getirbakim_app") throw new Error("Independent database check failed");
    await client.query("BEGIN");
    await lockFitmentSync(client);
    await client.query(await readFile("db/vehicle-schema.sql", "utf8"));
    const counts = await upsertVehicleTree(client, source);
    for (const [table, { source: rows, changed }] of [["vehicle_brands", counts.brands], ["vehicle_models", counts.models], ["vehicle_types", counts.types]] as const) {
      console.log(`${table}: ${rows} source rows, ${changed} added/updated (pending commit)`);
    }
    // Reconcile installed product links against the new catalog in this transaction.
    const fitmentsInstalled = (await client.query("SELECT to_regclass('product_vehicle_fitments') IS NOT NULL AS installed")).rows[0].installed;
    if (fitmentsInstalled) {
      const matcher = await loadFitmentMatcher(client);
      const products = (await client.query("SELECT supplier_item_id,payload FROM product_enrichments ORDER BY supplier_item_id FOR UPDATE")).rows;
      for (const product of products) await syncProductFitments(client, product.supplier_item_id, product.payload, matcher);
      console.log(`Product vehicle links: ${products.length} products reconciled (pending commit)`);
    }
    await client.query("COMMIT");
    await refreshVehicleStats(client);
    console.log("TecDoc import committed; brands, models and vehicle types are ready.");
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
} finally { await pool.end(); }
