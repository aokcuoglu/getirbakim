/** One store category's vehicle-fit switches (#1875). */
export type CategoryFitSetting = { categoryId: number; vehicleIndependent: boolean; hideUnverified: boolean };
export type CategoryFitField = "vehicleIndependent" | "hideUnverified";

export type CategoryFitRule = {
  vehicleIndependent: boolean;
  hideUnverified: boolean;
  /** The flagged category (the category itself or an ancestor) the setting comes from; null when off. */
  independentFrom: number | null;
  hideFrom: number | null;
};

/**
 * A flag set on a category applies to it and its descendants (any id of its path); a vehicle-independent category also
 * hides the unverified section. `path` is StoreCategory.path (root first, the category last); empty for no category.
 */
export function categoryFitRule(path: readonly number[], settings: readonly CategoryFitSetting[]): CategoryFitRule {
  const byId = new Map(settings.map(setting => [setting.categoryId, setting]));
  let independentFrom: number | null = null;
  let hideFrom: number | null = null;
  for (const id of path) {
    const setting = byId.get(id);
    if (!setting) continue;
    if (setting.vehicleIndependent && independentFrom === null) independentFrom = id;
    if ((setting.hideUnverified || setting.vehicleIndependent) && hideFrom === null) hideFrom = id;
  }
  return { vehicleIndependent: independentFrom !== null, hideUnverified: hideFrom !== null, independentFrom, hideFrom };
}

export type ListingFitMode = {
  /** The requested `fits` value after the category's rules; "unverified" needs a vehicle and a visible section. */
  fits: "vehicle" | "unverified" | undefined;
  /** The garage vehicle narrows the listing to its fits without being asked. */
  autoFits: boolean;
  /** The "Uyumluluğu doğrulanmamış" section and its link may show. */
  unverifiedSection: boolean;
  /** The "no product fits your vehicle" style notes may show. */
  noFitNote: boolean;
};

export function listingFitMode({ hasVehicle, fits, modelYear, rule }: {
  hasVehicle: boolean; fits: "vehicle" | "unverified" | undefined; modelYear: number; rule: CategoryFitRule;
}): ListingFitMode {
  const unverifiedSection = !rule.hideUnverified;
  const kept = fits === "unverified" && !(hasVehicle && unverifiedSection) ? undefined : fits;
  return {
    fits: kept,
    autoFits: hasVehicle && !kept && !modelYear && !rule.vehicleIndependent,
    unverifiedSection,
    noFitNote: !rule.vehicleIndependent,
  };
}
