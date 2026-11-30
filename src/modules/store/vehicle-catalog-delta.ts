// What importing the CSV tree into a database would change (#1509). Pure: scripts/import-vehicles.ts reads the database.
// Compares exactly the mutable columns upsertVehicleTree writes; the import never deletes, so DB-only rows stay.
import type { VehicleTree } from "./vehicle-catalog-import";
import type { SlugLoss } from "./vehicle-model-slug-snapshot";
import type { VehicleModelRedirects } from "./vehicle-model-redirects";

export type TableDelta = { insert: number[]; update: number[]; onlyInDb: number[] };
export type VehicleTreeDelta = { brands: TableDelta; models: TableDelta; types: TableDelta; merged: VehicleTree };

type Row = { id: number };

function tableDelta<T extends Row>(current: T[], source: T[], columns: (keyof T)[]): { delta: TableDelta; merged: T[] } {
  const currentById = new Map(current.map(row => [row.id, row]));
  const sourceIds = new Set(source.map(row => row.id));
  const delta: TableDelta = { insert: [], update: [], onlyInDb: [] };
  for (const row of source) {
    const existing = currentById.get(row.id);
    if (!existing) delta.insert.push(row.id);
    else if (columns.some(column => existing[column] !== row[column])) delta.update.push(row.id);
  }
  const dbOnly = current.filter(row => !sourceIds.has(row.id));
  delta.onlyInDb = dbOnly.map(row => row.id);
  return { delta, merged: [...source, ...dbOnly] };
}

export function vehicleTreeDelta(current: VehicleTree, source: VehicleTree): VehicleTreeDelta {
  const brands = tableDelta(current.brands, source.brands, ["name", "display_name"]);
  const models = tableDelta(current.models, source.models, ["brand_id", "name", "date_from", "date_to"]);
  const types = tableDelta(current.vehicles, source.vehicles, ["model_id", "name", "cc", "fuel_type", "fuel_name", "hp", "kwt", "year_of_constr_from", "year_of_constr_to", "search_text"]);
  return { brands: brands.delta, models: models.delta, types: types.delta, merged: { brands: brands.merged, models: models.merged, vehicles: types.merged } };
}

/** The lost model page addresses that have no entry in the redirect table (a null target, the make page, counts as covered). */
export function uncoveredSlugLosses(lost: SlugLoss[], redirects: VehicleModelRedirects, makeSlugById: Map<string, string>): SlugLoss[] {
  return lost.filter(loss => {
    const makeSlug = makeSlugById.get(loss.makeId);
    return !makeSlug || !Object.hasOwn(redirects, `${makeSlug}/${loss.slug}`);
  });
}
