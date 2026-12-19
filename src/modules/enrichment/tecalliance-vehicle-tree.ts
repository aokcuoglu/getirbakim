// TecAlliance web catalogue (Pegasus 3.0, keyless, the service behind web.tecalliance.net) as a source for the TecDoc vehicle
// tree (#1971). Its ids are ours: mfrId = vehicle_brands.id, vehicleModelSeriesId = vehicle_models.id, linkageTargetId =
// vehicle_types.id. Pure: no network, no file system. It only ADDS: car (V) and light commercial (L) types we do not have, with
// their model and brand when those are new. Existing rows are never part of the source tree, so the #1508 diff cannot update them.
import { z } from "zod";
import type { VehicleTree } from "../store/vehicle-catalog-import";
import { sourceModel, sourceType, type SourceTree } from "./parts2world-vehicle-sync";

export const TECALLIANCE_ENDPOINT = "https://webservice.tecalliance.services/pegasus-3-0/services/TecdocToCatDLB.jsonEndpoint";
/** The catalogue (MAHLE's) whose web catalogue answers keyless; it selects the catalogue, the vehicle tree is TecDoc's. */
export const TECALLIANCE_PROVIDER = 22620;
export const tecallianceHeaders = { "content-type": "application/json", origin: "https://web.tecalliance.net", referer: "https://web.tecalliance.net/" };
/** The service refuses perPage > 100. */
export const TECALLIANCE_PAGE_SIZE = 100;
/** Sub-types taken: V passenger car, L light commercial vehicle. B (motorcycles) is out of scope. */
export const TAKEN_SUBTYPES = new Set(["V", "L"]);

export const linkageTargetsRequest = (country: string, page: number) => ({ getLinkageTargets: {
  provider: TECALLIANCE_PROVIDER, linkageTargetCountry: country, lang: "en", linkageTargetType: "P", perPage: TECALLIANCE_PAGE_SIZE, page } });
export const modelSeriesRequest = (country: string, manuId: number) => ({ getModelSeries: {
  provider: TECALLIANCE_PROVIDER, country, lang: "en", linkingTargetType: "P", manuId } });

const looseNumber = z.union([z.number(), z.string()]).nullish().transform(value => {
  if (value == null || (typeof value === "string" && value.trim() === "")) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
});
const text = z.union([z.string(), z.number()]).nullish().transform(value => (value == null ? "" : String(value).trim()));

export const linkageTargetsAnswer = z.object({ status: z.literal(200), total: z.number().int().nonnegative(), linkageTargets: z.array(z.unknown()) });
const linkageTarget = z.object({
  linkageTargetId: looseNumber, subLinkageTargetType: text, mfrId: looseNumber, mfrName: text, vehicleModelSeriesId: looseNumber,
  vehicleModelSeriesName: text, description: text, fuelType: text, kiloWattsFrom: looseNumber, horsePowerFrom: looseNumber,
  capacityCC: looseNumber, beginYearMonth: text, endYearMonth: text,
});
export type LinkageTarget = z.output<typeof linkageTarget>;

// A brand without models in the country answers `data: ""`.
export const modelSeriesAnswer = z.object({ status: z.literal(200), data: z.union([z.object({ array: z.array(z.unknown()).nullish() }), z.literal("")]).nullish() });
const modelSeriesRow = z.object({ modelId: looseNumber, modelname: text, yearOfConstrFrom: looseNumber, yearOfConstrTo: looseNumber });

/** 201308 → "2013-08"; anything else → "" (left for the month checks). */
export const yearMonth = (value: number | null) => (value !== null && /^\d{6}$/.test(String(value)) ? `${String(value).slice(0, 4)}-${String(value).slice(4)}` : "");

/** The rows of one getLinkageTargets page; entries that do not parse are counted, never thrown. */
export function targetRows(answer: unknown): { rows: LinkageTarget[]; invalid: number } {
  const page = linkageTargetsAnswer.parse(answer);
  const rows: LinkageTarget[] = [];
  let invalid = 0;
  for (const entry of page.linkageTargets) {
    const parsed = linkageTarget.safeParse(entry);
    if (parsed.success) rows.push(parsed.data); else invalid++;
  }
  return { rows, invalid };
}

