import "server-only";
import { db } from "@/lib/db";
import type { GarageVehicle } from "./garage";
import { vehicleMakeLabel, vehicleSeriesLabel } from "./vehicle-label";
import { withModelYears } from "./vehicle-model-groups";

/** "Renault Clio V (2019–2023)": the make, the series without its chassis codes and the model's production years. */
export function shopperVehicleLabel(make: string, model: string, years: string | null): string {
  const series = vehicleSeriesLabel(model).replace(/\s*\([^)]*\)?/g, "").trim();
  return withModelYears([vehicleMakeLabel(make), series].filter(Boolean).join(" "), years);
}

/**
 * The garage vehicle as a card or product page names it on its "ile uyumlu" fit line (#1844, #1864), with the years of its catalog model (vehicle_models); a
 * free-text vehicle has no catalog model and goes without years. Null without a vehicle.
 */
export async function garageTitleVehicle(vehicle: GarageVehicle | null): Promise<string | null> {
  if (!vehicle) return null;
  const typeId = vehicle.vehicleId && /^\d{1,9}$/.test(vehicle.vehicleId) ? vehicle.vehicleId : null;
  const row = typeId ? (await db.query<{ date_from: string | null; date_to: string | null }>(
    `SELECT m.date_from::text,m.date_to::text FROM vehicle_types v JOIN vehicle_models m ON m.id=v.model_id WHERE v.id=$1`, [typeId])).rows[0] : undefined;
  const years = row?.date_from ? `${row.date_from.slice(0, 4)}–${row.date_to?.slice(0, 4) ?? ""}` : null;
  return shopperVehicleLabel(vehicle.make, vehicle.model, years);
}
