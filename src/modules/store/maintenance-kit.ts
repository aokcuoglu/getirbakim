/**
 * Maintenance kit ("Bakım Robotu"): the filter and engine-oil slots a vehicle's service kit is built
 * from, the 3/4/5-piece package presets (which only decide the parts a kit starts with), and the pure helpers the page, the composite image route and
 * the tests share. Slot products themselves come from maintenance-kit.server.ts.
 */
import { specificationValue } from "./catalog-filters";
import { normalizeVehicleSearch } from "./vehicle-catalog";
import { applySpecOverrides, type SpecOverride } from "./product-spec-display";
export type KitSlotKey = "oilFilter" | "airFilter" | "cabinFilter" | "fuelFilter" | "hydraulicFilter" | "engineOil";
export type KitSlot = {
  key: KitSlotKey; name: string;
  /** Upper-case word of the composite image's content line ("HAVA-YAĞ-POLEN"). */
  short: string;
  /** Trodo category the slot's products carry (db/source-categories.sql); engine oil is matched by spec instead. */
  categoryId: number;
  art: "filter" | "oil";
};
export const kitSlots: readonly KitSlot[] = [
  { key: "oilFilter", name: "Yağ filtresi", short: "YAĞ", categoryId: 242, art: "filter" },
  { key: "airFilter", name: "Hava filtresi", short: "HAVA", categoryId: 243, art: "filter" },
  { key: "cabinFilter", name: "Polen filtresi", short: "POLEN", categoryId: 246, art: "filter" },
  { key: "fuelFilter", name: "Yakıt filtresi", short: "YAKIT", categoryId: 244, art: "filter" },
  { key: "hydraulicFilter", name: "Hidrolik filtre", short: "HİDROLİK", categoryId: 245, art: "filter" },
  { key: "engineOil", name: "Motor yağı", short: "MOTOR YAĞI", categoryId: 957, art: "oil" },
];
export const kitSlot = (key: KitSlotKey) => kitSlots.find(slot => slot.key === key)!;
/** Slot keys in kit order, so a selection always lists its pieces the same way. */
/** `keys` in kit order; read once, so a one-shot iterator (a Map's keys) works too. */
export const orderSlotKeys = (keys: Iterable<KitSlotKey>) => { const wanted = new Set(keys); return kitSlots.map(slot => slot.key).filter(key => wanted.has(key)); };

/** The package presets: `?paket=` (a kit search) only decides which slots start switched on; every slot can still be switched on or off. */
export const kitPackages: readonly { size: 3 | 4 | 5; slots: readonly KitSlotKey[]; description: string }[] = [
  { size: 3, slots: ["oilFilter", "airFilter", "cabinFilter"], description: "Yağ, hava ve polen filtresi" },
  { size: 4, slots: ["oilFilter", "airFilter", "cabinFilter", "fuelFilter"], description: "3'lü set + yakıt filtresi" },
  { size: 5, slots: ["oilFilter", "airFilter", "cabinFilter", "fuelFilter", "engineOil"], description: "4'lü set + motor yağı" },
];
/** The slots the builder offers: the filters a shopper picks and engine oil. Hydraulic filters stay in `kitSlots` for the composite image only. */
export const kitBuilderSlotKeys: readonly KitSlotKey[] = ["oilFilter", "airFilter", "cabinFilter", "fuelFilter", "engineOil"];
/**
 * The slots a kit starts with, in kit order: the package's slots when `size` names one, else the four filters (engine oil
 * is added by the shopper). Slots without products are dropped.
 */
