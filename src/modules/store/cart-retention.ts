import type { Pool } from "pg";

/**
 * Deletes the lines of expired guest carts (#1866): a guest cart lives 30 days (guest_carts.expires_at) and nothing
 * reads its lines afterwards, so the abandoned-cart report would otherwise count them forever. The guest_carts row
 * stays: it still grants the guest session access to earlier guest orders. Account carts are not touched.
 */
export async function pruneExpiredGuestCartLines(pool: Pick<Pool, "query">) {
  const deleted = await pool.query(`DELETE FROM commerce_cart_items c USING guest_carts g
   WHERE c.owner_kind='guest' AND c.owner_id=g.token_hash AND g.expires_at < now()`);
  return deleted.rowCount ?? 0;
}
