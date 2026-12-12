import "server-only";
import { boundedQuery, db } from "@/lib/db";
import { storefrontCompanies } from "@/modules/suppliers/storefront-sources";
import { legacyCategoryIds } from "@/modules/store/category-tree";
import { vehicleBrandSlug } from "@/modules/store/vehicle-catalog";
import { contentSignals, minimumContentSql, pricedSql, productIndexPolicy } from "./indexing";
import { productPath, type ProductAddress } from "./product-path";
import { productChunkRange, sitemapCategorySlugs, sitemapUrlLimit, withAncestors, type ProductTier } from "./sitemap";
import { displayBrandSql, masterBrandJoinSql } from "@/modules/store/display-brand-sql";

const isoUtc = (column: string) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

// The supplier branch selects what productIndexable (./indexing) accepts: the rows the store lists (commerce_supplier_items
// as in commerce_catalog, without secondary offers like `listedOnly` in src/modules/store/catalog.ts), not hidden by an
// admin, priced (#1742, pricedSql: a cost and no open anomaly) and with minimum content (#641). Unavailable cards (commerce_unavailable_items; the price-only ones have their own
// branch below, #1068) and demo rows stay out. Plan: a
// bitmap scan of supplier_items_saleable_order_v3_idx per file; the content signals are index probes per row
// (product_model_fitments_pkey, product_offers_primary_idx), no sequential scan of supplier_items.
const supplierRows = `FROM commerce_supplier_items i
 LEFT JOIN product_enrichment_shared_links l ON l.supplier_item_id=i.id
 LEFT JOIN commerce_item_overrides h ON h.supplier_item_id=i.id
 ${masterBrandJoinSql("i")}
 WHERE i.company=ANY($1::text[]) AND i.id BETWEEN $2::uuid AND $3::uuid
  AND NOT EXISTS (SELECT 1 FROM product_offers o WHERE o.item_id=i.id AND o.primary_id<>o.item_id)
  AND h.hidden IS NOT TRUE
  AND ${pricedSql}
  AND ${minimumContentSql()}`;
const storeRows = `FROM store_products p
 WHERE p.supplier<>'demo' AND p.id BETWEEN $2::uuid AND $3::uuid`;
// Dinamik price-list-only cards (#1068). Unreachable on purpose since #1742: productIndexPolicy.priceOnly is off, and the tests of
// this branch were removed with it; restore them (scripts/test-sitemap.ts, test-indexnow.ts) if it is ever switched on again.
// Rows: the rows of storefront_price_only_items (a small table, read by its primary key
// range) that commerce_unavailable_items lists now, with minimum content (productIndexable's `priceOnly`). OFFSET 0 keeps
// the EXISTS a per-row probe whose id reaches each branch of the view by primary key (~1 ms for 105 rows locally); as a
// semi-join the planner computes the whole view first (~40 ms per file, growing with the dropped rows).
const priceOnlyRows = `FROM storefront_price_only_items q
 JOIN supplier_items i ON i.id=q.supplier_item_id
 LEFT JOIN product_enrichment_shared_links l ON l.supplier_item_id=i.id
 LEFT JOIN commerce_item_overrides h ON h.supplier_item_id=i.id
 ${masterBrandJoinSql("i")}
 WHERE i.company=ANY($1::text[]) AND q.supplier_item_id BETWEEN $2::uuid AND $3::uuid
  AND EXISTS (SELECT 1 FROM commerce_unavailable_items u WHERE u.id=q.supplier_item_id OFFSET 0)
  AND ${minimumContentSql()}`;

// The sitemap's priority tier (#1938): a supplier has the product in stock (the row itself or a grouped offer; the raw
// stock_data, not the view's availability, so a stale feed does not empty the list) and it carries enrichment. Store rows
// have no enrichment and count by their own stock. This decides sitemap membership only: indexability (robots, canonical)
// is unchanged (#641), so an out-of-stock page stays indexable and is simply not offered here.
const sitemapPrioritySql = `((commerce_supplier_in_stock(i.stock_data) OR EXISTS (SELECT 1 FROM product_offers o JOIN commerce_supplier_items s ON s.id=o.item_id
   WHERE o.primary_id=i.id AND commerce_supplier_in_stock(s.stock_data))) AND ${contentSignals.enrichment.sql})`;
const storePrioritySql = "COALESCE(p.stock,0)>0";

/** Whether the supplier row is priced (pricedSql), as the product page reads it for its robots rule. */
export async function productPriced(id: string): Promise<boolean> {
  return (await db.query<{ priced: boolean }>(`SELECT ${pricedSql} AS priced FROM supplier_items i WHERE i.id=$1`, [id])).rows[0]?.priced ?? false;
}

