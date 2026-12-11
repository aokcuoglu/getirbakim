import { parseSearchQuery } from "@/modules/search/query";
import type { CatalogQuery } from "./catalog-query";
import type { FitmentVehicle } from "./fitment-level";
import type { VehicleModelGroup } from "./vehicle-model-groups";

/**
 * What a garage vehicle may do to a listing (#1903). On a model page the vehicle only narrows the list when it is one of
 * that model's series; another model's vehicle (a Doblo on the Clio page) is treated as no vehicle, so the list, its
 * counts, fit lines and oil banner stay the model's. A free-text vehicle (no catalog ids) is never "another model".
 * `fits` (vehicle / unverified, #1867) names the garage vehicle, so it is dropped when there is none to name.
 */
export function listingGarageScope(model: Pick<VehicleModelGroup, "models"> | undefined, resolved: FitmentVehicle | null, requested: CatalogQuery) {
  const otherModel = Boolean(model && resolved?.modelId && !model.models.some(series => series.id === resolved.modelId));
  const typeId = otherModel ? null : resolved?.typeId ?? null;
  const dropFits = requested.fits && (otherModel || (requested.fits === "unverified" && !typeId));
  const params: CatalogQuery = dropFits ? { ...requested, fits: undefined } : requested;
  return { otherModel, typeId, params };
}

/** The vehicle sheet's search for a model page's model; a model name holding a build-year-like number ("2008") would be read as a year filter, so it opens an empty search (#1903). */
export function garageModelQuery(make: string, model: string) {
  const query = `${make} ${model}`;
  return parseSearchQuery(query, { years: true }).years.length ? undefined : query;
}
