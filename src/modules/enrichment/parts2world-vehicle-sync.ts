// parts2world vehicle tree (manufacturers → models → modifications) against our TecDoc CSV catalog (#1508, slice of #1507).
// Pure: no network, no database, no file system. The CSV files are the source of truth; this module decides what a source
// answer adds or changes, and rewrites the CSV text so that unchanged lines stay byte-identical.
import { z } from "zod";
import { brandDisplayName, vehicleFuelNames, vehicleSearchText, type VehicleTree } from "../store/vehicle-catalog-import";

// ---- Source answer shapes. One place to adjust when the source changes. ----
const looseNumber = z.union([z.number(), z.string().trim().min(1).transform(Number)]).nullish();
const id = z.coerce.number().int().positive();
const name = z.string().trim().min(1);
// "2012-10" or a longer date string starting with it ("2012-10-01") → "2012-10"; anything else stays for the month check.
const month = z.union([z.string(), z.number()]).nullish().transform(value => {
  const text = value == null ? "" : String(value).trim();
  return text.match(/^(\d{4}-\d{2})(?!\d)/)?.[1] ?? text;
});
const envelope = <T extends z.ZodType>(row: T) => z.object({ data: z.array(row) });

export const manufacturersAnswer = envelope(z.object({ id, name }));
export const modelsAnswer = envelope(z.object({ id, name, datefrom: month, dateto: month }));
export const modificationsAnswer = envelope(z.object({
  id, name, cc: looseNumber, fuelType: z.string().trim().nullish().transform(value => value ?? ""), hp: looseNumber, kwt: looseNumber,
  yearOfConstrFrom: month, yearOfConstrTo: month,
}));

export type SourceModelRow = z.output<typeof modelsAnswer>["data"][number];
export type SourceModificationRow = z.output<typeof modificationsAnswer>["data"][number];

// ---- Source tree ----
export type SkipReason = "unmapped_fuel" | "invalid_power" | "missing_start" | "invalid_month";
type Brand = VehicleTree["brands"][number];
type Model = VehicleTree["models"][number];
type VehicleType = VehicleTree["vehicles"][number];
export type SourceType = Omit<VehicleType, "fuel_name" | "search_text">;
export type SkippedType = { id: number; model_id: number; name: string; reason: SkipReason };
export type SourceTree = {
  brands: { id: number; name: string }[];
  models: Model[];
  types: SourceType[];
  skipped: SkippedType[];
  ignoredModelDates: number[];
  incomplete: string[];
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const positiveInteger = (value: number | null | undefined): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function sourceType(row: SourceModificationRow, modelId: number): SourceType | { skip: SkipReason } {
  if (!vehicleFuelNames[row.fuelType]) return { skip: "unmapped_fuel" };
  if (!positiveInteger(row.hp) || !positiveInteger(row.kwt)) return { skip: "invalid_power" };
  if (!row.yearOfConstrFrom) return { skip: "missing_start" };
  const from = row.yearOfConstrFrom, to = row.yearOfConstrTo || null;
  if (!MONTH.test(from) || (to !== null && (!MONTH.test(to) || to < from))) return { skip: "invalid_month" };
  return { id: row.id, model_id: modelId, name: row.name, cc: positiveInteger(row.cc) ? row.cc : null, fuel_type: row.fuelType,
    hp: row.hp, kwt: row.kwt, year_of_constr_from: `${from}-01`, year_of_constr_to: to ? `${to}-01` : null };
}

/** Models are never skipped: a malformed or inverted date range only drops the dates (ours stay), `datesIgnored` says so. */
export function sourceModel(row: SourceModelRow, brandId: number): { model: Model; datesIgnored: boolean } {
  const from = row.datefrom || null, to = row.dateto || null;
  const valid = (from === null || MONTH.test(from)) && (to === null || MONTH.test(to)) && !(from !== null && to !== null && to < from);
  return { model: { id: row.id, brand_id: brandId, name: row.name, date_from: valid && from ? `${from}-01` : null, date_to: valid && to ? `${to}-01` : null },
    datesIgnored: !valid };
}

export const modificationKey = (brandId: number, modelId: number) => `${brandId}/${modelId}`;

export type SourceAnswers = {
  manufacturers: unknown;
  /** manufacturer id → models answer (null = not found at the source). */
  models: Map<number, unknown | null>;
  /** `${manufacturer id}/${model id}` → modifications answer (null = not found). */
  modifications: Map<string, unknown | null>;
  /** Paths that could not be fetched (`models/<manu>`, `modifications/<manu>/<model>`). */
  incomplete?: string[];
};

function parse<T extends z.ZodType>(schema: T, value: unknown, where: string): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(`parts2world ${where}: unexpected answer shape at ${[where, ...(issue?.path ?? [])].join(".")}: ${issue?.message}`);
  }
  return result.data;
}