export function initialKitSlots(available: Iterable<KitSlotKey>, size?: 3 | 4 | 5): KitSlotKey[] {
  const have = new Set(available);
  const wanted = new Set(kitPackages.find(pack => pack.size === size)?.slots ?? kitPackages[1].slots);
  return orderSlotKeys([...wanted].filter(key => have.has(key) && kitBuilderSlotKeys.includes(key)));
}
/** The slot to open after `current`: the first one not yet confirmed after it, else the first unconfirmed one, else null. */
export function nextKitSlot(active: readonly KitSlotKey[], confirmed: ReadonlySet<KitSlotKey>, current: KitSlotKey): KitSlotKey | null {
  const after = active.slice(active.indexOf(current) + 1).find(key => !confirmed.has(key));
  return after ?? active.find(key => !confirmed.has(key)) ?? null;
}
/** The candidates whose "brand name" contains every word of the query (Turkish-folded); an empty query keeps them all, in order. */
export function filterKitCandidates<T extends { brand: string; name: string }>(candidates: readonly T[], query: string): T[] {
  const terms = normalizeVehicleSearch(query).trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [...candidates];
  return candidates.filter(candidate => { const haystack = normalizeVehicleSearch(`${candidate.brand} ${candidate.name}`); return terms.every(term => haystack.includes(term)); });
}

// Turkish ordinal-count suffixes follow vowel harmony: 2'li, 3'lü, 4'lü, 5'li, 6'lı, 9'lu, 10'lu.
const countSuffix: Record<number, string> = { 1: "li", 2: "li", 3: "lü", 4: "lü", 5: "li", 6: "lı", 7: "li", 8: "li", 9: "lu", 10: "lu" };
/** "3'lü", "5'li": the kit size as the storefront writes it; `upper` for the image headline ("3'LÜ"). */
export function kitCountLabel(count: number, upper = false) {
  const suffix = countSuffix[count] ?? "lı";
  return `${count}'${upper ? suffix.toLocaleUpperCase("tr") : suffix}`;
}
/** "Filtre Seti" while the kit is filters only; with engine oil it is a "Bakım Seti". */
export function kitKindLabel(keys: Iterable<KitSlotKey>) {
  return new Set(keys).has("engineOil") ? "Bakım Seti" : "Filtre Seti";
}
/** The content line under the headline: slot words in kit order ("HAVA-YAĞ-POLEN" keeps the trade's air-oil-cabin order). */
export function kitContentLine(keys: Iterable<KitSlotKey>) {
  const order: KitSlotKey[] = ["airFilter", "oilFilter", "cabinFilter", "fuelFilter", "hydraulicFilter", "engineOil"];
  const selected = new Set(keys);
  return order.filter(key => selected.has(key)).map(key => kitSlot(key).short).join("-");
}
/** "Fiat Tipo 1.4 3'lü Filtre Seti": the kit's name in the cart summary and the share text. */
export function kitName(vehicleName: string | null, keys: Iterable<KitSlotKey>) {
  const count = orderSlotKeys(keys).length;
  return [vehicleName, `${kitCountLabel(count)} ${kitKindLabel(keys)}`].filter(Boolean).join(" ");
}

/** Litres in an engine-oil product name: "4L", "5 LT", "1 Litre", "4 x 1L" (the pack, not the unit), "208 L" drums. */
export function oilPackLitres(name: string): number | null {
  const text = name.toLocaleUpperCase("tr").replace(/İ/g, "I");
  const multi = /(\d+)\s*[X×]\s*(\d+(?:[.,]\d+)?)\s*(?:L|LT|LITRE)\b/.exec(text);
  if (multi) return Number(multi[1]) * Number(multi[2].replace(",", "."));
  const single = /(?<![0-9.,])(\d+(?:[.,]\d+)?)\s*(?:L|LT|LITRE)\b/.exec(text);
  if (!single) return null;
  const litres = Number(single[1].replace(",", "."));
  return litres > 0 && litres <= 1000 ? litres : null;
}
/**
 * The pack size of a listed oil: from its name, or for a plain "motor yağı" title (the supplier's wording: grade and
 * pack below it) from its description. Oils with a descriptive name never read the description.
 */
