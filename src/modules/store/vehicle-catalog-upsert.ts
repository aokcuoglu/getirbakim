import type { PoolClient } from "pg";
import type { VehicleTree } from "./vehicle-catalog-import";

// Add/update the vehicle catalog tables by id (db:vehicles import, parts2world tree sync #1508). Never deletes. Call inside
// the caller's transaction; the result counts the rows that were really added or changed.
export async function upsertVehicleTree(client: PoolClient, tree: VehicleTree) {
  const specs = [
    { table: "vehicle_brands", rows: tree.brands, fields: "id integer, name text, display_name text" },
    { table: "vehicle_models", rows: tree.models, fields: "id integer, brand_id integer, name text, date_from date, date_to date" },
    { table: "vehicle_types", rows: tree.vehicles, fields: "id integer, model_id integer, name text, cc integer, fuel_type text, fuel_name text, hp integer, kwt integer, year_of_constr_from date, year_of_constr_to date, search_text text" },
  ];
  const changedCounts: Record<string, number> = {};
  for (const spec of specs) {
    const columns = spec.fields.split(", ").map(field => field.split(" ")[0]);
    const mutable = columns.filter(column => column !== "id");
    const updates = mutable.map(column => `${column}=EXCLUDED.${column}`).join(", ");
    const before = mutable.map(column => `${spec.table}.${column}`).join(", ");
    const after = mutable.map(column => `EXCLUDED.${column}`).join(", ");
    let changed = 0;
    for (let offset = 0; offset < spec.rows.length; offset += 1000) {
      const result = await client.query(`INSERT INTO ${spec.table} (${columns.join(", ")})
        SELECT ${columns.join(", ")} FROM jsonb_to_recordset($1::jsonb) AS source(${spec.fields})
        ON CONFLICT (id) DO UPDATE SET ${updates}, updated_at=now()
        WHERE ROW(${before}) IS DISTINCT FROM ROW(${after})`, [JSON.stringify(spec.rows.slice(offset, offset + 1000))]);
      changed += result.rowCount ?? 0;
    }
    changedCounts[spec.table] = changed;
  }
  return {
    brands: { source: tree.brands.length, changed: changedCounts.vehicle_brands },
    models: { source: tree.models.length, changed: changedCounts.vehicle_models },
    types: { source: tree.vehicles.length, changed: changedCounts.vehicle_types },
  };
}

// After COMMIT: planner statistics and the spelling vocabulary of vehicle search (it only knows words of the catalog).
export async function refreshVehicleStats(client: PoolClient) {
  await client.query("ANALYZE vehicle_brands, vehicle_models, vehicle_types");
  if ((await client.query("SELECT to_regproc('refresh_search_vocabulary') IS NOT NULL AS installed")).rows[0].installed) await client.query("SELECT refresh_search_vocabulary()");
}

// The database in the shape of readVehicleCatalogImport (same date and column formatting), for the dry-run comparison (#1509).
const day = (column: string) => `to_char(${column},'YYYY-MM-DD') AS ${column}`;
export async function readVehicleTree(client: PoolClient): Promise<VehicleTree> {
  const brands = await client.query("SELECT id, name, display_name FROM vehicle_brands ORDER BY id");
  const models = await client.query(`SELECT id, brand_id, name, ${day("date_from")}, ${day("date_to")} FROM vehicle_models ORDER BY id`);
  const vehicles = await client.query(`SELECT id, model_id, name, cc, fuel_type, fuel_name, hp, kwt, ${day("year_of_constr_from")}, ${day("year_of_constr_to")}, search_text FROM vehicle_types ORDER BY id`);
  return { brands: brands.rows, models: models.rows, vehicles: vehicles.rows };
}
