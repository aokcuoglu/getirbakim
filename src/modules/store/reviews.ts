import "server-only";
import { db } from "@/lib/db";
import { maskReviewerName, reviewableOrderSql, type ReviewInput, type ReviewStatus } from "./review-rules";

// Verified-purchase reviews (#1716). No session is read here: the caller (a Server Action) has already decided that this
// visitor may act on the order. Nothing in this module publishes a review; approval is an admin step (admin/reviews.ts).

export type OrderReviewLine = {
  product_id: string; code: string; name: string;
  review: { rating: number; title: string; body: string; status: ReviewStatus; reject_reason: string | null; show_first_name: boolean; display_name: string } | null;
};

/** The order's lines with this buyer's review of each, if any. */
export async function orderReviewLines(orderId: string): Promise<OrderReviewLine[]> {
  const { rows } = await db.query<{
    product_id: string; code: string; name: string; rating: number | null; title: string | null; body: string | null;
    status: ReviewStatus | null; reject_reason: string | null; show_first_name: boolean | null; display_name: string | null;
  }>(`SELECT i.product_id,i.code,i.name,r.rating,r.title,r.body,r.status,r.reject_reason,r.show_first_name,r.display_name
    FROM commerce_order_items i LEFT JOIN product_reviews r ON r.order_id=i.order_id AND r.product_id=i.product_id
    WHERE i.order_id=$1 ORDER BY i.code,i.product_id`, [orderId]);
  return rows.map(row => ({
    product_id: row.product_id, code: row.code, name: row.name,
    review: row.rating !== null && row.status !== null ? {
      rating: row.rating, title: row.title ?? "", body: row.body ?? "", status: row.status, reject_reason: row.reject_reason,
      show_first_name: Boolean(row.show_first_name), display_name: row.display_name ?? "",
    } : null,
  }));
}

export type SaveReviewResult = "saved" | "ineligible" | "locked";

/**
 * Creates or edits the review of one order line. Only a delivered, non-partner, non-refunded order's own lines qualify
 * ("ineligible" otherwise). A pending or rejected review is replaced and goes back to pending; an approved one is frozen
 * ("locked"). The reviewer name is masked from the order's customer name and stored with the review.
 */
export async function saveReview(input: ReviewInput): Promise<SaveReviewResult> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // FOR SHARE: the order cannot change (refund, cancel) between the eligibility check and the write.
    const order = (await client.query<{ customer_name: string }>("SELECT customer_name FROM commerce_orders WHERE id=$1 FOR SHARE", [input.orderId])).rows[0];
    if (!order) { await client.query("ROLLBACK"); return "ineligible"; }
    const displayName = maskReviewerName(order.customer_name, input.showFirstName);
    const saved = (await client.query<{ id: string; inserted: boolean }>(
      `INSERT INTO product_reviews(order_id,product_id,rating,title,body,display_name,show_first_name)
       SELECT o.id,i.product_id,$3,$4,$5,$6,$7 FROM commerce_orders o JOIN commerce_order_items i ON i.order_id=o.id
       WHERE o.id=$1 AND i.product_id=$2 AND ${reviewableOrderSql}
       ON CONFLICT (order_id,product_id) DO UPDATE SET rating=EXCLUDED.rating,title=EXCLUDED.title,body=EXCLUDED.body,
        show_first_name=EXCLUDED.show_first_name,display_name=EXCLUDED.display_name,status='pending',reject_reason=NULL,
        moderated_by=NULL,moderated_at=NULL,updated_at=now()
       WHERE product_reviews.status<>'approved'
        AND (product_reviews.status<>'pending' OR (product_reviews.rating,product_reviews.title,product_reviews.body,
          product_reviews.show_first_name,product_reviews.display_name) IS DISTINCT FROM
          (EXCLUDED.rating,EXCLUDED.title,EXCLUDED.body,EXCLUDED.show_first_name,EXCLUDED.display_name))
       RETURNING id,(xmax=0) AS inserted`,
      [input.orderId, input.productId, input.rating, input.title, input.body, displayName, input.showFirstName])).rows[0];
    if (!saved) {
      // Nothing written: the line does not qualify, holds an approved review, or is pending with the same content
      // (no edit, no event: the queue position and history stay as they were).
      const current = (await client.query<{ status: ReviewStatus }>(
        `SELECT r.status FROM product_reviews r JOIN commerce_orders o ON o.id=r.order_id
         WHERE r.order_id=$1 AND r.product_id=$2 AND ${reviewableOrderSql}`, [input.orderId, input.productId])).rows[0]?.status;
      await client.query("ROLLBACK");
      return current === "approved" ? "locked" : current === "pending" ? "saved" : "ineligible";
    }
    await client.query("INSERT INTO product_review_events(review_id,action) VALUES($1,$2)", [saved.id, saved.inserted ? "submitted" : "edited"]);
    await client.query("COMMIT");
    return "saved";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
