// The year-first vehicle picker (#1741): the customer answers what the registration card says (model year, fuel,
// engine size and power, whether the car is a passenger or a commercial one) and the catalog's series, generation and
// type ids are resolved from those answers. Pure and client-safe: the vehicle sheet runs it in the browser, so this file
// must not import vehicle-label, product-name or vehicle-model-groups (scripts/test-vehicle-label.ts).

/** One vehicle type of a model family. `dateFrom` / `dateTo` are "YYYY-MM"; no end means still built. */
export type PickerType = {
  id: string; modelId: string; name: string; fuel: string; cc: number | null; hp: number; kw: number;
  dateFrom: string; dateTo: string | null;
};
export type VehicleKind = "passenger" | "commercial";
/** A TecDoc series of the family. `unit` is its model page unit (generation); `body` REPXPERT's body type when unique. */
export type PickerSeries = {
  id: string; label: string; kind: VehicleKind; body: string | null;
  unit: { slug: string; label: string; years: string | null } | null; dateFrom: string | null;
};
export type PickerLevel = "fuel" | "engine" | "kind" | "unit" | "body" | "version";
export type PickerAnswers = Partial<Record<PickerLevel, string>>;
export type PickerOption = { key: string; label: string; detail?: string; seriesId?: string; typeIds: string[] };
export type PickerQuestion = { level: PickerLevel; title: string; hint?: string; options: PickerOption[] };
export type PickerResult = PickerQuestion | { typeId: string } | null;

const year = (date: string) => Number(date.slice(0, 4));

/**
 * The model years a type can carry. A registration card's model year can run one year past the production years (a car
 * built late in the year is sold as next year's model), so closed types end at `to + 1` and open-ended ones at the
 * year after `now`.
 */
export function modelYearRange(type: Pick<PickerType, "dateFrom" | "dateTo">, now: number) {
  const from = year(type.dateFrom);
  return { from, to: Math.max(from, type.dateTo ? year(type.dateTo) + 1 : now + 1) };
}

export function fitsModelYear(type: Pick<PickerType, "dateFrom" | "dateTo">, modelYear: number, now: number) {
  const { from, to } = modelYearRange(type, now);
  return modelYear >= from && modelYear <= to;
}

/** Every model year at least one type of the family can carry, newest first. */
export function familyYears(types: Pick<PickerType, "dateFrom" | "dateTo">[], now: number) {
  const years = new Set<number>();
  for (const type of types) { const { from, to } = modelYearRange(type, now); for (let value = from; value <= to; value++) years.add(value); }
  return [...years].sort((a, b) => b - a);
}

// --- Year before model (#1759) -------------------------------------------------------------------------------------
// The form asks the model year before the model, so a brand's long series list shrinks to the families built that year.
// Series dates (vehicle_models) are coarser than type dates, so this is a lenient first cut: the engine field then reads
// the family's types with fitsModelYear. A series without a start date cannot be placed in a year and is kept.

type DatedSeries = { dateFrom: string | null; dateTo: string | null };

/** Whether a series can carry the model year, with the type window (closed: to + 1; open: up to next year). */
export function seriesFitsYear(series: DatedSeries, modelYear: number, now: number) {
  if (!series.dateFrom) return true;
  return fitsModelYear({ dateFrom: series.dateFrom, dateTo: series.dateTo }, modelYear, now);
}

/** Every model year a brand's dated series can carry, newest first. */
export function brandYears(series: DatedSeries[], now: number) {
  return familyYears(series.filter((item): item is { dateFrom: string; dateTo: string | null } => Boolean(item.dateFrom)), now);
}

/** The families with a series that can carry the model year, in their given order. */
export function familiesForYear<T extends { models: DatedSeries[] }>(families: T[], modelYear: number, now: number) {
  return families.filter(family => family.models.some(series => seriesFitsYear(series, modelYear, now)));
}

