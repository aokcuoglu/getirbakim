// parts2world vehicle tree (manufacturers → models → modifications) against our TecDoc CSV catalog (#1508, slice of #1507).
// Pure: no network, no database, no file system. The CSV files are the source of truth; this module decides what a source
// answer adds or changes, and rewrites the CSV text so that unchanged lines stay byte-identical.
import { z } from "zod";
import { brandDisplayName, vehicleFuelNames, vehicleSearchText, type VehicleTree } from "../store/vehicle-catalog-import";

// ---- Source answer shapes. One place to adjust when the source changes. ----
// Only the envelope ({data:[…]}) is strict. Rows are read leniently: a malformed row is skipped and reported, it never aborts the run.
const looseNumber = z.union([z.number(), z.string()]).nullish().transform(value => {
  if (value == null) return null;
  const number = typeof value === "number" ? value : value.trim() === "" ? Number.NaN : Number(value);
  return Number.isFinite(number) ? number : null;
});
const text = z.union([z.string(), z.number()]).nullish().transform(value => (value == null ? "" : String(value).trim()));
// "2012-10" or a longer date string starting with it ("2012-10-01") → "2012-10"; anything else stays for the month check.
const month = text.transform(value => value.match(/^(\d{4}-\d{2})(?!\d)/)?.[1] ?? value);

export const manufacturerRow = z.object({ id: looseNumber, name: text });
export const modelRow = z.object({ id: looseNumber, name: text, datefrom: month, dateto: month });
export const modificationRow = z.object({
  id: looseNumber, name: text, cc: looseNumber, fuelType: text, hp: looseNumber, kwt: looseNumber, yearOfConstrFrom: month, yearOfConstrTo: month,
});
const envelope = z.object({ data: z.array(z.unknown()) });

export type SourceManufacturerRow = z.output<typeof manufacturerRow>;
export type SourceModificationRow = z.output<typeof modificationRow>;
/** A model row whose id and name were checked. */
export type SourceModelRow = { id: number; name: string; datefrom: string; dateto: string };

/** Rows of an answer; `invalid` holds the indexes of entries that are not objects. Throws naming `where` when the envelope is missing. */
export function answerRows<T extends z.ZodType>(schema: T, answer: unknown, where: string): { rows: z.output<T>[]; invalid: number[] } {
  const parsed = envelope.safeParse(answer);
  if (!parsed.success) throw new Error(`parts2world ${where}: unexpected answer, {"data":[…]} expected`);
  const rows: z.output<T>[] = [], invalid: number[] = [];
  parsed.data.data.forEach((entry, index) => {
    const result = schema.safeParse(entry);
    if (result.success) rows.push(result.data); else invalid.push(index);
  });
  return { rows, invalid };
}

