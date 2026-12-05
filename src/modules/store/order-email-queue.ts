import "server-only";
import type { PoolClient } from "pg";
import { REVIEW_INVITE_AFTER_DAYS, REVIEW_INVITE_WINDOW_DAYS, type OrderEmailKind } from "./order-email-state";
import { reviewableOrderSql } from "./review-rules";

// Kept free of mail and payments so order-cancel.ts and the shipping steps can queue without import cycles (#1036).

/**
 * Queues an order email in the caller's transaction, next to the state change it reports. Partner orders (#426) get
 * none: the partner informs its own customer. A second call for the same order and kind does nothing.
 */
export async function queueOrderEmail(client: Pick<PoolClient, "query">, orderId: string, kind: OrderEmailKind) {
  await client.query(`INSERT INTO commerce_order_emails(order_id,kind) SELECT o.id,$2 FROM commerce_orders o
    WHERE o.id=$1 AND o.owner_kind<>'partner' ON CONFLICT DO NOTHING`, [orderId, kind]);
}

/**
 * Queues the review rejection email (#1721) in the moderation transaction. Unlike queueOrderEmail it puts an existing
 * row back to pending with a fresh day, since every rejection that changes a review is reported; delivery builds the
 * email from the order's rejected reviews not yet reported (reject_notified_at), so a repeat sends nothing new.
 */
export async function queueReviewRejectedEmail(client: Pick<PoolClient, "query">, orderId: string) {
  await client.query(`INSERT INTO commerce_order_emails(order_id,kind) SELECT o.id,'review_rejected' FROM commerce_orders o
    WHERE o.id=$1 AND o.owner_kind<>'partner'
    ON CONFLICT (order_id,kind) DO UPDATE SET status='pending',attempts=0,claimed_at=NULL,last_error=NULL,created_at=now(),
      requeued_at=NULL,requeued_by=NULL`, [orderId]);
}

/**
 * Queues the review invitation (#1718) for up to `limit` orders, oldest delivery first: reviewable orders (delivered, not
 * a partner's) delivered at or after the rollout cut-off, 7 to 30 days ago, that never had an invitation row. The row is
 * the permanent record that the order was decided, so a sent, skipped or given-up invitation is never queued again.
 * Returns the number of rows queued.
 */
export async function queueDueReviewInvitations(client: Pick<PoolClient, "query">, limit = 10) {
  const result = await client.query(`INSERT INTO commerce_order_emails(order_id,kind)
    SELECT o.id,'review_invite' FROM commerce_orders o CROSS JOIN commerce_review_invite_rollout c
    WHERE ${reviewableOrderSql} AND o.delivered_at >= c.starts_at
      AND o.delivered_at <= now()-make_interval(days=>$1) AND o.delivered_at > now()-make_interval(days=>$2)
      AND NOT EXISTS (SELECT 1 FROM commerce_order_emails e WHERE e.order_id=o.id AND e.kind='review_invite')
    ORDER BY o.delivered_at,o.id LIMIT $3
    ON CONFLICT (order_id,kind) DO NOTHING`, [REVIEW_INVITE_AFTER_DAYS, REVIEW_INVITE_WINDOW_DAYS, limit]);
  return result.rowCount ?? 0;
}