/**
 * The indexable product pages of one id range: `columns.supplier` over the supplier row `i`, its enrichment link `l`
 * and override `h`; `columns.store` over the store row `p`; `columns.priceOnly` (optional, #1068) over the same `i`,
 * `l`, `h` and the price-only row `q`; all in the same order and names. Without `priceOnly` the price-only cards are
 * left out (the merchant feed: never orderable). Parameters: $1 the storefront companies, $2/$3 the uuid range. The
 * sitemap (loadProductChunk), IndexNow (indexnow.server.ts) and the merchant feed share it. Without `tier` every
 * indexable page is returned (IndexNow, merchant feed); `tier` splits them into the sitemap's disjoint "priority" and
 * "rest" sets (#1938); the price-only branch belongs to "rest".
 */
export function indexableProductsSql(columns: { supplier: string; store: string; priceOnly?: string }, options: { tier?: ProductTier } = {}): string {
  const { tier } = options;
  const priority = tier === "priority", rest = tier === "rest";
  const branches = [`SELECT ${columns.store} ${storeRows}${priority ? ` AND ${storePrioritySql}` : rest ? ` AND NOT ${storePrioritySql}` : ""}`];
  if (productIndexPolicy.supplierCatalog) branches.unshift(`SELECT ${columns.supplier} ${supplierRows}${priority ? ` AND ${sitemapPrioritySql}` : rest ? ` AND NOT ${sitemapPrioritySql}` : ""}`);
  if (productIndexPolicy.priceOnly && columns.priceOnly && !priority) branches.push(`SELECT ${columns.priceOnly} ${priceOnlyRows}`);
  return branches.join("\n UNION ALL\n ");
}

/**
 * The columns a product address is built from (productPath): the shown name, brand and part number. The expressions are
 * those of commerce_catalog_entries (db/commerce.sql), so a page's canonical address and the one listed here are the same.
 */
export const productAddressColumns = {
  supplier: `i.id::text AS id,COALESCE(h.name,NULLIF(i.product_data->>'ac',''),i.code) AS name,h.name IS NOT NULL AS name_overridden,
   ${displayBrandSql("i", "h")} AS display_brand,COALESCE(h.part_number,i.code) AS display_code`,
  store: "p.id::text AS id,p.name AS name,false AS name_overridden,p.brand AS display_brand,p.code AS display_code",
  // As the unavailable branch of storefront_catalog_entries (db/storefront-catalog.sql): the category name, the raw label.
  priceOnly: `i.id::text AS id,COALESCE(h.name,q.name,NULLIF(i.product_data->>'ac',''),i.code) AS name,h.name IS NOT NULL AS name_overridden,
   ${displayBrandSql("i", "h")} AS display_brand,COALESCE(h.part_number,i.code) AS display_code`,
};

/**
 * The newest admin edit of the product behind supplier row `i` (product_override_changes: every save, delete, hide and
 * merge carry writes one, #575), NULL without one; `skipFields` leaves those history fields out. Per row, through product_sources:
 * while product_override_changes is small the planner scans it sequentially; the indexed plan
 * (product_override_changes_product_idx) exists and takes over as the table grows. Fields are inlined as a literal list: they come from
 * code constants, never from input.
 */
export function adminEditedAtSql(skipFields: readonly string[] = []): string {
  const skip = skipFields.length > 0 ? ` AND c.field<>ALL('{${skipFields.map(field => field.replace(/[^a-z_]/g, "")).join(",")}}'::text[])` : "";
  return `(SELECT max(c.changed_at) FROM product_sources ps JOIN product_override_changes c ON c.product_id=ps.product_id WHERE ps.supplier_item_id=i.id${skip})`;
}

/**
 * The supplier rows whose description fitments the page shows: the row and its grouped offers (as getDescriptionFitments).
 * Use as `f.supplier_item_id=ANY(${descriptionFitmentItemsSql})`; never as `OR f.supplier_item_id IN (SELECT …)`, which
 * measured over 120 s (timeout) on a chunk.
 */
export const descriptionFitmentItemsSql = "(ARRAY[i.id]||ARRAY(SELECT o.item_id FROM product_offers o WHERE o.primary_id=i.id))";

export type ProductSitemapRow = { id: string; path: string; lastmod: string };