export function buildSourceTree(answers: SourceAnswers): SourceTree {
  const tree: SourceTree = { brands: [], models: [], types: [], skipped: [], ignoredModelDates: [], incomplete: [...(answers.incomplete ?? [])] };
  const seenModels = new Set<number>(), seenTypes = new Set<number>();
  for (const brand of parse(manufacturersAnswer, answers.manufacturers, "manufacturers").data) {
    if (tree.brands.some(existing => existing.id === brand.id)) continue;
    tree.brands.push(brand);
    const modelsAnswerRaw = answers.models.get(brand.id);
    if (modelsAnswerRaw == null) continue;
    for (const row of parse(modelsAnswer, modelsAnswerRaw, `models/${brand.id}`).data) {
      if (seenModels.has(row.id)) continue;
      seenModels.add(row.id);
      const { model, datesIgnored } = sourceModel(row, brand.id);
      tree.models.push(model);
      if (datesIgnored) tree.ignoredModelDates.push(model.id);
      const modsRaw = answers.modifications.get(modificationKey(brand.id, model.id));
      if (modsRaw == null) continue;
      for (const mod of parse(modificationsAnswer, modsRaw, `modifications/${brand.id}/${model.id}`).data) {
        if (seenTypes.has(mod.id)) continue;
        seenTypes.add(mod.id);
        const type = sourceType(mod, model.id);
        if ("skip" in type) tree.skipped.push({ id: mod.id, model_id: model.id, name: mod.name, reason: type.skip });
        else tree.types.push(type);
      }
    }
  }
  return tree;
}

// ---- Diff ----
export type TypeUpdate = { row: VehicleType; searchTextOnly: boolean };
export type VehicleDiff = {
  brands: { insert: Brand[] };
  /** Existing brand names are never updated (they feed public URLs); a differing source name is only reported. */
  brandNameDiffers: { id: number; ours: string; source: string }[];
  models: { insert: Model[]; update: Model[] };
  types: { insert: VehicleType[]; update: TypeUpdate[] };
  updatedFields: { models: Record<string, number>; types: Record<string, number> };
  /** Source had no value (null) where ours has one: ours is kept. */
  keptOurs: Record<string, number>;
  skipped: SkippedType[];
  missingAtSource: { brands: number[]; models: number[]; types: number[] };
  ignoredModelDates: number[];
};

const bump = (counter: Record<string, number>, field: string) => { counter[field] = (counter[field] ?? 0) + 1; };

