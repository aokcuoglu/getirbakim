// The header's vehicle make menu (#1772): a make's model families with their model page units, for the mega panel
// (brand → model → generation cards). Pure: the API builds the payload here, the client view only renders it.
import { readableProductName } from "./product-name";
import { vehicleBrandSlug, vehicleModelFamilies, vehicleModelFamilyKey, type VehicleImage, type VehicleModel } from "./vehicle-catalog";
import { vehicleModelGroupYears, vehicleModelLabels, type VehicleModelGroup } from "./vehicle-model-groups";
import { seriesKind } from "./vehicle-picker";

/** A model page unit: address slug, label ("Clio 4", "Egea (Tipo 356)"), years ("2012–2019") and one photo. */
export type MakeMenuUnit = { slug: string; label: string; years: string; image?: VehicleImage };
/**
 * `section`: the curated popular models, the other passenger models, the families whose every series is commercial, or
 * the classics (every unit ended before 2000), which would otherwise bury the current models under "4", "6", "8"..., or
 * the two-wheelers (every series a motorcycle or scooter, REPXPERT body type: Peugeot Django, Kisbee...).
 */
export type MakeMenuFamily = { key: string; label: string; section: "popular" | "other" | "commercial" | "classic" | "motorcycle"; units: MakeMenuUnit[] };

/**
 * The models people in Türkiye drive most, per make (by make slug, in order), as picker family keys
 * (vehicleModelFamilyKey). A key the catalog does not have is skipped. Edit by hand: no sales data in the catalog.
 */
export const turkeyPopularModels: Record<string, string[]> = {
  fiat: ["tipo", "doblo", "fiorino", "linea", "punto", "500", "panda", "palio", "ducato"],
  renault: ["clio", "megane", "fluence", "thalia", "captur", "kangoo", "talisman", "austral", "duster", "master"],
  volkswagen: ["golf", "passat", "polo", "jetta", "caddy", "transporter", "tiguan", "t-roc", "t-cross"],
  toyota: ["corolla", "c-hr", "yaris", "auris", "rav", "hilux", "proace"],
  hyundai: ["i20", "accent", "i30", "tucson", "bayon", "elantra", "i10", "kona"],
  ford: ["focus", "fiesta", "transit", "tourneo", "puma", "kuga", "ranger", "mondeo", "c-max"],
  dacia: ["duster", "sandero", "logan", "jogger", "dokker", "lodgy"],
  opel: ["astra", "corsa", "insignia", "mokka", "combo", "vectra", "crossland", "grandland", "vivaro"],
  peugeot: ["208", "2008", "308", "3008", "301", "508", "partner", "rifter", "5008", "206", "207"],
  citroen: ["c3", "c4", "c-elysee", "berlingo", "c5", "jumpy", "nemo"],
  audi: ["a3", "a4", "a6", "q3", "q5", "a1", "q2", "a5"],
  bmw: ["3", "5", "1", "x1", "x3", "x5", "2", "4"],
  "mercedes-benz": ["c-class", "e-class", "a-class", "cla", "gla", "glc", "vito", "sprinter"],
  skoda: ["octavia", "superb", "fabia", "kamiq", "karoq", "kodiaq", "scala", "rapid"],
  kia: ["sportage", "ceed", "cee'd", "rio", "picanto", "stonic", "niro", "xceed"],
  volvo: ["xc40", "xc60", "xc90", "s60", "s90", "v40"],
};

const classicBefore = "2000";

/** Family names people in Türkiye use (the units keep their own labels, vehicleModelLabels). */
const familyAliases: Record<string, string> = { "fiat/tipo": "Egea / Tipo", "renault/thalia": "Symbol / Thalia", "hyundai/accent": "Accent / Accent Blue" };

/**
 * The menu's families: popular (curated order), the other passenger families, the commercial ones, the classics and the two-wheelers (A→Z each);
 * each family's units newest first. A unit goes to the family of its first series; `images` is keyed by series id
 * (the newest series with a photo stands for the unit), `motorcycles` holds the two-wheeler series ids.
 */
export function makeMenuFamilies(makeName: string, groups: VehicleModelGroup[], images: ReadonlyMap<string, VehicleImage>,
  motorcycles: ReadonlySet<string> = new Set()): MakeMenuFamily[] {
  const makeSlug = vehicleBrandSlug(makeName);
  const popular = turkeyPopularModels[makeSlug] ?? [];
  const byKey = new Map<string, VehicleModelGroup[]>();
  for (const group of groups) {
    const key = vehicleModelFamilyKey(group.models[0].name);
    byKey.set(key, [...byKey.get(key) ?? [], group]);
  }
  const models: VehicleModel[] = groups.flatMap(group => group.models);
  const families = vehicleModelFamilies(models).filter(family => byKey.has(family.key)).map((family): MakeMenuFamily => {
    const members = byKey.get(family.key)!;
    const classic = members.every(group => group.dateTo !== null && group.dateTo < classicBefore);
    const units = members.sort((a, b) => (b.dateFrom ?? "").localeCompare(a.dateFrom ?? "") || a.slug.localeCompare(b.slug))
      .map(group => {
        const image = [...group.models].reverse().map(series => images.get(series.id)).find(Boolean);
        return { slug: group.slug, label: vehicleModelLabels(makeName, group).model, years: vehicleModelGroupYears(group) ?? "", ...image ? { image } : {} };
      });
    const commercial = family.models.every(series => seriesKind(series.name) === "commercial");
    return { key: family.key, label: familyAliases[`${makeSlug}/${family.key}`] ?? readableProductName(family.label),
      section: popular.includes(family.key) ? "popular" : family.models.every(series => motorcycles.has(series.id)) ? "motorcycle" : classic ? "classic" : commercial ? "commercial" : "other", units };
  });
  const rank = (family: MakeMenuFamily) => family.section === "popular" ? popular.indexOf(family.key) : Infinity;
  const order = { popular: 0, other: 1, commercial: 2, classic: 3, motorcycle: 4 };
  // vehicleModelFamilies is already A→Z; the sort is stable.
  return families.sort((a, b) => order[a.section] - order[b.section] || rank(a) - rank(b));
}
