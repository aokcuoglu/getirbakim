import "server-only";
import { listingPath, listingPathParts, makePath, modelPath } from "@/modules/seo/paths";
import { isRootCategoryListing } from "@/modules/seo/indexing";
import { getListedModelGroups, listingTotal } from "./catalog";
import { fitmentVehicle } from "./fitment-level.server";
import { withinBudget } from "./generation-pick";
import { garageModelUnit } from "./garage-model-page.server";
import type { GarageVehicle } from "./garage";
import { vehicleBrandSlug, vehicleModelFamilies } from "./vehicle-catalog";
import { getVehicleBrands, getVehicleModels } from "./vehicle-catalog.server";
import { seriesFitsYear } from "./vehicle-picker";

// A target is checked within this budget; a slower or failed read leaves the visitor where they are.
const targetBudgetMs = 3000;

type Target = { makeSlug: string; modelSlug?: string };

/** The one model page unit of the vehicle's series, or only the make when the family and year span several units (no engine picked). */
async function vehicleTarget(vehicle: GarageVehicle): Promise<Target | null> {
  const resolved = await fitmentVehicle(vehicle);
  if (resolved?.modelId) return garageModelUnit(resolved.modelId);
  const brand = (await getVehicleBrands()).find(item => item.name === vehicle.make);
  const models = brand ? await getVehicleModels(brand.id) : null;
  const family = brand && models ? vehicleModelFamilies(models).find(item => item.name === vehicle.model) : undefined;
  if (!brand || !family) return null;
  const now = new Date().getFullYear(), seriesIds = new Set(family.models.filter(series => seriesFitsYear(series, vehicle.year, now)).map(series => series.id));
  const units = (await getListedModelGroups(brand.id)).filter(unit => unit.models.some(series => seriesIds.has(series.id)));
  if (!units.length) return null;
  const makeSlug = vehicleBrandSlug(brand.name);
  return units.length === 1 ? { makeSlug, modelSlug: units[0].slug } : { makeSlug };
}

/**
 * Where a garage vehicle change made on a category page lands (#1936): the vehicle's model × category page, or the
 * make × category page when its model year spans several model page units; the root category goes to the model (or make)
 * page. Null (stay put) for a page without a category, a target without products, one that is the current page, or a
 * failed read: the choice itself is already saved.
 */
export async function garageLandingPath({ from, vehicle }: { from: string; vehicle: GarageVehicle }): Promise<string | null> {
  const current = from.split(/[?#]/)[0].replace(/\/$/, "");
  const parts = listingPathParts(current);
  if (!parts?.category) return null;
  const target = await vehicleTarget(vehicle);
  if (!target) return null;
  const { makeSlug, modelSlug } = target;
  let path: string;
  if (isRootCategoryListing({ category: parts.category })) path = modelSlug ? modelPath(makeSlug, modelSlug) : makePath(makeSlug);
  else {
    path = listingPath({ makeSlug, modelSlug, categorySlug: parts.category });
    const total = await withinBudget(listingTotal({ category: parts.category, make: makeSlug, model: modelSlug }), targetBudgetMs, 0, error => console.error("Garage landing count could not be read", error));
    if (total <= 0) return null;
  }
  return path === current ? null : path;
}