export function diffVehicleTree(current: VehicleTree, source: SourceTree): VehicleDiff {
  const diff: VehicleDiff = {
    brands: { insert: [] }, brandNameDiffers: [], models: { insert: [], update: [] }, types: { insert: [], update: [] },
    updatedFields: { models: {}, types: {} }, keptOurs: {}, skipped: source.skipped,
    missingAtSource: { brands: [], models: [], types: [] }, ignoredModelDates: source.ignoredModelDates,
  };
  const brandById = new Map(current.brands.map(brand => [brand.id, brand]));
  const modelById = new Map(current.models.map(model => [model.id, model]));
  const typeById = new Map(current.vehicles.map(type => [type.id, type]));

  for (const brand of source.brands) {
    const ours = brandById.get(brand.id);
    if (!ours) {
      const row = { id: brand.id, name: brand.name, display_name: brandDisplayName(brand.name) };
      diff.brands.insert.push(row);
      brandById.set(row.id, row);
    } else if (ours.name !== brand.name) diff.brandNameDiffers.push({ id: brand.id, ours: ours.name, source: brand.name });
  }

  const mergedModels = new Map(modelById);
  const renamed = new Set<number>();
  for (const model of source.models) {
    const ours = modelById.get(model.id);
    if (!ours) { diff.models.insert.push(model); mergedModels.set(model.id, model); continue; }
    const merged = { ...ours };
    let changed = false;
    for (const field of ["name", "date_from", "date_to"] as const) {
      if (model[field] === null && ours[field] !== null) { bump(diff.keptOurs, `models.${field}`); continue; }
      if (model[field] !== ours[field]) { (merged[field] as string | null) = model[field]; bump(diff.updatedFields.models, field); changed = true; }
    }
    if (changed) { diff.models.update.push(merged); mergedModels.set(model.id, merged); }
    if (merged.name !== ours.name) renamed.add(model.id);
  }

  const searchText = (type: Omit<VehicleType, "search_text">) => {
    const model = mergedModels.get(type.model_id), brand = model && brandById.get(model.brand_id);
    if (!model || !brand) throw new Error(`Broken relationship for vehicle type ${type.id}`);
    return vehicleSearchText(brand, model.name, type);
  };
  const touched = new Set<number>();
  for (const type of source.types) {
    const fuel_name = vehicleFuelNames[type.fuel_type];
    const ours = typeById.get(type.id);
    if (!ours) {
      diff.types.insert.push({ ...type, fuel_name, search_text: searchText({ ...type, fuel_name }) });
      continue;
    }
    const merged: Omit<VehicleType, "search_text"> = { ...ours, fuel_name };
    let changed = false;
    for (const field of ["name", "cc", "fuel_type", "hp", "kwt", "year_of_constr_from", "year_of_constr_to", "model_id"] as const) {
      if (type[field] === null && ours[field] !== null) { bump(diff.keptOurs, `types.${field}`); continue; }
      if (type[field] !== ours[field]) { (merged[field] as string | number | null) = type[field]; bump(diff.updatedFields.types, field); changed = true; }
    }
    if (changed) {
      diff.types.update.push({ row: { ...merged, search_text: searchText(merged) }, searchTextOnly: false });
      touched.add(type.id);
    }
  }
  // Types of a renamed model carry the model name in their search text.
  for (const type of current.vehicles) {
    if (touched.has(type.id) || !renamed.has(type.model_id)) continue;
    const search_text = searchText(type);
    if (search_text !== type.search_text) diff.types.update.push({ row: { ...type, search_text }, searchTextOnly: true });
  }

  // Gaps: what we have and the source (as far as it was fetched) does not.
  const sourceBrands = new Set(source.brands.map(brand => brand.id));
  const sourceModels = new Set(source.models.map(model => model.id));
  const sourceTypes = new Set([...source.types.map(type => type.id), ...source.skipped.map(type => type.id)]);
  const incomplete = new Set(source.incomplete);
  diff.missingAtSource.brands = current.brands.filter(brand => !sourceBrands.has(brand.id)).map(brand => brand.id);
  diff.missingAtSource.models = current.models.filter(model => !sourceModels.has(model.id) && !incomplete.has(`models/${model.brand_id}`)).map(model => model.id);
  diff.missingAtSource.types = current.vehicles.filter(type => {
    const brandId = modelById.get(type.model_id)?.brand_id;
    return !sourceTypes.has(type.id) && !incomplete.has(`models/${brandId}`) && !incomplete.has(`modifications/${brandId}/${type.model_id}`);
  }).map(type => type.id);
  return diff;
}

const replaceById = <T extends { id: number }>(rows: T[], updates: Map<number, T>) => rows.map(row => updates.get(row.id) ?? row);

/** The tree after the diff: current order preserved, inserts appended. */
export function applyVehicleDiff(current: VehicleTree, diff: VehicleDiff): VehicleTree {
  return {
    brands: [...current.brands, ...diff.brands.insert],
    models: [...replaceById(current.models, new Map(diff.models.update.map(row => [row.id, row]))), ...diff.models.insert],
    vehicles: [...replaceById(current.vehicles, new Map(diff.types.update.map(({ row }) => [row.id, row]))), ...diff.types.insert],
  };
}

