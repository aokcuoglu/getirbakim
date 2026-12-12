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

/**
 * The categories a mixed listing (#1905) shows whatever the garage vehicle: every category of the tree with a
 * vehicle-independent flag on itself or an ancestor (flagged subtrees, expanded to descendants). With `selectedId` only
 * the part inside the selected category counts: its whole subtree when it or an ancestor is flagged, else its flagged
 * descendants' subtrees. Sorted ids; empty when nothing is flagged (the listing is then exactly the fit-only one).
 */
export function independentCategoryIds(settings: readonly CategoryFitSetting[], categories: readonly { id: number; path: readonly number[] }[], selectedId?: number): number[] {
  const flagged = new Set(settings.filter(setting => setting.vehicleIndependent).map(setting => setting.categoryId));
  if (!flagged.size) return [];
  return categories
    .filter(category => (selectedId === undefined || category.path.includes(selectedId)) && category.path.some(id => flagged.has(id)))
    .map(category => category.id)
    .sort((a, b) => a - b);
}

/** Whether a listing of the category (or the whole tree without `selectedId`) mixes in vehicle-independent products. */
export function listsIndependent(settings: readonly CategoryFitSetting[], categories: readonly { id: number; path: readonly number[] }[], selectedId?: number): boolean {
  return independentCategoryIds(settings, categories, selectedId).length > 0;
}
