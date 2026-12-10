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

/** What the vehicle words of a kit search name: `total` models match (`models` are the 40 with the most types) and `garage` tells whether the garage model is one of them. */
export type KitVehicleMatch = { models: KitSearchModel[]; total: number; garage: boolean };

/**
 * The models the vehicle words name, whole words only ("renault clio 6" → Clio VI). The garage model is decided in SQL
 * over every match, not over the 40 listed ones. Null when the read failed, so "no model matched" (total 0) stays apart.
 */
export async function kitSearchModels(vehicleText: string, garageModelId: string | null = null): Promise<KitVehicleMatch | null> {
  const parsed = wholeWords(parseSearchQuery(vehicleText, { years: true }));
  if (!parsed.terms.length && !parsed.years.length) return { models: [], total: 0, garage: false };
  const values: unknown[] = [];
  const bind = binder(values);
  try {
    const { rows } = await boundedQuery<{ id: string; name: string; make: string; types: number; garage: boolean; total: number }>(`store.kitSearchVehicle words=${vehicleText.length}`,
      `WITH matched AS MATERIALIZED (
         SELECT m.id, m.name, b.display_name AS make, count(*)::int AS types
         FROM vehicle_types v JOIN vehicle_models m ON m.id = v.model_id JOIN vehicle_brands b ON b.id = m.brand_id
         WHERE ${vehicleTypeMatch("v", parsed, bind)}
         GROUP BY m.id, m.name, b.display_name)
       SELECT id::text AS id, name, make, types, EXISTS (SELECT 1 FROM matched WHERE id = ${bind(garageModelId)}::integer) AS garage,
         (SELECT count(*)::int FROM matched) AS total
       FROM matched ORDER BY types DESC, id LIMIT 40`, values, 1500);
    return { models: rows.map(row => ({ id: row.id, label: `${vehicleMakeLabel(row.make)} ${vehicleSeriesLabel(row.name)}`, types: row.types })), total: rows[0]?.total ?? 0, garage: rows[0]?.garage ?? false };
  } catch (error) {
    // The block is an extra above the results: a slow or failing read leaves the garage vehicle's answer instead.
    console.warn("kitSearchModels failed", error);
    return null;
  }
}

/**
 * Which block state a kit search shows for this garage vehicle (`resolved`: its catalog ids, a free-text vehicle has none).
 * Null when the vehicle words name no model ("kaliper bakım seti"): that is no vehicle kit, so no block.
 */
export async function kitSearchTarget(intent: KitSearchIntent, garage: GarageVehicle | null, resolved: FitmentVehicle | null): Promise<KitSearchTarget | null> {
  const match = intent.vehicleText ? await kitSearchModels(intent.vehicleText, resolved?.modelId ?? null) : null;
  if (match?.total === 0) return null;
  if (garage && resolved?.typeId && (!match || match.garage)) return { state: "ready", vehicleName: garageVehicleLabel(garage) };
  if (match?.total) return { state: "engine", label: match.total === 1 ? match.models[0].label : `“${intent.vehicleText}”` };
  return { state: "pick" };
}
