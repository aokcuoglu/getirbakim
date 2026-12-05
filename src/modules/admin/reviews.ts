import "server-only";
import { db } from "@/lib/db";
import { requireAdmin } from "@/modules/auth/session";
import { sortOrder } from "@/lib/table-sort";
import { queueReviewRejectedEmail } from "@/modules/store/order-email-queue";
import type { ReviewStatus } from "@/modules/store/review-text";
import { approvedInScopeSql, productReviewScopeSql } from "@/modules/store/product-reviews.server";
import { REVIEW_PUBLISHED_KEEP_MONTHS } from "@/modules/store/review-retention";

// Moderation queue of verified-purchase reviews (#1716). Nothing is published until an admin approves it here.

export const reviewPageSize = 50;
export type ReviewFilter = ReviewStatus | "all";
export type ReviewRow = {
  id: string; order_id: string; product_id: string; order_number: string; code: string; name: string;
  version: string; rating: number; title: string; body: string; display_name: string; status: ReviewStatus; reject_reason: string | null; created_at: Date;
};

/** One page of reviews, newest first unless a header sort is given (`created`, `rating`). */
export async function loadReviews({ status, page, sort, dir }: { status: ReviewFilter; page: number; sort?: string; dir?: string }) {
  await requireAdmin();
  const order = sortOrder({ sort, dir }, { created: "r.created_at", rating: "r.rating" }, "r.created_at DESC, r.id");
  const { rows } = await db.query<ReviewRow & { total: number }>(
    `SELECT r.id,r.order_id,r.product_id,o.number::text AS order_number,i.code,i.name,r.rating,r.title,r.body,r.display_name,r.status,
       r.reject_reason,r.created_at,r.updated_at::text AS version,count(*) OVER()::int AS total
     FROM product_reviews r
     JOIN commerce_orders o ON o.id=r.order_id
     JOIN commerce_order_items i ON i.order_id=r.order_id AND i.product_id=r.product_id
     WHERE ($1::text='all' OR r.status=$1)
     ORDER BY ${order} LIMIT $2 OFFSET $3`,
    [status, reviewPageSize, (Math.max(1, page) - 1) * reviewPageSize]);
  const total = rows[0]?.total ?? 0;
  return { rows, total, pages: Math.max(1, Math.ceil(total / reviewPageSize)) };
}

/** Review counts per status, for the filter and the sidebar. */
export async function reviewCounts(): Promise<Record<ReviewFilter, number>> {
  await requireAdmin();
  const { rows } = await db.query<{ status: ReviewStatus; count: number }>("SELECT status,count(*)::int AS count FROM product_reviews GROUP BY status");
  const counts = { pending: 0, approved: 0, rejected: 0, all: 0 };
  for (const row of rows) { counts[row.status] = row.count; counts.all += row.count; }
  return counts;
}

/** Reviews waiting for a decision. */
export async function reviewPendingCount() {
  await requireAdmin();
  return (await db.query<{ count: number }>("SELECT count(*)::int AS count FROM product_reviews WHERE status='pending'")).rows[0].count;
}

/**
 * The master product's approved reviews younger than REVIEW_PUBLISHED_KEEP_MONTHS since their approval, counted as its
 * store page counts them (#1728): while there is one, hiding the product keeps its page as a "no longer sold" page.
 */
export async function recentApprovedReviewCount(productId: string) {
  await requireAdmin();
  return (await db.query<{ count: number }>(`WITH ${productReviewScopeSql}
    SELECT count(*)::int AS count FROM (${approvedInScopeSql("r.id", " AND r.moderated_at > now() - make_interval(months => $2::int)")}) recent`,
  [productId, REVIEW_PUBLISHED_KEEP_MONTHS])).rows[0].count;
}

/**
 * Approves or rejects a review (an approved one may still be rejected later, a rejected one approved). The caller is the
 * admin action, which has checked the session and passes the admin's id. Null when the review is missing or already has
 * this decision, or when the buyer changed it since the admin loaded the list (`version` is the row's updated_at as shown);
 * the history records who decided and why. A rejection queues the buyer's email (#1721) in the same transaction and
 * marks the review as not yet reported; the caller sends it after the response. An approval stores the item's current
 * master product (#1728), so the review stays on that product's page once the supplier row is deleted; without a link
 * the earlier value is kept. Returns the review's order id.
 */
export async function moderateReview(id: string, decision: "approved" | "rejected", reason: string | null, adminId: string, version: string): Promise<{ orderId: string } | null> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const changed = (await client.query<{ orderId: string }>(
      `UPDATE product_reviews SET status=$2,reject_reason=$3,moderated_by=$4,moderated_at=now(),updated_at=now(),reject_notified_at=NULL,
       master_product_id=CASE WHEN $2='approved' THEN COALESCE((SELECT s.product_id FROM product_sources s WHERE s.supplier_item_id=product_reviews.product_id),master_product_id)
        ELSE master_product_id END
       WHERE id=$1 AND status<>$2 AND updated_at::text=$5 RETURNING order_id::text AS "orderId"`,
      [id, decision, decision === "rejected" ? reason : null, adminId, version])).rows[0];
    if (!changed) { await client.query("ROLLBACK"); return null; }
    await client.query("INSERT INTO product_review_events(review_id,action,actor,reason) VALUES($1,$2,$3,$4)",
      [id, decision === "approved" ? "approved" : "rejected", adminId, decision === "rejected" ? reason : null]);
    if (decision === "rejected") await queueReviewRejectedEmail(client, changed.orderId);
    await client.query("COMMIT");
    return { orderId: changed.orderId };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Permanently deletes a review and its history (cascade) on the customer's erasure request (#1719). No version check:
 * erasure wins over a concurrent edit. Returns the order id and the status it had, or null when it no longer exists.
 * The admin action has checked the session.
 */
export async function deleteReview(id: string) {
  const { rows } = await db.query<{ orderId: string; status: ReviewStatus }>(
    'DELETE FROM product_reviews WHERE id=$1 RETURNING order_id::text AS "orderId", status', [id]);
  return rows[0] ?? null;
}