/** Families split into passenger cars and commercial ones (every series a van, bus, chassis…), for two option groups. */
export function splitCommercialFamilies<T extends { models: { name: string }[] }>(families: T[]) {
  const commercial = (family: T) => family.models.length > 0 && family.models.every(series => seriesKind(series.name) === "commercial");
  return { passenger: families.filter(family => !commercial(family)), commercial: families.filter(commercial) };
}

/** The fuel of an engine row key (`fuel|cc|kW`, engineRows). */
export const engineRowFuel = (key: string) => key.split("|")[0];

// --- Series: passenger or commercial, body word -------------------------------------------------------------------

// Words after the family word (outside brackets) that mark a commercial series. Exact words only: Caravan, Vantage and
// Vaneo are not vans.
const commercialWords = new Set(["van", "box", "bus", "platform", "chassis", "pickup", "pick-up", "cargo", "cab", "truck"]);
// Body words as Turkish customers know them; REPXPERT's English body types go through the same table.
const bodyLabels: Record<string, string> = {
  saloon: "Sedan", sedan: "Sedan",
  estate: "Station wagon", variant: "Station wagon", avant: "Station wagon", touring: "Station wagon", tourer: "Station wagon",
  turnier: "Station wagon", break: "Station wagon", kombi: "Station wagon", combi: "Station wagon", grandtour: "Station wagon",
  "t-model": "Station wagon", wagon: "Station wagon",
  convertible: "Cabrio", cabrio: "Cabrio", cabriolet: "Cabrio", roadster: "Cabrio", spider: "Cabrio", spyder: "Cabrio",
  van: "Panelvan", box: "Panelvan", bus: "Minibüs", platform: "Şasi kamyonet", chassis: "Şasi kamyonet", pickup: "Pikap", "pick-up": "Pikap",
  hatchback: "Hatchback", coupe: "Coupe", "coupé": "Coupe", suv: "SUV", mpv: "MPV",
};

/** The series name's words after its family word (GRAND counts with the next one), brackets and slashes left out. */
function nameWords(name: string) {
  const words = name.replace(/\([^)]*\)?/g, " ").split(/[\s/]+/).filter(Boolean);
  return words.slice(words[0]?.toUpperCase() === "GRAND" ? 2 : 1).map(word => word.toLowerCase());
}

export function seriesKind(name: string): VehicleKind {
  return nameWords(name).some(word => commercialWords.has(word)) ? "commercial" : "passenger";
}

/** "Sedan", "Station wagon"... when the series name carries a body word, else null. */
export function seriesBodyWord(name: string): string | null {
  for (const word of nameWords(name)) if (bodyLabels[word]) return bodyLabels[word];
  return null;
}

const withoutCodes = (label: string) => label.replace(/\s*\([^)]*\)?/g, "").replace(/\s+/g, " ").trim();

/** A REPXPERT body type in Turkish when the table knows one of its words ("Saloon" → "Sedan"), else as delivered. */
function repxpertBody(body: string) {
  for (const word of body.toLowerCase().split(/[\s/]+/)) if (bodyLabels[word]) return bodyLabels[word];
  return body;
}

// --- Engines ------------------------------------------------------------------------------------------------------

const fuelWords: Record<string, string> = {
  petrol: "benzin", diesel: "dizel", electric: "elektrik", electro: "elektrik", ethanol: "etanol", mixture: "karışım", hydrogen: "hidrojen",
  "compressed natural gas (cng)": "CNG", "liquified petroleum gas (lpg)": "LPG", gas: "gaz",
};
/** The catalog's fuel name in Turkish with a capital: "Petrol/Electric" → "Benzin / Elektrik". */
export function fuelLabel(fuel: string) {
  const text = fuel.split("/").map(part => fuelWords[part.trim().toLowerCase()] ?? part.trim()).join(" / ");
  return text.charAt(0).toLocaleUpperCase("tr") + text.slice(1);
}

type EngineRow = { key: string; fuel: string; cc: number | null; kw: number; hp: number; types: PickerType[] };

