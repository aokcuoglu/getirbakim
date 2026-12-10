import type { Pool } from "pg";

/**
 * How long an expired guest cart's lines stay (#1866): the abandoned-cart report's longest period
 * (cartReportPeriods in src/modules/admin/cart-report.ts reads it), so a guest abandonment is counted in every window.
 * Kept import-free: the nightly script runs without the react-server condition.
 */
export const guestCartLineKeepDays = 90;

/**
 * Deletes the lines of expired guest carts once they leave the report's longest period (#1866): a guest cart lives 30
 * days (guest_carts.expires_at) and nothing reads its lines afterwards except the report. Lines without `added_at`
 * (from before the column) count nowhere and go with the expired cart. The guest_carts row stays: it still grants the
 * guest session access to earlier guest orders. Account carts and live guest carts are not touched.
 */
export async function pruneExpiredGuestCartLines(pool: Pick<Pool, "query">) {
  const deleted = await pool.query(`DELETE FROM commerce_cart_items c USING guest_carts g
   WHERE c.owner_kind='guest' AND c.owner_id=g.token_hash AND g.expires_at < now()
    AND (c.added_at IS NULL OR c.added_at < now() - make_interval(days=>$1::int))`, [guestCartLineKeepDays]);
  return deleted.rowCount ?? 0;
}