export function oilPackLitresOf(oil: { name: string; description?: string | null }): number | null {
  const own = oilPackLitres(oil.name);
  if (own !== null || !oil.description) return own;
  if (!/MOTOR\s*YA[GĞ](LAR)?[Iıİ]/i.test(oil.name.toLocaleUpperCase("tr").replace(/İ/g, "I"))) return null;
  // "12X1L TU" in a description is the supplier's box configuration (priced per unit), not a pack size.
  return /\d\s*[X×]\s*\d/i.test(oil.description) ? null : oilPackLitres(oil.description);
}
/** Packs needed to reach the vehicle's oil capacity (one when the pack size is unknown). */
export function oilPackQuantity(capacityLitres: number, packLitres: number | null) {
  if (!packLitres || !(capacityLitres > 0)) return 1;
  return Math.min(99, Math.max(1, Math.ceil(capacityLitres / packLitres - 1e-9)));
}

export const kitImageSize = 1200;
export const maxKitImageItems = 6;
/** Composite image of these products, in this order; the route derives slot names from the products. */
export function kitImageHref(productIds: readonly string[]) {
  return `/api/bakim-seti/gorsel?urun=${productIds.slice(0, maxKitImageItems).join(",")}`;
}
export type KitImageCell = { x: number; y: number; width: number; height: number };
/**
 * Where each product sits on the square image: the headline panel takes the top-left, the first product
 * the space beside it, the rest share the bottom band. Pure, so the same ids always give the same picture.
 */
export function kitImageLayout(count: number, size = kitImageSize): { panel: KitImageCell; cells: KitImageCell[] } {
  const items = Math.max(1, Math.min(maxKitImageItems, count));
  const gap = Math.round(size * 0.02), top = Math.round(size * 0.42);
  const panel = { x: gap, y: gap, width: Math.round(size * 0.46) - gap, height: top - gap };
  const first = { x: panel.x + panel.width + gap, y: gap, width: size - panel.width - 3 * gap, height: top - gap };
  // The bottom keeps room for the footer line.
  const bottom = 2 * gap;
  if (items === 1) return { panel, cells: [{ x: first.x, y: gap, width: first.width, height: size - gap - bottom }] };
  const rest = items - 1, bandY = top + gap, bandHeight = size - bandY - bottom;
  const cellWidth = Math.floor((size - gap * (rest + 1)) / rest);
  const cells = Array.from({ length: rest }, (_, index) => ({ x: gap + index * (cellWidth + gap), y: bandY, width: cellWidth, height: bandHeight }));
  return { panel, cells: [first, ...cells] };
}

export type KitTier = "economy" | "choice" | "premium";
/** The recommendation tiers of a slot; `brandClass` is the "Brand class" specification value that places a product in it. */
export const kitTiers: readonly { key: KitTier; label: string; brandClass: string }[] = [
  { key: "economy", label: "Ekonomik", brandClass: "Budget" },
  { key: "choice", label: "Ustaların Tercihi", brandClass: "Price/Performance" },
  { key: "premium", label: "Premium", brandClass: "Premium" },
];
/**
 * The "Brand class" a kit product is ranked by (#1662), first that applies: the admin's override or the product's own
 * class (an override that hides the key drops the own class only), the master brand's curated tier, the brand's majority
 * class among its classed products.
 */
export function resolveKitBrandClass(source: { own: string | null; overrides: SpecOverride[]; curated: string | null; majority: string | null }): string | null {
  const value = applySpecOverrides(source.own ? [["Brand class", source.own]] : [], source.overrides).find(([key]) => key === "Brand class")?.[1];
  // A value that is no tier's class (an odd own value, an admin's free text) places nothing: the brand-level steps apply.
  const product = kitTiers.some(tier => tier.brandClass === value) ? value : undefined;
  return product ?? source.curated ?? source.majority ?? null;
}
/** The tier a REPXPERT brand class belongs to, or undefined for a missing or unknown class. */
const tierOfBrandClass = (brandClass: string | null) => kitTiers.find(tier => tier.brandClass === brandClass)?.key;
/**
 * "Marka sınıfı: …" note for a tier card whose product's brand class belongs to another tier (e.g. a Budget brand on
 * "Ustaların Tercihi" when only Budget brands sit between Ekonomik and Premium); null when it matches or is unknown.
 */