// ---- Source tree ----
export type SkipReason = "unmapped_fuel" | "invalid_power" | "missing_start" | "invalid_month" | "invalid_row";
type Brand = VehicleTree["brands"][number];
type Model = VehicleTree["models"][number];
type VehicleType = VehicleTree["vehicles"][number];
export type SourceType = Omit<VehicleType, "fuel_name" | "search_text">;
export type SkippedType = { id: number | null; model_id: number; name: string; reason: SkipReason };
/** A manufacturer or model row left out because its id or name is unusable (`where`: "manufacturers" or "models/<manu>"). */
export type InvalidRow = { where: string; index: number | null; id: number | null };
export type DuplicateIds = { brands: number[]; models: number[]; types: number[] };
export type SourceTree = {
  brands: { id: number; name: string }[];
  models: Model[];
  types: SourceType[];
  skipped: SkippedType[];
  ignoredModelDates: number[];
  incomplete: string[];
  invalidRows: InvalidRow[];
  duplicateIds: DuplicateIds;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const positiveInteger = (value: number | null | undefined): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

export function sourceType(row: SourceModificationRow, modelId: number): SourceType | { skip: SkipReason } {
  if (!positiveInteger(row.id) || !row.name) return { skip: "invalid_row" };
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

/** Usable manufacturer ids of an answer (the fetch walks these). */
export function manufacturerIds(answer: unknown): number[] {
  return [...new Set(answerRows(manufacturerRow, answer, "manufacturers").rows.filter(row => positiveInteger(row.id) && row.name).map(row => row.id as number))];
}
/** Usable model ids of a models answer. */
export function modelIds(answer: unknown, where: string): number[] {
  return [...new Set(answerRows(modelRow, answer, where).rows.filter(row => positiveInteger(row.id) && row.name).map(row => row.id as number))];
}

export type SourceAnswers = {
  manufacturers: unknown;
  /** manufacturer id → models answer (null = not found at the source). */
  models: Map<number, unknown | null>;
  /** `${manufacturer id}/${model id}` → modifications answer (null = not found). */
  modifications: Map<string, unknown | null>;
  /** Paths that could not be fetched (`models/<manu>`, `modifications/<manu>/<model>`). */
  incomplete?: string[];
};

export function buildSourceTree(answers: SourceAnswers): SourceTree {
  const tree: SourceTree = { brands: [], models: [], types: [], skipped: [], ignoredModelDates: [], incomplete: [...(answers.incomplete ?? [])],
    invalidRows: [], duplicateIds: { brands: [], models: [], types: [] } };
  const seenBrands = new Set<number>(), seenModels = new Set<number>(), seenTypes = new Set<number>();
  const manufacturers = answerRows(manufacturerRow, answers.manufacturers, "manufacturers");
  for (const index of manufacturers.invalid) tree.invalidRows.push({ where: "manufacturers", index, id: null });
  for (const brand of manufacturers.rows) {
    if (!positiveInteger(brand.id) || !brand.name) { tree.invalidRows.push({ where: "manufacturers", index: null, id: brand.id }); continue; }
    if (seenBrands.has(brand.id)) { tree.duplicateIds.brands.push(brand.id); continue; }
    seenBrands.add(brand.id);
    tree.brands.push({ id: brand.id, name: brand.name });
    const modelsRaw = answers.models.get(brand.id);
    if (modelsRaw == null) continue;
    const where = `models/${brand.id}`;
    const models = answerRows(modelRow, modelsRaw, where);
    for (const index of models.invalid) tree.invalidRows.push({ where, index, id: null });
    for (const row of models.rows) {
      if (!positiveInteger(row.id) || !row.name) { tree.invalidRows.push({ where, index: null, id: row.id }); continue; }
      if (seenModels.has(row.id)) { tree.duplicateIds.models.push(row.id); continue; }
      seenModels.add(row.id);
      const { model, datesIgnored } = sourceModel({ id: row.id, name: row.name, datefrom: row.datefrom, dateto: row.dateto }, brand.id);
      tree.models.push(model);
      if (datesIgnored) tree.ignoredModelDates.push(model.id);
      const modsRaw = answers.modifications.get(modificationKey(brand.id, model.id));
      if (modsRaw == null) continue;
      const modsWhere = `modifications/${brand.id}/${model.id}`;
      const mods = answerRows(modificationRow, modsRaw, modsWhere);
      for (const index of mods.invalid) tree.skipped.push({ id: null, model_id: model.id, name: `#${index}`, reason: "invalid_row" });
      for (const mod of mods.rows) {
        if (positiveInteger(mod.id)) {
          if (seenTypes.has(mod.id)) { tree.duplicateIds.types.push(mod.id); continue; }
          seenTypes.add(mod.id);
        }
        const type = sourceType(mod, model.id);
        if ("skip" in type) tree.skipped.push({ id: positiveInteger(mod.id) ? mod.id : null, model_id: model.id, name: mod.name, reason: type.skip });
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
  /** An existing model the source lists under another brand: not updated, only reported. */
  modelBrandDiffers: { id: number; ours: number; source: number }[];
  models: { insert: Model[]; update: Model[] };
  types: { insert: VehicleType[]; update: TypeUpdate[] };
  updatedFields: { models: Record<string, number>; types: Record<string, number> };
  /** Source had no value (null) where ours has one: ours is kept. */
  keptOurs: Record<string, number>;
  /** Rows whose merged date range would be inverted (source one end + our other end): both dates stay ours. */
  rangeConflicts: { models: number[]; types: number[] };
  skipped: SkippedType[];
  missingAtSource: { brands: number[]; models: number[]; types: number[] };
  ignoredModelDates: number[];
  invalidRows: InvalidRow[];
  duplicateIds: DuplicateIds;
};

const bump = (counter: Record<string, number>, field: string, by = 1) => { counter[field] = (counter[field] ?? 0) + by; };

/**
 * Field-wise merge of a source row into ours: a null source never overwrites, a changed value is taken. When the merged
 * range ends before it starts, both range ends stay ours (conflict).
 */
function mergeFields<T extends object>(ours: T, source: T, fields: readonly (keyof T & string)[], range: readonly [keyof T & string, keyof T & string]) {
  const merged = { ...ours } as Record<string, unknown>;
  const updated: string[] = [], kept: string[] = [];
  for (const field of fields) {
    if (source[field] === null && ours[field] !== null) kept.push(field);
    else if (source[field] !== ours[field]) { merged[field] = source[field]; updated.push(field); }
  }
  const from = merged[range[0]], to = merged[range[1]];
  const conflict = typeof from === "string" && typeof to === "string" && to < from;
  if (conflict) {
    for (const end of range) merged[end] = ours[end];
    return { merged: merged as T, updated: updated.filter(field => !range.includes(field as never)), kept: kept.filter(field => !range.includes(field as never)), conflict };
  }
  return { merged: merged as T, updated, kept, conflict };
}

export function diffVehicleTree(current: VehicleTree, source: SourceTree): VehicleDiff {
  const diff: VehicleDiff = {
    brands: { insert: [] }, brandNameDiffers: [], modelBrandDiffers: [], models: { insert: [], update: [] }, types: { insert: [], update: [] },
    updatedFields: { models: {}, types: {} }, keptOurs: {}, rangeConflicts: { models: [], types: [] }, skipped: source.skipped,
    missingAtSource: { brands: [], models: [], types: [] }, ignoredModelDates: source.ignoredModelDates,
    invalidRows: source.invalidRows, duplicateIds: source.duplicateIds,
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
    if (ours.brand_id !== model.brand_id) diff.modelBrandDiffers.push({ id: model.id, ours: ours.brand_id, source: model.brand_id });
    const { merged, updated, kept, conflict } = mergeFields(ours, model, ["name", "date_from", "date_to"], ["date_from", "date_to"]);
    for (const field of kept) bump(diff.keptOurs, `models.${field}`);
    for (const field of updated) bump(diff.updatedFields.models, field);
    if (conflict) diff.rangeConflicts.models.push(model.id);
    if (updated.length) { diff.models.update.push(merged); mergedModels.set(model.id, merged); }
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
    const result = mergeFields<Omit<VehicleType, "search_text">>({ ...ours }, { ...type, fuel_name },
      ["name", "cc", "fuel_type", "hp", "kwt", "year_of_constr_from", "year_of_constr_to", "model_id"], ["year_of_constr_from", "year_of_constr_to"]);
    for (const field of result.kept) bump(diff.keptOurs, `types.${field}`);
    for (const field of result.updated) bump(diff.updatedFields.types, field);
    if (result.conflict) diff.rangeConflicts.types.push(type.id);
    if (result.updated.length) {
      diff.types.update.push({ row: { ...result.merged, fuel_name, search_text: searchText({ ...result.merged, fuel_name }) }, searchTextOnly: false });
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
  const sourceTypes = new Set([...source.types.map(type => type.id), ...source.skipped.map(type => type.id).filter((value): value is number => value !== null)]);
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

/** New brands whose public address (slug) equals that of an existing or another new brand; `slug` is vehicleBrandSlug. */
export function brandSlugCollisions(current: VehicleTree, diff: VehicleDiff, slug: (name: string) => string) {
  const owners = new Map<string, Brand>();
  for (const brand of current.brands) owners.set(slug(brand.name), brand);
  const collisions: { id: number; name: string; slug: string; collidesWith: { id: number; name: string } }[] = [];
  for (const brand of diff.brands.insert) {
    const key = slug(brand.name), owner = owners.get(key);
    if (owner) collisions.push({ id: brand.id, name: brand.name, slug: key, collidesWith: { id: owner.id, name: owner.name } });
    else owners.set(key, brand);
  }
  return collisions;
}

/** The CHECK constraints of db/vehicle-schema.sql, on the whole tree: fail before the transaction instead of inside it. */
export function assertTreeValid(tree: VehicleTree) {
  const problems: string[] = [];
  const day1 = (value: string | null) => value === null || /^\d{4}-\d{2}-01$/.test(value);
  const ordered = (from: string | null, to: string | null) => from === null || to === null || to >= from;
  for (const brand of tree.brands) if (!positiveInteger(brand.id) || !brand.name.trim()) problems.push(`marka ${brand.id}`);
  for (const model of tree.models) {
    if (!positiveInteger(model.id) || !model.name.trim() || !day1(model.date_from) || !day1(model.date_to) || !ordered(model.date_from, model.date_to)) problems.push(`model ${model.id}`);
  }
  for (const type of tree.vehicles) {
    if (!positiveInteger(type.id) || !type.name.trim() || !positiveInteger(type.hp) || !positiveInteger(type.kwt) || (type.cc !== null && !positiveInteger(type.cc))
      || !type.year_of_constr_from || !day1(type.year_of_constr_from) || !day1(type.year_of_constr_to) || !ordered(type.year_of_constr_from, type.year_of_constr_to)) problems.push(`tip ${type.id}`);
  }
  if (problems.length) throw new Error(`Birleşik ağaç veritabanı kısıtlarını ihlal ediyor (${problems.length} satır): ${problems.slice(0, 20).join(", ")}${problems.length > 20 ? " …" : ""}`);
}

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