// A secondary offer is left out even when its primary is hidden or not saleable (its page then shows itself): deliberate.
// derived_at is read from product_model_fitments itself (storefront_description_fits has none): a hidden model (#661)
// moves lastmod through its product_override_changes row.
/** Product addresses of sitemap file `index` (of `tier`, or of every tier) with their last change (ISO, UTC); one row past the limit shows an overflow. */
export async function loadProductChunk(index: number, tier?: ProductTier): Promise<ProductSitemapRow[]> {
  const { from, to } = productChunkRange(index);
  const branches = indexableProductsSql({
    supplier: `${productAddressColumns.supplier},${isoUtc(`GREATEST(i.changed_at,l.imported_at,${adminEditedAtSql()},
     (SELECT max(f.derived_at) FROM product_model_fitments f WHERE f.supplier_item_id=ANY(${descriptionFitmentItemsSql})))`)} AS lastmod`,
    store: `${productAddressColumns.store},${isoUtc("p.updated_at")} AS lastmod`,
    priceOnly: `${productAddressColumns.priceOnly},${isoUtc(`GREATEST(i.changed_at,l.imported_at,q.qualified_at,${adminEditedAtSql()})`)} AS lastmod`,
  }, { tier });
  const { rows } = await boundedQuery<ProductAddress & { lastmod: string }>(`sitemap.products ${tier ?? "all"} chunk=${index}`, `SELECT id,name,name_overridden,display_brand,display_code,lastmod FROM (${branches}) u ORDER BY id LIMIT ${sitemapUrlLimit + 1}`,
    [storefrontCompanies(), from, to]);
  return rows.map(row => ({ id: row.id, path: productPath(row), lastmod: row.lastmod }));
}

// Categories with a product of their own, as the catalog filter finds them (categoryProductIds in catalog.ts): Trodo
// categories of enriched supplier items and an admin's category (#575). One hashed pass over the enrichments for the
// whole tree as one hashed SubPlan (~0.2-0.5 s locally); it has the 1-row estimate of #1240 but not that plan (#1245).
const categorySql = `SELECT c.category_id AS id,c.path_ids AS path,l.slug,
 (EXISTS (SELECT 1 FROM product_source_categories pc
   JOIN storefront_enrichments e ON e.donor_item_id=pc.supplier_item_id
   JOIN commerce_supplier_items s ON s.id=e.supplier_item_id AND s.code=e.supplier_code AND s.product_data->>'uk'=e.supplier_brand
    AND (e.match_basis->>'type'='exact_part' OR e.match_basis->>'supplierOem'=e.donor_oem)
   WHERE pc.source='trodo' AND pc.category_id=c.category_id)
  OR EXISTS (SELECT 1 FROM product_overrides o WHERE o.category_id=c.category_id AND NOT o.hidden)) AS direct
FROM source_categories c
JOIN source_category_labels l ON l.source=c.source AND l.category_id=c.category_id AND l.locale='tr'
WHERE c.source='trodo'
ORDER BY COALESCE((c.raw->>'l')::int,0),c.category_id`;
// Old storefront categories (supplier_items_legacy_category_idx) that still hold a product the store lists.
const legacySql = `SELECT slug FROM unnest($1::text[]) slug
WHERE EXISTS (SELECT 1 FROM commerce_supplier_items s WHERE s.company=ANY($2::text[])
 AND s.product_data->>'category'<>'' AND s.product_data->>'category'=slug)`;

/** Slugs of the indexable categories holding products and of their ancestors (the noindex root is left out, #1222). */
export async function loadCategorySlugs(): Promise<string[]> {
  const [nodes, legacy] = await Promise.all([
    boundedQuery<{ id: number; path: number[]; slug: string; direct: boolean }>("sitemap.categories", categorySql, []),
    boundedQuery<{ slug: string }>("sitemap.legacyCategories", legacySql, [Object.keys(legacyCategoryIds), storefrontCompanies()]),
  ]);
  const direct = [...nodes.rows.filter(node => node.direct).map(node => node.id), ...legacy.rows.map(row => legacyCategoryIds[row.slug])];
  return sitemapCategorySlugs(withAncestors(nodes.rows, direct).map(node => node.slug));
}

/**
 * Slugs of the vehicle makes with a fitted product (/yedek-parca/<slug>): an engine-level fit or a model read from a
 * supplier description, the two sources the make page lists (#674).
 */
export async function loadMakeSlugs(): Promise<string[]> {
  const { rows } = await boundedQuery<{ name: string }>("sitemap.makes", `SELECT b.display_name AS name FROM vehicle_brands b
   WHERE EXISTS (SELECT 1 FROM storefront_make_fits f WHERE f.brand_id=b.id)
    OR EXISTS (SELECT 1 FROM vehicle_models m JOIN storefront_description_fits f ON f.model_id=m.id WHERE m.brand_id=b.id) ORDER BY b.id`, []);
  return [...new Set(rows.map(row => vehicleBrandSlug(row.name)))];
}