export function kitBrandClassNote(tier: KitTier, brandClass: string | null): string | null {
  const own = tierOfBrandClass(brandClass);
  return brandClass && own && own !== tier ? `Marka sınıfı: ${specificationValue(brandClass)}` : null;
}
type TierCandidate = { id: string; brand: string; priceKurus: number; packsNeeded: number; maxQuantity: number; brandClass: string | null };

/**
 * One product per tier, in tier order, always price-consistent (economy ≤ choice ≤ premium by set cost: price × the packs
 * the vehicle needs). The cheapest product of each brand competes; the brand class only guards the labels: a Budget brand
 * is never "Premium", and "Price/Performance" and "Premium" brands are preferred for their tiers.
 */
export function kitTierPicks<T extends TierCandidate>(candidates: readonly T[]): { tier: KitTier; candidate: T }[] {
  const cost = (candidate: T) => candidate.priceKurus * candidate.packsNeeded;
  // Products that cannot cover the vehicle's capacity from stock are left out while any product can.
  const covering = candidates.filter(candidate => candidate.maxQuantity >= candidate.packsNeeded);
  const sorted = [...covering.length ? covering : candidates].sort((a, b) => cost(a) - cost(b));
  const reps = sorted.filter((candidate, index) => sorted.findIndex(other => other.brand === candidate.brand) === index);
  const n = reps.length;
  const is = (candidate: T, brandClass: string) => candidate.brandClass === brandClass;
  const result: { tier: KitTier; candidate: T }[] = [];
  if (!n) return result;
  result.push({ tier: "economy", candidate: reps[0] });
  if (n === 1) return result;
  if (n === 2) return [...result, { tier: is(reps[1], "Budget") ? "choice" : "premium", candidate: reps[1] }];
  // Premium sits at index 2 or later when it can, so a choice product fits between it and the cheapest one.
  const dearest = (from: number, accept: (candidate: T) => boolean) => { for (let index = n - 1; index >= from; index--) if (accept(reps[index])) return index; return -1; };
  const notBudget = (candidate: T) => !is(candidate, "Budget");
  let premiumIndex = dearest(Math.max(2, Math.floor(n / 2)), candidate => is(candidate, "Premium"));
  if (premiumIndex < 0) premiumIndex = dearest(2, notBudget);
  if (premiumIndex < 0) premiumIndex = dearest(1, notBudget);
  const between = reps.slice(1, premiumIndex < 0 ? n : premiumIndex);
  const preferred = [between.filter(candidate => is(candidate, "Price/Performance")), between.filter(candidate => !is(candidate, "Budget")), between].find(set => set.length) ?? [];
  const choice = preferred.length ? (preferred === between || !is(preferred[0], "Price/Performance") ? preferred[Math.floor((preferred.length - 1) / 2)] : preferred[0]) : null;
  if (choice) result.push({ tier: "choice", candidate: choice });
  if (premiumIndex >= 0) result.push({ tier: "premium", candidate: reps[premiumIndex] });
  return result;
}
/** What a slot starts with: the "Ustaların Tercihi" pick, else the first tier present. */
export function kitDefaultCandidateId(picks: readonly { tier: KitTier; candidate: { id: string } }[]): string | null {
  return (picks.find(pick => pick.tier === "choice") ?? picks[0])?.candidate.id ?? null;
}

export type KitPageState = "ready" | "engine" | "stale" | "noParts" | "none";
/**
 * What /bakim-robotu shows for the garage vehicle: the builder when its type has parts; the engine question for a model-only
 * vehicle the catalog still knows (`hasEngineRef`); a request to pick again for a vehicle without a usable catalog type
 * (free text, a removed type or a model the catalog cannot place); "noParts" for a type with nothing to list; "none" without a vehicle.
 */
export function kitPageState(input: { hasVehicle: boolean; typeId: string | null; hasParts: boolean; hasEngineRef: boolean }): KitPageState {
  if (input.typeId) return input.hasParts ? "ready" : "noParts";
  if (input.hasEngineRef) return "engine";
  return input.hasVehicle ? "stale" : "none";
}
