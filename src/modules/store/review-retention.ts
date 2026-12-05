import type { Pool } from "pg";

// Retention of unpublished reviews (#1719). Pending and rejected reviews are deleted this many months after their last
// update, with their events (ON DELETE CASCADE). The legal pages (KVKK Aydınlatma, Gizlilik) state "6 ay": change both
// together. Approved reviews are never purged here.
export const REVIEW_UNPUBLISHED_KEEP_MONTHS = 6;
export const REVIEW_PURGE_BATCH = 500;
/**
 * Published reviews of a product the store no longer sells (#1728): its page stays reachable as a "no longer sold" page
 * while an approved review is younger than this many months since its approval. Ticari Reklam ve Haksız Ticari
 * Uygulamalar Yönetmeliği m. 28/B(4) keeps published reviews visible, and the legal pages promise "en az bir yıl ve
 * ürün sitede yer aldığı sürece": change both together.
 */
export const REVIEW_PUBLISHED_KEEP_MONTHS = 12;

/** Deletes up to `limit` expired pending/rejected reviews, oldest first; returns how many were deleted. */
export async function pruneUnpublishedReviews(pool: Pick<Pool, "query">, limit: number = REVIEW_PURGE_BATCH) {
  const deleted = await pool.query(
    // MATERIALIZED: a LIMIT subquery joined in USING can be re-run by the planner and delete more than `limit` rows.
    `WITH old AS MATERIALIZED (
       SELECT id FROM product_reviews
       WHERE status IN ('pending','rejected') AND updated_at < now() - make_interval(months=>$1::int)
       ORDER BY updated_at LIMIT $2 FOR UPDATE SKIP LOCKED
     )
     DELETE FROM product_reviews r USING old
     WHERE r.id=old.id AND r.status IN ('pending','rejected') AND r.updated_at < now() - make_interval(months=>$1::int)`,
    [REVIEW_UNPUBLISHED_KEEP_MONTHS, limit]);
  return deleted.rowCount ?? 0;
}

/** Drains every expired pending/rejected review in batches of `batch`; returns the total deleted. */
export async function pruneAllUnpublishedReviews(pool: Pick<Pool, "query">, batch: number = REVIEW_PURGE_BATCH) {
  let total = 0;
  for (let deleted = batch; deleted === batch;) { deleted = await pruneUnpublishedReviews(pool, batch); total += deleted; }
  return total;
}
