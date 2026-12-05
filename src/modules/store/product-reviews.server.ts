import "server-only";
import { db } from "@/lib/db";
import { productReviewPageSize, type ProductReview, type ProductReviews } from "./review-display";

/** The statement of the read ($1 item id, $2 limit, $3 offset); the test explains this exact text. */
export const reviewsSql = `WITH items AS (
       SELECT $1::uuid AS id
       UNION SELECT m.supplier_item_id FROM product_sources s JOIN product_sources m ON m.product_id=s.product_id WHERE s.supplier_item_id=$1::uuid),
     approved AS MATERIALIZED (
       SELECT r.id,r.rating,r.title,r.body,r.display_name,r.created_at FROM product_reviews r
       WHERE r.status='approved' AND r.product_id IN (SELECT id FROM items))
     SELECT s.total,s.average,p.id,p.rating,p.title,p.body,p.display_name,p.created_at
     FROM (SELECT count(*)::int AS total,avg(rating)::float8 AS average FROM approved) s
     LEFT JOIN LATERAL (SELECT * FROM approved ORDER BY created_at DESC,id LIMIT $2 OFFSET $3) p ON true`;

type Row = Partial<ProductReview> & { total: number; average: number | null };

/**
 * The approved reviews shown on a product's page, newest first (one order for every rating). A review belongs to the
 * order line's key, a supplier item id, so the item and every sibling source of its product count. A page past the end
 * returns the last one; no approved review gives null. Only public columns are read.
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
