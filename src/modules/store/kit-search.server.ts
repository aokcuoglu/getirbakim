import "server-only";
import { boundedQuery } from "@/lib/db";
import { parseSearchQuery, wholeWords } from "@/modules/search/query";
import { binder, vehicleTypeMatch } from "@/modules/search/sql";
import type { FitmentVehicle } from "./fitment-level";
import { garageVehicleLabel, type GarageVehicle } from "./garage";
import type { KitSearchIntent } from "./kit-search";
import { vehicleMakeLabel, vehicleSeriesLabel } from "./vehicle-label";

export type KitSearchModel = { id: string; label: string; types: number };

/** The block's three states (#1862): the garage vehicle's kit is ready, another vehicle's engine must be picked, or a vehicle must be picked first. */
export type KitSearchTarget =
  | { state: "ready"; vehicleName: string }
  | { state: "engine"; label: string }
  | { state: "pick" };

/** The models the vehicle words of a kit search name, whole words only ("renault clio 6" → Clio VI), the one with the most types first. */
export async function kitSearchModels(vehicleText: string): Promise<KitSearchModel[]> {
  const parsed = wholeWords(parseSearchQuery(vehicleText, { years: true }));
  if (!parsed.terms.length && !parsed.years.length) return [];
  const values: unknown[] = [];
  try {
    const { rows } = await boundedQuery<{ id: string; name: string; make: string; types: number }>(`store.kitSearchVehicle words=${vehicleText.length}`,
      `SELECT m.id::text AS id, m.name, b.display_name AS make, count(*)::int AS types
       FROM vehicle_types v JOIN vehicle_models m ON m.id = v.model_id JOIN vehicle_brands b ON b.id = m.brand_id
       WHERE ${vehicleTypeMatch("v", parsed, binder(values))}
       GROUP BY m.id, m.name, b.display_name ORDER BY count(*) DESC, m.id LIMIT 40`, values, 1500);
    return rows.map(row => ({ id: row.id, label: `${vehicleMakeLabel(row.make)} ${vehicleSeriesLabel(row.name)}`, types: row.types }));
  } catch (error) {
    // The block is an extra above the results: a slow or failing read leaves the garage vehicle's answer instead.
    console.warn("kitSearchModels failed", error);
    return [];
  }
}

/** Which block state a kit search shows for this garage vehicle (`resolved`: its catalog ids, a free-text vehicle has none). */
export async function kitSearchTarget(intent: KitSearchIntent, garage: GarageVehicle | null, resolved: FitmentVehicle | null): Promise<KitSearchTarget> {
  const models = intent.vehicleText ? await kitSearchModels(intent.vehicleText) : [];
  const ready = Boolean(garage && resolved?.typeId && (!models.length || models.some(model => model.id === resolved.modelId)));
  if (garage && ready) return { state: "ready", vehicleName: garageVehicleLabel(garage) };
  if (models.length) return { state: "engine", label: models.length === 1 ? models[0].label : `“${intent.vehicleText}”` };
  return { state: "pick" };
}
