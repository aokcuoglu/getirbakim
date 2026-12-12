import "server-only";
import { db } from "@/lib/db";
import { modelPath } from "@/modules/seo/paths";
import { getListedModelGroups } from "./catalog";
import { vehicleBrandSlug } from "./vehicle-catalog";

/** The model page unit (a unit with a listed product) of a catalog series: its make and model slugs; null when it has none (#1936). */
export async function garageModelUnit(modelId: string) {
  if (!/^\d{1,9}$/.test(modelId)) return null;
  const row = (await db.query<{ brand_id: string; display_name: string }>(
    "SELECT m.brand_id::text, b.display_name FROM vehicle_models m JOIN vehicle_brands b ON b.id=m.brand_id WHERE m.id=$1", [modelId])).rows[0];
  if (!row) return null;
  const group = (await getListedModelGroups(row.brand_id)).find(unit => unit.models.some(series => series.id === modelId));
  return group ? { makeSlug: vehicleBrandSlug(row.display_name), modelSlug: group.slug } : null;
}

/** The model page (a unit with a listed product) of a catalog series, for the "show by garage vehicle" link (#1903); null when it has none. */
export async function garageModelPage(modelId: string) {
  const unit = await garageModelUnit(modelId);
  return unit ? modelPath(unit.makeSlug, unit.modelSlug) : null;
}