export const isEmptyDiff = (diff: VehicleDiff) => !diff.brands.insert.length && !diff.models.insert.length && !diff.models.update.length
  && !diff.types.insert.length && !diff.types.update.length;

// ---- CSV ----
export type CsvValue = number | string | null;
export const vehicleCsvHeaders = {
  brands: ["id", "name"],
  models: ["id", "name", "date_from", "date_to", "brand_id"],
  types: ["id", "name", "cc", "fuel_type", "hp", "kwt", "year_of_constr_from", "year_of_constr_to", "model_id"],
} as const;

const csvMonth = (value: string | null) => value && value.slice(0, 7);

/** Rows to write into the CSV files (inserts first, then updates), in header order; search-text-only rows are not CSV data. */
export function csvChanges(diff: VehicleDiff): { brands: CsvValue[][]; models: CsvValue[][]; types: CsvValue[][] } {
  return {
    brands: diff.brands.insert.map(brand => [brand.id, brand.name]),
    models: [...diff.models.insert, ...diff.models.update].map(model => [model.id, model.name, csvMonth(model.date_from), csvMonth(model.date_to), model.brand_id]),
    types: [...diff.types.insert, ...diff.types.update.filter(update => !update.searchTextOnly).map(update => update.row)].map(type => [type.id, type.name,
      type.cc, type.fuel_type, type.hp, type.kwt, csvMonth(type.year_of_constr_from), csvMonth(type.year_of_constr_to), type.model_id]),
  };
}

function csvField(value: CsvValue): string {
  if (value === null) return "";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Invalid CSV number: ${value}`);
    return String(value);
  }
  if (/[\r\n]/.test(value)) throw new Error("A newline inside a CSV value is not supported");
  return `"${value.replaceAll('"', '""')}"`;
}

/**
 * Applies changed rows to the raw CSV text without reformatting anything else: lines of unchanged ids stay byte-identical,
 * changed ids are rewritten in place, new ids are appended. Refuses text it cannot keep intact (CR, unbalanced quotes,
 * other header).
 */
export function mergeCsv(rawText: string, header: readonly string[], changedRows: CsvValue[][]): string {
  if (rawText.includes("\r")) throw new Error("CSV has CR characters; only LF files are supported");
  const lines = (rawText.endsWith("\n") ? rawText.slice(0, -1) : rawText).split("\n");
  const first = lines[0] ?? "";
  if (first.split(",").map(cell => cell.replace(/^"|"$/g, "")).join(",") !== header.join(",")) throw new Error(`CSV header mismatch: ${first}`);
  const index = new Map<number, number>();
  lines.forEach((line, position) => {
    if ((line.match(/"/g)?.length ?? 0) % 2) throw new Error(`CSV line ${position + 1} has an odd number of quotes`);
    if (position === 0) return;
    const match = /^"?(\d+)"?,/.exec(line);
    if (!match) throw new Error(`CSV line ${position + 1} has no leading id`);
    const rowId = Number(match[1]);
    if (index.has(rowId)) throw new Error(`Duplicate id ${rowId} in CSV`);
    index.set(rowId, position);
  });
  const seen = new Set<number>();
  const appended: string[] = [];
  for (const row of changedRows) {
    const rowId = row[0];
    if (typeof rowId !== "number" || !Number.isSafeInteger(rowId) || rowId <= 0) throw new Error("Changed CSV row needs a positive numeric id first");
    if (row.length !== header.length) throw new Error(`Changed row ${rowId} has ${row.length} values, expected ${header.length}`);
    if (seen.has(rowId)) throw new Error(`Duplicate id ${rowId} in changed rows`);
    seen.add(rowId);
    const line = row.map(csvField).join(",");
    const position = index.get(rowId);
    if (position === undefined) appended.push(line); else lines[position] = line;
  }
  return `${[...lines, ...appended].join("\n")}\n`;
}
