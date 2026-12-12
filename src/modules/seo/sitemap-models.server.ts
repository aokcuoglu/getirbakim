import "server-only";
import { boundedQuery } from "@/lib/db";
import { storefrontCompanies } from "@/modules/suppliers/storefront-sources";
import { listedCatalogIdsSql, makeFitRowsSql, modelFitsSql } from "@/modules/store/catalog";
import { categoryAncestorsSql, categoryParams, itemCategoriesSql } from "@/modules/store/listing-categories.server";
import { vehicleBrandSlug } from "@/modules/store/vehicle-catalog";
import { getVehicleBrands } from "@/modules/store/vehicle-catalog.server";
import { loadAllVehicleModelGroups } from "@/modules/store/vehicle-model-groups.server";
import { minIndexableCategoryListingProducts, minIndexableListingProducts, rootCategoryId } from "./indexing";
import { listingPath, modelPath } from "./paths";

// The model, model × category and make × category sitemap files (#673, #1224): the pages listingIndexable opens, i.e. a plain listing with at
// least minIndexableListingProducts products (minIndexableCategoryListingProducts for a category, #1742). scripts/test-vehicle-model-listing.ts keeps them equal to the pages' rule.
// The two category files come from one statement (#1857), see vehicleCategoriesSql.

type Unit = { makeSlug: string; modelSlug: string };

/**
 * Every model page unit with its series: `unit` indexes `units`, the two arrays pair each series with its unit (the
 * query's unnest). A make is taken by slug as the route finds it (getVehicleBrandBySlug: the first brand of that slug).
 */
async function makeUnits() {
  const makes = new Map<string, string>();
  for (const brand of await getVehicleBrands()) if (!makes.has(vehicleBrandSlug(brand.name))) makes.set(vehicleBrandSlug(brand.name), brand.id);
  return makes;
}

async function modelUnits() {
  const makes = await makeUnits();
  const all = await loadAllVehicleModelGroups();
  const groups = [...makes].map(([makeSlug, brandId]) => ({ makeSlug, groups: all.get(brandId) ?? [] }));
  const units: Unit[] = [], modelIds: number[] = [], unitIds: number[] = [];
  for (const { makeSlug, groups: makeGroups } of groups) for (const group of makeGroups) {
    for (const member of group.models) { modelIds.push(Number(member.id)); unitIds.push(units.length); }
    units.push({ makeSlug, modelSlug: group.slug });
  }
  return { units, modelIds, unitIds };
}

// Each unit's distinct fitted products (modelFitsSql, as the model page reads them) that the store lists. `listed` reads the
// listed ids without the supplier_items heap (listedCatalogIdsSql, an index-only scan), and the fits are filtered by it before the
// dedup, so the 5.7M fit rows are not spooled to disk (#1774). Dev RDS: ~100 s -> see docs/seo-geo.md §1.4 for the current timing.
const modelsSql = `WITH units AS MATERIALIZED (SELECT * FROM unnest($2::int[],$3::int[]) u(model_id,unit)),
 listed AS MATERIALIZED (${listedCatalogIdsSql("$1")})
 SELECT unit FROM (SELECT DISTINCT units.unit,fits.id FROM (${modelFitsSql}) fits JOIN units USING (model_id)
   WHERE fits.id IN (SELECT id FROM listed)) pairs
 GROUP BY 1 HAVING count(*)>=$4 ORDER BY 1`;

/** The model pages query with its parameters; `units` maps a row's `unit` to its page (also read by seo:sitemap-timings). */
export async function modelPathsQuery() {
  const { units, modelIds, unitIds } = await modelUnits();
  return { text: modelsSql, values: [storefrontCompanies(), modelIds, unitIds, minIndexableListingProducts], units };
}

/** Addresses of the model pages that are indexed (/yedek-parca/<make>/<model>). */
export async function loadModelPaths(): Promise<string[]> {
  const { text, values, units } = await modelPathsQuery();
  const { rows } = await boundedQuery<{ unit: number }>("sitemap.models", text, values, 120_000);
  return rows.map(row => modelPath(units[row.unit].makeSlug, units[row.unit].modelSlug));
}