/** Model rows of a getModelSeries answer (null when the brand has none in that country). */
export function modelSeriesRows(answer: unknown) {
  const data = modelSeriesAnswer.parse(answer).data;
  const rows = (data ? data.array : null) ?? [];
  return rows.flatMap(entry => { const parsed = modelSeriesRow.safeParse(entry); return parsed.success ? [parsed.data] : []; });
}

export type TecallianceAdditions = { tree: SourceTree; outOfScope: Record<string, number>; alreadyOurs: number; modelsWithoutSeries: number[] };

const positive = (value: number | null): value is number => value !== null && Number.isSafeInteger(value) && value > 0;

/**
 * The additions-only source tree. `targets` may come from several countries: the first row of an id wins. `modelSeries` maps a
 * brand id to its model rows (from getModelSeries); a new model missing there keeps the target's name and no dates.
 */
export function tecallianceAdditions(current: VehicleTree, targets: LinkageTarget[], modelSeries: Map<number, ReturnType<typeof modelSeriesRows>>): TecallianceAdditions {
  const tree: SourceTree = { brands: [], models: [], types: [], skipped: [], ignoredModelDates: [], incomplete: [], invalidRows: [],
    duplicateIds: { brands: [], models: [], types: [] } };
  const brands = new Set(current.brands.map(brand => brand.id)), models = new Map(current.models.map(model => [model.id, model.brand_id]));
  const types = new Set(current.vehicles.map(type => type.id));
  const seen = new Set<number>(), outOfScope: Record<string, number> = {}, modelsWithoutSeries: number[] = [];
  let alreadyOurs = 0;
  for (const target of targets) {
    if (!positive(target.linkageTargetId) || !positive(target.mfrId) || !positive(target.vehicleModelSeriesId) || !target.mfrName || !target.vehicleModelSeriesName) {
      tree.invalidRows.push({ where: "linkageTargets", index: null, id: target.linkageTargetId });
      continue;
    }
    if (seen.has(target.linkageTargetId)) continue;
    seen.add(target.linkageTargetId);
    if (!TAKEN_SUBTYPES.has(target.subLinkageTargetType)) { outOfScope[target.subLinkageTargetType || "?"] = (outOfScope[target.subLinkageTargetType || "?"] ?? 0) + 1; continue; }
    if (types.has(target.linkageTargetId)) { alreadyOurs++; continue; }
    const modelId = target.vehicleModelSeriesId, brandId = target.mfrId;
    // An existing model under another brand would break the tree; such a type is left out and reported.
    if (models.has(modelId) && models.get(modelId) !== brandId) {
      tree.invalidRows.push({ where: `linkageTargets/model-brand/${modelId}`, index: null, id: target.linkageTargetId });
      continue;
    }
    const type = sourceType({ id: target.linkageTargetId, name: target.description, cc: target.capacityCC, fuelType: target.fuelType,
      hp: target.horsePowerFrom, kwt: target.kiloWattsFrom, yearOfConstrFrom: target.beginYearMonth, yearOfConstrTo: target.endYearMonth }, modelId);
    if ("skip" in type) { tree.skipped.push({ id: target.linkageTargetId, model_id: modelId, name: target.description, reason: type.skip }); continue; }
    if (!brands.has(brandId)) { brands.add(brandId); tree.brands.push({ id: brandId, name: target.mfrName }); }
    if (!models.has(modelId)) {
      const series = modelSeries.get(brandId)?.find(row => row.modelId === modelId);
      if (!series) modelsWithoutSeries.push(modelId);
      const { model, datesIgnored } = sourceModel({ id: modelId, name: series?.modelname || target.vehicleModelSeriesName,
        datefrom: yearMonth(series?.yearOfConstrFrom ?? null), dateto: yearMonth(series?.yearOfConstrTo ?? null) }, brandId);
      if (datesIgnored) tree.ignoredModelDates.push(modelId);
      models.set(modelId, brandId);
      tree.models.push(model);
    }
    tree.types.push(type);
  }
  return { tree, outOfScope, alreadyOurs, modelsWithoutSeries };
}