/** Types grouped by exactly `fuel | cc | kW`, smallest engine first. */
function engineGroups(types: PickerType[]): EngineRow[] {
  const groups = new Map<string, EngineRow>();
  for (const type of types) {
    const key = `${type.fuel}|${type.cc ?? ""}|${type.kw}`;
    const row = groups.get(key);
    if (row) row.types.push(type); else groups.set(key, { key, fuel: type.fuel, cc: type.cc, kw: type.kw, hp: type.hp, types: [type] });
  }
  for (const row of groups.values()) {
    const counts = new Map<number, number>();
    for (const type of row.types) counts.set(type.hp, (counts.get(type.hp) ?? 0) + 1);
    row.hp = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  }
  return [...groups.values()].sort((a, b) => (a.cc ?? 0) - (b.cc ?? 0) || a.kw - b.kw || a.fuel.localeCompare(b.fuel));
}

const litres = (cc: number) => (Math.round(cc / 100) / 10).toFixed(1);

/** "1.2 benzin · 96 kW (131 hp)"; without a cubic capacity "Elektrik · 157 kW (213 hp)". */
export function engineRowLabel(row: Pick<EngineRow, "fuel" | "cc" | "kw" | "hp">) {
  const fuel = fuelLabel(row.fuel);
  const power = [row.kw ? `${row.kw} kW` : null, row.hp ? `${row.hp} hp` : null].filter(Boolean);
  const text = power.length === 2 ? `${power[0]} (${power[1]})` : power[0] ?? "";
  return [row.cc ? `${litres(row.cc)} ${fuel.toLocaleLowerCase("tr")}` : fuel, text].filter(Boolean).join(" · ");
}

export function engineRows(types: PickerType[]): PickerOption[] {
  return engineGroups(types).map(row => {
    const names = [...new Set(row.types.map(type => withoutCodes(type.name)).filter(Boolean))].slice(0, 3);
    const detail = [names.join(", "), row.cc ? `${row.cc} cm³` : ""].filter(Boolean).join(" · ");
    return { key: row.key, label: engineRowLabel(row), ...(detail && { detail }), typeIds: row.types.map(type => type.id) };
  });
}

/**
 * "Yalnız: …" for a card of a model-year listing (#1756): the year's engine rows the product fits, in registration
 * language, when it fits some but not all of them. Beyond three rows the labels shorten to size and fuel.
 */
export function engineNote(fittedTypeIds: ReadonlySet<string>, rows: PickerOption[]): string | undefined {
  const fits = rows.filter(row => row.typeIds.some(id => fittedTypeIds.has(id)));
  if (!fits.length || fits.length === rows.length) return undefined;
  const labels = fits.length > 3 ? [...new Set(fits.map(row => row.label.split(" · ")[0]))] : fits.map(row => row.label);
  const more = labels.length - 3;
  return `Yalnız: ${labels.slice(0, 3).join("; ")}${more > 0 ? ` ve ${more} motor daha` : ""}`;
}

// --- Picking one type ---------------------------------------------------------------------------------------------

const rank = (kind: VehicleKind | undefined) => kind === "commercial" ? 1 : 0;
const strictlyContains = (type: PickerType, modelYear: number) => year(type.dateFrom) <= modelYear && (!type.dateTo || modelYear <= year(type.dateTo));

/** The type that stands for a group of types: a passenger one, producing in that very year, the newer, the lowest id. */
export function representative(types: PickerType[], series: PickerSeries[], modelYear: number) {
  const kinds = new Map(series.map(item => [item.id, item.kind]));
  return [...types].sort((a, b) => rank(kinds.get(a.modelId)) - rank(kinds.get(b.modelId))
    || Number(strictlyContains(b, modelYear)) - Number(strictlyContains(a, modelYear))
    || b.dateFrom.localeCompare(a.dateFrom) || Number(a.id) - Number(b.id))[0];
}

/**
 * Types that fit the same products of a category are one choice for the customer (#1741): each group of `groups` (type
 * ids) shrinks to its representative. A type in no group stays.
 */
