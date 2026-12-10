import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { productKeyFromSegment, productShortIdRange } from "@/modules/seo/product-id";

// Every table a product address can stand for (#1850): the supplier and store rows, and for a "no longer sold" page
// (#1728) whose row is gone, the order lines and reviews that still carry its id. Each is read by a range of its id
// (the primary keys; order lines and reviews are small).
const shortIdSql = `SELECT id::text FROM (
   SELECT id FROM supplier_items WHERE id BETWEEN $1::uuid AND $2::uuid
   UNION SELECT id FROM store_products WHERE id BETWEEN $1::uuid AND $2::uuid
   UNION SELECT product_id FROM commerce_order_items WHERE product_id BETWEEN $1::uuid AND $2::uuid
   UNION SELECT product_id FROM product_reviews WHERE product_id BETWEEN $1::uuid AND $2::uuid) ids
 ORDER BY id LIMIT 1`;

/** The product id a product address segment names (a full UUID as it is, a short id looked up); null when none. */
export const productIdForSegment = cache(async (segment: string): Promise<string | null> => {
  const key = productKeyFromSegment(segment);
  if (!key) return null;
  if ("id" in key) return key.id;
  const range = productShortIdRange(key.short);
  return range ? (await db.query<{ id: string }>(shortIdSql, range)).rows[0]?.id ?? null : null;
});
