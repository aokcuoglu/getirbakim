import { isFillerWord, isRomanNumeral, normalizeSearchText, vehicleNameQuery, type ParsedSearch } from "@/modules/search/query";
import { makePath, modelPath } from "@/modules/seo/paths";
import { kitSearchIntent } from "./kit-search";
import { readableProductName } from "./product-name";
import { vehicleBrandSlug } from "./vehicle-catalog";
import { vehicleMakeLabel, vehicleModelGroupYears, vehicleModelLabels, type VehicleModelGroup } from "./vehicle-model-groups";

// A search that names only a vehicle ("renault clio 6", "golf 7") leads to that model's parts (#1873): one model unit
// redirects to its page, several generations show a chooser above the unchanged results. Pure: the type-ahead and tests
// import it; the model read is vehicle-only-search.server.ts.

export type VehicleOnlyUnit = { slug: string; label: string; years: string | null; path: string };
export type VehicleOnlyMake = { slug: string; label: string; path: string };
export type VehicleOnlyMatch =
  | { kind: "model"; make: VehicleOnlyMake; unit: VehicleOnlyUnit; redirect: boolean }
  | { kind: "choose"; make: VehicleOnlyMake; family: string; units: VehicleOnlyUnit[]; total: number };

const maxWords = 6;
const maxChoices = 8;

/**
 * The words and parsed vehicle name of a search that may be vehicle-only, null for the ones that cannot be: a code
 * search, no or too many words, a maintenance-kit search (its own block), several years, or nothing but numbers and
 * roman numerals ("6", "vi").
 */
export function vehicleOnlyWords(raw: string, mode: "all" | "code" = "all"): { words: string[]; parsed: ParsedSearch } | null {
  if (mode === "code") return null;
  const words = normalizeSearchText(raw.slice(0, 120)).split(" ").filter(Boolean);
  if (!words.length || words.length > maxWords || kitSearchIntent(raw, mode)) return null;
  const parsed = vehicleNameQuery(raw);
  if (parsed.years.length > 1) return null;
  if (!parsed.terms.some(term => term.required && /[a-z]/.test(term.text) && !isRomanNumeral(term.text))) return null;
  return { words, parsed };
}

const familyKey = (group: VehicleModelGroup) => normalizeSearchText(group.family);
const yearOf = (month: string) => Number(month.slice(0, 4));

/**
 * The last year a unit is built: its end year, or for an open end the year before the same family's next unit that
 * starts four or more years later (the rule of endOf in vehicle-model-groups.ts), so a still-listed older unit does
 * not also answer a year the next generation covers.
 */
function lastYear(group: VehicleModelGroup, groups: VehicleModelGroup[]) {
  if (group.dateTo) return yearOf(group.dateTo);
  if (!group.dateFrom) return 9999;
  const from = yearOf(group.dateFrom);
  const next = groups.filter(other => familyKey(other) === familyKey(group) && other.dateFrom && yearOf(other.dateFrom) >= from + 4)
    .map(other => other.dateFrom!).sort()[0];
  if (!next) return 9999;
  return next.endsWith("-01") ? yearOf(next) - 1 : yearOf(next);
}

/**
 * What a vehicle-only search leads to. `wholeModelIds`: the series whose every type matches the words; `groups` the
 * make's units, `listedSlugs` those that list a product (an unlisted unit's page is a 404). Null when the words name no
 * unit or units of several families.
 */
export function resolveVehicleOnly({ parsed, typedWords, wholeModelIds, groups, listedSlugs, make }: {
  parsed: ParsedSearch; typedWords: number; wholeModelIds: ReadonlySet<string>; groups: VehicleModelGroup[]; listedSlugs: ReadonlySet<string>; make: { name: string };
}): VehicleOnlyMatch | null {
  // A make alone ("renault", "vw") is no model: the make page is its address.
  const makeWords = new Set(normalizeSearchText(make.name).split(" "));
  if (parsed.terms.filter(term => term.required).every(term => term.alternatives.some(alternative => makeWords.has(alternative.value)))) return null;
  let units = groups.filter(group => group.models.some(model => wholeModelIds.has(model.id)));
  // "doblo" names the Doblo family, not also the "Doblo Cargo" or "Doblo Panorama" series that merely start with it.
  const spellings = new Set(parsed.terms.flatMap(term => term.alternatives.map(alternative => alternative.value)));
  const exact = units.filter(group => {
    const words = familyKey(group).split(" ").filter(word => !isFillerWord(word));
    return words.length > 0 && words.every(word => spellings.has(word));
  });
  if (exact.length) units = exact;
  if (parsed.years.length === 1) {
    const [year] = parsed.years;
    const inYear = units.filter(group => (group.dateFrom ? yearOf(group.dateFrom) : 0) <= year && year <= lastYear(group, groups));
    if (inYear.length) units = inYear;
  }
  units = units.filter(group => listedSlugs.has(group.slug));
  if (!units.length || new Set(units.map(familyKey)).size > 1) return null;
  const makeSlug = vehicleBrandSlug(make.name);
  const makeInfo = { slug: makeSlug, label: vehicleMakeLabel(make.name), path: makePath(makeSlug) };
  const unitOf = (group: VehicleModelGroup): VehicleOnlyUnit => ({ slug: group.slug, label: vehicleModelLabels(make.name, group).name,
    years: vehicleModelGroupYears(group), path: modelPath(makeSlug, group.slug) });
  if (units.length === 1) return { kind: "model", make: makeInfo, unit: unitOf(units[0]), redirect: typedWords >= 2 };
  const newest = [...units].sort((a, b) => (b.dateFrom ?? "").localeCompare(a.dateFrom ?? "") || a.slug.localeCompare(b.slug));
  return { kind: "choose", make: makeInfo, family: readableProductName(units[0].family), units: newest.slice(0, maxChoices).map(unitOf), total: units.length };
}
