import "server-only";
import { db } from "@/lib/db";
import { productReviewPageSize, type ProductReview, type ProductReviews } from "./review-display";

const mastersSql = `masters AS (SELECT id FROM master
       UNION SELECT p.id FROM products p WHERE p.merged_into=ANY(ARRAY(SELECT id FROM master)))`;
/**
 * The CTEs scoping the reviews of item $1's product page (#1728): `master` is the item's master product (its live
 * product_sources link; else the product of that id, followed through merged_into; else the masters its approved reviews
 * stored at approval, followed the same way), `masters` that and the products merged into it, `items` the item and
 * every source of its master.
 */
export const reviewScopeSql = `own AS (SELECT s.product_id FROM product_sources s WHERE s.supplier_item_id=$1::uuid),
     master AS (
       SELECT product_id AS id FROM own
       UNION SELECT COALESCE(p.merged_into,p.id) FROM products p WHERE p.id=$1::uuid AND NOT EXISTS (SELECT 1 FROM own)
       UNION SELECT COALESCE(p.merged_into,r.master_product_id) FROM product_reviews r LEFT JOIN products p ON p.id=r.master_product_id
        WHERE r.product_id=$1::uuid AND r.status='approved' AND r.master_product_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM own) AND NOT EXISTS (SELECT 1 FROM products p WHERE p.id=$1::uuid)),
     ${mastersSql},
     items AS (SELECT $1::uuid AS id UNION SELECT s.supplier_item_id FROM product_sources s WHERE s.product_id=ANY(ARRAY(SELECT id FROM master)))`;
/** The same scope keyed by master product $1 (a products id, followed through merged_into), for the admin's product page. */
export const productReviewScopeSql = `master AS (SELECT COALESCE(p.merged_into,p.id) AS id FROM products p WHERE p.id=$1::uuid),
     ${mastersSql},
     items AS (SELECT s.supplier_item_id AS id FROM product_sources s WHERE s.product_id=ANY(ARRAY(SELECT id FROM master)))`;
/**
 * The approved reviews of a scope (`columns` of `r`, including r.id; `where` adds conditions on `r`), as two index-driven
 * arms: the reviews of its items, and the reviews whose stored master is in scope while their item has no product_sources
 * link any more (a deleted supplier row). A live link wins over the stored master, so no review counts twice. The id
 * sets are read as `=ANY(ARRAY(…))`: one InitPlan feeding an index condition, never a join the planner may turn into a
 * scan of the whole index (products_merged_into_idx holds every merged product).
 */
export const approvedInScopeSql = (columns: string, where = "") => `SELECT ${columns} FROM product_reviews r
       WHERE r.status='approved' AND r.product_id=ANY(ARRAY(SELECT id FROM items))${where}
       UNION SELECT ${columns} FROM product_reviews r
       WHERE r.status='approved' AND r.master_product_id IS NOT NULL AND r.master_product_id=ANY(ARRAY(SELECT id FROM masters))${where}
        AND NOT EXISTS (SELECT 1 FROM product_sources l WHERE l.supplier_item_id=r.product_id)`;

/** The statement of the read ($1 item id, $2 limit, $3 offset); the test explains this exact text. */
export const reviewsSql = `WITH ${reviewScopeSql},
     approved AS MATERIALIZED (${approvedInScopeSql("r.id,r.rating,r.title,r.body,r.display_name,r.created_at")})
     SELECT s.total,s.average,p.id,p.rating,p.title,p.body,p.display_name,p.created_at
     FROM (SELECT count(*)::int AS total,avg(rating)::float8 AS average FROM approved) s
     LEFT JOIN LATERAL (SELECT * FROM approved ORDER BY created_at DESC,id LIMIT $2 OFFSET $3) p ON true`;

type Row = Partial<ProductReview> & { total: number; average: number | null };

/**
 * The approved reviews shown on a product's page, newest first (one order for every rating). A review belongs to the
 * order line's key, a supplier item id, so the item and every sibling source of its product count, and so do reviews of
 * deleted supplier rows through the master stored at approval (#1728). A page past the end returns the last one; no
 * approved review gives null. Only public columns are read.
 */
export async function getProductReviews(itemId: string, page: number): Promise<ProductReviews | null> {
  const read = (number: number) => db.query<Row>(
    reviewsSql,
    [itemId, productReviewPageSize, (number - 1) * productReviewPageSize]);
  let result = await read(page);
  const total = result.rows[0]?.total ?? 0;
  if (total === 0) return null;
  const pages = Math.ceil(total / productReviewPageSize);
  const shown = Math.min(page, pages);
  if (shown !== page) result = await read(shown);
  const rows = result.rows.flatMap(row => row.id ? [{ id: row.id, rating: row.rating!, title: row.title!, body: row.body!, display_name: row.display_name!, created_at: row.created_at! }] : []);
  return { total, average: result.rows[0].average ?? 0, page: shown, pages, rows };
}
