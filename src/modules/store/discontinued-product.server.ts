import "server-only";
import { cache } from "react";
import { z } from "zod";
import { db } from "@/lib/db";
import { listingIds, storefrontRowsByIds } from "./catalog";
import { approvedInScopeSql, reviewScopeSql } from "./product-reviews.server";
import { REVIEW_PUBLISHED_KEEP_MONTHS } from "./review-retention";

/** What the "no longer sold" page (#1728) prints of a product the store does not show any more. */
export type DiscontinuedProduct = {
  id: string; name: string; name_overridden: boolean; display_brand: string; display_code: string; code: string; brand: string;
  category: string | null;
  /** The supplier row still exists (hidden, or no longer listed): its uploads, enrichment and admin edits can be read. */
  itemExists: boolean;
};

// The item ids of the scope ($1 and its master's sources) and whether an approved review of the scope is younger than
// $2 months (moderated_at: the approval, or a later re-approval).
const scopeSql = `WITH ${reviewScopeSql}
  SELECT ARRAY(SELECT id::text FROM items) AS items,
   EXISTS (SELECT 1 FROM (${approvedInScopeSql("r.id", " AND r.moderated_at > now() - make_interval(months => $2::int)")}) recent) AS recent`;

// The name and codes to print, first hit wins: the supplier row with the admin's edits (the expressions of
// commerce_catalog_entries, db/commerce.sql), else the master product with the admin's name, else the order line of the
// newest approved review, which recorded the name as the cart showed it.
const identitySql = `WITH ${reviewScopeSql},
  newest AS (SELECT order_id,product_id FROM (${approvedInScopeSql("r.id,r.order_id,r.product_id,r.created_at")}) r ORDER BY created_at DESC,id LIMIT 1)
  SELECT name,name_overridden,brand,code,display_brand,display_code,category,item_exists FROM (
   SELECT 1 AS step,COALESCE(ov.name,NULLIF(i.product_data->>'ac',''),i.code) AS name,ov.name IS NOT NULL AS name_overridden,
    COALESCE(NULLIF(i.product_data->>'uk',''),'Belirtilmemiş') AS brand,i.code,
    COALESCE(ov.brand,mb.name,NULLIF(i.product_data->>'uk',''),'Belirtilmemiş') AS display_brand,COALESCE(ov.part_number,i.code) AS display_code,
    NULLIF(i.product_data->>'category','') AS category,true AS item_exists
   FROM supplier_items i LEFT JOIN commerce_item_overrides ov ON ov.supplier_item_id=i.id
   LEFT JOIN supplier_brands sb ON sb.supplier=i.supplier AND sb.label=supplier_item_brand(i.supplier,i.product_data)
   LEFT JOIN brands mb ON mb.id=sb.brand_id
   WHERE i.id=$1::uuid
   UNION ALL SELECT 2,COALESCE(po.name,p.name,p.code),po.name IS NOT NULL,p.brand_label,p.code,p.brand_label,p.code,NULL,false
   FROM products p LEFT JOIN product_overrides po ON po.product_id=p.id WHERE p.id IN (SELECT id FROM master)
   UNION ALL SELECT 3,l.name,true,'',l.code,'',l.code,NULL,false
   FROM newest n JOIN commerce_order_items l ON l.order_id=n.order_id AND l.product_id=n.product_id) found
  ORDER BY step LIMIT 1`;

type Identity = Omit<DiscontinuedProduct, "id" | "itemExists"> & { item_exists: boolean };

/**
 * A product address the store has no page for (hidden by an admin, its supplier row deleted, neither saleable nor
 * `unavailable`) and no redirect for (getStoreProduct returned neither). A sibling the store shows gives `redirectId`;
 * else, while an approved review of the product is younger than REVIEW_PUBLISHED_KEEP_MONTHS, `page` keeps the address
 * as a "no longer sold" page with every approved review; else null (a 404).
 */
export const getDiscontinuedProduct = cache(async (id: string): Promise<null | { redirectId: string } | { page: DiscontinuedProduct }> => {
  if (!z.uuid().safeParse(id).success) return null;
  const scope = (await db.query<{ items: string[]; recent: boolean }>(scopeSql, [id, REVIEW_PUBLISHED_KEEP_MONTHS])).rows[0];
  // storefrontRowsByIds leaves hidden rows out: a hidden product never redirects to its own hidden siblings.
  const shown = (await storefrontRowsByIds(scope.items.filter(item => item !== id)))[0];
  if (shown) return { redirectId: (await listingIds([shown.id])).get(shown.id) ?? shown.id };
  if (!scope.recent) return null;
  const row = (await db.query<Identity>(identitySql, [id])).rows[0];
  if (!row) return null;
  const { item_exists: itemExists, ...identity } = row;
  return { page: { id, ...identity, itemExists } };
});