/**
 * Model × category and make × category pairs with enough listed products, subcategories included (#673, #1224), read in ONE
 * statement (#1857). Both files start from the same work: the categorised products (itemCategoriesSql over the whole catalog,
 * `cats`), the products the store lists (`listed`, listedCatalogIdsSql: no supplier_items heap, #1774) and the category
 * ancestors (`tree`). Two statements computed all three twice; one computes them once (dev RDS: ~38-54 s for the pair ->
 * ~26-27 s, 349k -> 202k page reads, same rows). Each half reads its fits through the item indexes (modelFitsSql /
 * makeFitRowsSql: the engine-level fits, and the description fits of an offer counting as its primary), restricted to the
 * categorised, listed products before its dedup, so the 5.7M fit rows are not spooled (#1774). `$6`/`$7` pair each model id
 * with its unit, `$10`/`$11` each brand id. The root category ($9) is left out: on a model or make it repeats that page.
 * (unit, product) and (product, ancestor) are deduplicated before the join, so the count needs no DISTINCT and no sort
 * over the 7.6M joined rows (#1320). `kind` is 0 for a model row, 1 for a make row.
 */
const pairsSql = (units: string, key: "model_id" | "brand_id", fitsSql: string) => `SELECT DISTINCT ${units}.unit,fits.id FROM (${fitsSql}) fits JOIN ${units} USING (${key})
   WHERE fits.id IN (SELECT id FROM cats) AND fits.id IN (SELECT id FROM listed)`;
const countedSql = (kind: 0 | 1, pairs: string) => `SELECT ${kind} AS kind,c.unit,c.category_id FROM (SELECT pairs.unit,tree.category_id FROM ${pairs} pairs
   JOIN tree USING (id) GROUP BY 1,2 HAVING count(*)>=$8) c`;
const vehicleCategoriesSql = `WITH mu AS MATERIALIZED (SELECT * FROM unnest($6::int[],$7::int[]) u(model_id,unit)),
 ku AS MATERIALIZED (SELECT * FROM unnest($10::int[],$11::int[]) u(brand_id,unit)),
 listed AS MATERIALIZED (${listedCatalogIdsSql("$1")}),
 cats AS MATERIALIZED (${itemCategoriesSql({ legacySlugs: "$2", legacyIds: "$3", oilIds: "$4", oilCategory: "$5" })}),
 mpairs AS MATERIALIZED (${pairsSql("mu", "model_id", modelFitsSql)}),
 kpairs AS MATERIALIZED (${pairsSql("ku", "brand_id", makeFitRowsSql)}),
 tree AS MATERIALIZED (SELECT DISTINCT cats.id,ancestor.category_id FROM cats ${categoryAncestorsSql("cats.category_id")} WHERE ancestor.category_id<>$9)
 SELECT counted.kind,counted.unit,label.slug FROM (${countedSql(0, "mpairs")} UNION ALL ${countedSql(1, "kpairs")}) counted
 JOIN source_category_labels label ON label.source='trodo' AND label.category_id=counted.category_id AND label.locale='tr'
 ORDER BY 1,2,counted.category_id`;

type CategoryRow = { kind: number; unit: number; slug: string };

/** The model × category and make × category query with its parameters, the model `units` (see modelPathsQuery) and the make slug of each make unit. */
export async function vehicleCategoryPathsQuery(minimum = minIndexableCategoryListingProducts) {
  const { units, modelIds, unitIds } = await modelUnits();
  const makes = await makeUnits();
  const makeSlugs = [...makes.keys()];
  return { text: vehicleCategoriesSql, units, makeSlugs,
    values: [storefrontCompanies(), ...await categoryParams(), modelIds, unitIds, minimum, rootCategoryId,
      [...makes.values()].map(Number), makeSlugs.map((_, index) => index)] };
}

/** Turns the statement's rows into addresses: model × category (/yedek-parca/<make>/<model>/<category>) and make × category (/kategori/<category>/<make>). */
export function vehicleCategoryPaths(rows: CategoryRow[], query: { units: Unit[]; makeSlugs: string[] }) {
  const model: string[] = [], make: string[] = [];
  for (const row of rows) {
    if (row.kind === 0) model.push(listingPath({ makeSlug: query.units[row.unit].makeSlug, modelSlug: query.units[row.unit].modelSlug, categorySlug: row.slug }));
    else make.push(listingPath({ makeSlug: query.makeSlugs[row.unit], categorySlug: row.slug }));
  }
  return { model, make };
}

/** Addresses of the model × category and make × category pages that are indexed. */
export async function loadVehicleCategoryPaths() {
  const query = await vehicleCategoryPathsQuery();
  const { rows } = await boundedQuery<CategoryRow>("sitemap.vehicleCategories", query.text, query.values, 120_000);
  return vehicleCategoryPaths(rows, query);
}