export function collapseByFitGroups(types: PickerType[], groups: string[][], series: PickerSeries[], modelYear: number) {
  const byId = new Map(types.map(type => [type.id, type]));
  const kept = new Set<string>(), grouped = new Set<string>();
  for (const ids of groups) {
    const members = ids.flatMap(id => byId.get(id) ?? []);
    for (const member of members) grouped.add(member.id);
    if (members.length) kept.add(representative(members, series, modelYear).id);
  }
  return types.filter(type => kept.has(type.id) || !grouped.has(type.id));
}

/** How many types the picker asks the server to group at once. */
export const maxFitTypes = 12;

/** The type ids of a `?fitGroups=` value (1 to `maxFitTypes` positive integer ids, duplicates dropped), or null when it is malformed. */
export function parseFitTypeIds(raw: string): string[] | null {
  const ids = raw.split(",");
  if (ids.length > maxFitTypes || !ids.every(id => /^\d{1,10}$/.test(id) && Number(id) > 0 && Number(id) <= 2147483647)) return null;
  return [...new Set(ids)];
}

/**
 * Types grouped by the products of a category listing they fit: the same non-empty set makes one group. A type fitting
 * none of them has no evidence it equals another and stays alone.
 */
export function groupBySignature(typeIds: number[], fitted: string[][], listed: ReadonlySet<string>): number[][] {
  const groups = new Map<string, number[]>(), alone: number[][] = [];
  typeIds.forEach((typeId, index) => {
    const signature = fitted[index].filter(id => listed.has(id)).sort().join(",");
    if (!signature) { alone.push([typeId]); return; }
    const group = groups.get(signature);
    if (group) group.push(typeId); else groups.set(signature, [typeId]);
  });
  return [...groups.values(), ...alone];
}

const productionDates = (type: Pick<PickerType, "dateFrom" | "dateTo">) =>
  `${type.dateFrom.split("-").reverse().join(".")} – ${type.dateTo ? type.dateTo.split("-").reverse().join(".") : "devam ediyor"}`;

const kindLabels: Record<VehicleKind, string> = { passenger: "Otomobil", commercial: "Ticari (kamyonet / panelvan)" };

const levels: PickerLevel[] = ["fuel", "engine", "kind", "unit", "body", "version"];

function levelOptions(level: PickerLevel, candidates: PickerType[], seriesById: Map<string, PickerSeries>, answers: PickerAnswers): PickerOption[] {
  const group = (key: (type: PickerType) => string) => {
    const groups = new Map<string, PickerType[]>();
    for (const type of candidates) { const k = key(type); const list = groups.get(k); if (list) list.push(type); else groups.set(k, [type]); }
    return groups;
  };
  const ids = (types: PickerType[]) => types.map(type => type.id);
  const seriesOf = (type: PickerType) => seriesById.get(type.modelId);
  if (level === "fuel") return [...group(type => type.fuel)].map(([fuel, types]) => ({ key: fuel, label: fuelLabel(fuel), typeIds: ids(types) }));
  if (level === "engine") return engineRows(candidates.filter(type => answers.fuel === undefined || type.fuel === answers.fuel));
  if (level === "kind") {
    return [...group(type => seriesOf(type)?.kind ?? "passenger")].sort((a, b) => rank(a[0] as VehicleKind) - rank(b[0] as VehicleKind))
      .map(([kind, types]) => ({ key: kind, label: kindLabels[kind as VehicleKind], typeIds: ids(types) }));
  }
  if (level === "unit") {
    const entries = [...group(type => seriesOf(type)?.unit?.slug ?? `s${type.modelId}`)].map(([key, types]) => {
      const first = seriesOf(types[0]);
      const unit = first?.unit;
      return { key, types, unit, seriesId: first?.id, from: types.map(type => type.dateFrom).sort()[0] };
    }).sort((a, b) => a.from.localeCompare(b.from) || a.key.localeCompare(b.key));
    // "Eski / Yeni kasa" only for a generation change: the older one's production ended by the time the newer started
    // (3008 I → II). Two lines built side by side (Transit Custom and Transit, both current) keep their own names.
    const ended = (types: PickerType[]) => types.every(type => type.dateTo) ? types.map(type => type.dateTo!).sort().at(-1)! : null;
    const olderEnd = entries.length === 2 ? ended(entries[0].types) : null;
    const two = olderEnd !== null && year(olderEnd) <= year(entries[1].from) + 1;
    return entries.map(({ key, types, unit, seriesId }, index) => {
      const name = unit?.label ?? withoutCodes(seriesOf(types[0])?.label ?? key);
      const years = unit?.years ?? null;
      const label = two ? `${index === 0 ? "Eski" : "Yeni"} kasa${years ? ` · ${years}` : ""}` : `${name}${years ? ` · ${years}` : ""}`;
      return { key, label, ...(two && { detail: name }), ...(seriesId && { seriesId }), typeIds: ids(types) };
    });
  }
  if (level === "body") {
    const entries = [...group(type => type.modelId)].map(([modelId, types]) => {
      const item = seriesById.get(modelId);
      const full = item?.label ?? modelId;
      return { modelId, types, full, label: (item && (seriesBodyWord(item.label) ?? (item.body && repxpertBody(item.body)))) || withoutCodes(full) || full };
    });
    const shared = (entry: (typeof entries)[number]) => entries.filter(other => other.label === entry.label).length > 1;
    return entries.map(entry => ({
      key: entry.modelId, label: shared(entry) ? `${entry.label} (${withoutCodes(entry.full) || entry.full})` : entry.label,
      // The full catalog name only where the plain label alone cannot tell two series apart.
      ...(shared(entry) && { detail: entry.full }), seriesId: entry.modelId, typeIds: ids(entry.types),
    }));
  }
  return candidates.map(type => ({ key: type.id, label: withoutCodes(type.name) || type.name, detail: productionDates(type), typeIds: [type.id] }));
}

