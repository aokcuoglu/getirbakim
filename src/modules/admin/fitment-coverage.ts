import "server-only";
import { boundedQuery } from "@/lib/db";
import { staleCache, weighJson } from "@/lib/stale-cache";
import { listedCatalogIdsSql } from "@/modules/store/catalog";
import { categoryAncestorsSql, categoryParams, itemCategoriesSql } from "@/modules/store/listing-categories.server";
import { listingCacheStore } from "@/modules/store/listing-cache-store";
import { storefrontCompanies } from "@/modules/suppliers/storefront-sources";
import type { CoverageRow, FitmentCoverage } from "./fitment-coverage-view";

/**
 * Listed products per category (its subcategories included) with how many of them have a vehicle fit (#1874), one row per
 * category id plus two pseudo rows: -1 the listed products in no category, 0 the listed products in at least one (so
 * -1 + 0 is the listed total). $1 companies, $2-$5 categoryParams.
 * - Fits are read from the make tables (storefront_make_fits for engine-level, storefront_make_description_fits for the
 *   description-only ones): the same refresh pass fills them and they are far cheaper than the model tables. A product
 *   with both counts as engine-level only.
 * - Engine-level fits are read as stored, like the make and model pages do (a fit on a secondary offer is not one of
 *   its primary). Description fits resolve a secondary offer to its primary (COALESCE(o.primary_id, …)), as the
 *   listings do (modelFitsSql); the secondary is not listed, so it is never counted itself.
 * - The category tree is not filtered by listing first: the join with the listed set below is much faster than a
 *   scoped itemCategoriesSql over ~830k ids.
 */
export const fitmentCoverageSql = `WITH listed AS MATERIALIZED (${listedCatalogIdsSql("$1")}),
 cats AS MATERIALIZED (${itemCategoriesSql({ legacySlugs: "$2", legacyIds: "$3", oilIds: "$4", oilCategory: "$5" })}),
 engine AS MATERIALIZED (SELECT DISTINCT supplier_item_id AS id FROM storefront_make_fits),
 described AS MATERIALIZED (SELECT DISTINCT COALESCE(o.primary_id,f.supplier_item_id) AS id
   FROM (SELECT DISTINCT supplier_item_id FROM storefront_make_description_fits) f LEFT JOIN product_offers o ON o.item_id=f.supplier_item_id),
 flagged AS MATERIALIZED (SELECT listed.id,engine.id IS NOT NULL AS engine,described.id IS NOT NULL AS described
   FROM listed LEFT JOIN engine USING (id) LEFT JOIN described USING (id)),
 tree AS MATERIALIZED (SELECT DISTINCT cats.id,ancestor.category_id FROM cats ${categoryAncestorsSql("cats.category_id")}),
 placed AS MATERIALIZED (SELECT DISTINCT id FROM tree)
 SELECT tree.category_id,count(*)::int AS products,count(*) FILTER (WHERE flagged.engine)::int AS engine,
  count(*) FILTER (WHERE flagged.described AND NOT flagged.engine)::int AS description_only
 FROM tree JOIN flagged USING (id) GROUP BY tree.category_id
 UNION ALL SELECT CASE WHEN placed.id IS NULL THEN -1 ELSE 0 END,count(*)::int,count(*) FILTER (WHERE engine)::int,
  count(*) FILTER (WHERE described AND NOT engine)::int
 FROM flagged LEFT JOIN placed USING (id) GROUP BY 1`;

type Row = { category_id: number; products: number; engine: number; description_only: number };

/** The uncached read: the query takes 6-12 s on the full catalog, so pages go through loadFitmentCoverage. */
export async function readFitmentCoverage(): Promise<FitmentCoverage> {
  const { rows } = await boundedQuery<Row>("admin.fitmentCoverage", fitmentCoverageSql, [storefrontCompanies(), ...await categoryParams()], 60_000, { workMem: "64MB" });
  return { computedAt: new Date().toISOString(), rows: rows.map((row): CoverageRow => ({ categoryId: row.category_id, products: row.products, engine: row.engine, descriptionOnly: row.description_only })) };
}

// Not refreshed on a timer: a page open finding the value older than 30 minutes reloads it in the background (the page
// shows the last result meanwhile, never one older than 24 hours). Persisted, so a new container serves the last result
// at once; the value is the same for every admin, so one entry.
const cached = staleCache<FitmentCoverage>(30 * 60 * 1000, 1, {
  name: "fitment-coverage", weigh: weighJson, store: listingCacheStore<FitmentCoverage>("fitment-coverage", 1),
  maxStaleMs: 24 * 60 * 60 * 1000, maxWaitMs: 2000, maxFallbackMs: 48 * 60 * 60 * 1000, fallbackWhen: value => value.rows.length > 0,
});

export const loadFitmentCoverage = () => cached("all", readFitmentCoverage, { maxServeMs: 24 * 60 * 60 * 1000 });