const questions: Record<PickerLevel, { title: string; hint?: string }> = {
  fuel: { title: "Yakıt türü seç" },
  engine: { title: "Motor seç", hint: "Ruhsatında Silindir hacmi ve Motor gücü (kW) yazar." },
  kind: { title: "Aracının cinsini seç", hint: "Ruhsatında Cinsi yazar." },
  unit: { title: "Kasanı seç", hint: "Fotoğraftan aracınla aynı olanı seç." },
  body: { title: "Gövde tipini seç", hint: "Aracının gövde şeklini seç." },
  version: { title: "Versiyonunu seç", hint: "Aynı motor için birden fazla kayıt var; üretim tarihine bak." },
};

/** Applies the model year and each answered level in order; stops at the first level that still needs an answer. */
function walk(types: PickerType[], series: PickerSeries[], answers: PickerAnswers, modelYear: number, now: number) {
  const seriesById = new Map(series.map(item => [item.id, item]));
  let candidates = types.filter(type => fitsModelYear(type, modelYear, now));
  for (const level of levels) {
    const options = levelOptions(level, candidates, seriesById, answers);
    const chosen = answers[level] === undefined ? undefined : options.find(option => option.key === answers[level]);
    if (chosen) { const ids = new Set(chosen.typeIds); candidates = candidates.filter(type => ids.has(type.id)); continue; }
    if (options.length > 1) return { candidates, question: { level, ...questions[level], options } satisfies PickerQuestion };
  }
  return { candidates, question: null };
}

/** The types left after the model year and the answers given (levels without an answer are not applied). */
export function remainingTypes(types: PickerType[], series: PickerSeries[], answers: PickerAnswers, modelYear: number, now: number) {
  return walk(types, series, answers, modelYear, now).candidates;
}

/**
 * What to ask next, or the one vehicle type left: each level (fuel, engine, kind, unit, body, version) is asked only
 * when more than one option remains for the model year, and a level answered already is applied. Null when no type
 * can carry that model year.
 */
export function nextQuestion(types: PickerType[], series: PickerSeries[], answers: PickerAnswers, modelYear: number, now: number): PickerResult {
  const { candidates, question } = walk(types, series, answers, modelYear, now);
  return question ?? (candidates.length ? { typeId: candidates[0].id } : null);
}
