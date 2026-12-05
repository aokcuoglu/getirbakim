import "server-only";
import type { PoolClient } from "pg";
import { db } from "@/lib/db";
import { ttlCache } from "@/lib/ttl-cache";
import { bumpDiscountGeneration, discountGeneration, partnerDiscountTtlMs } from "./discounts";
import { lockPartnerOrders } from "./limits";
import { PartnerOrderError } from "./quotes";

/**
 * Per-partner mandatory X-Partner-Customer-Id (#1537), set in /yonetim/partnerler/musteriler and stored on
 * partner_settings.customer_ref_required. When on, products, order-quotes and orders without the header answer 400
 * VALIDATION_ERROR, so no order is priced with the partner rate by mistake. Off (default) = optional, as before (#1207).
 */
type Connection = Pick<PoolClient, "query">;

export type CustomerRefRequirement = { at: Date | null; by: string | null };

/** Whether the partner must send X-Partner-Customer-Id; a partner without a settings row does not. */
export async function customerRefRequired(partner: string, connection: Connection = db) {
  const { rowCount } = await connection.query("SELECT 1 FROM partner_settings WHERE partner_code=$1 AND customer_ref_required", [partner]);
  return Boolean(rowCount);
}

/** Throws VALIDATION_ERROR (400) when the header is missing (`customerRef` null) and the partner must send it. */
export async function assertCustomerRef(partner: string, customerRef: string | null, connection: Connection = db) {
  if (customerRef != null) return;
  if (await customerRefRequired(partner, connection)) throw new PartnerOrderError("VALIDATION_ERROR", "X-Partner-Customer-Id is required.", 400);
}

const cachedRequired = ttlCache<boolean>(partnerDiscountTtlMs, 100, Date.now, "partner-customer-required");

/** Like customerRefRequired for the products endpoint: at most partnerDiscountTtlMs old in other processes. */
export function cachedCustomerRefRequired(partner: string) {
  return cachedRequired(`${discountGeneration()}:${partner}`, () => customerRefRequired(partner));
}

/**
 * Turns the requirement on or off under the partner's order lock, so an order being placed sees either state. Setting
 * the value it already has keeps the first change's time and admin.
 */
export async function setCustomerRefRequired(partner: string, required: boolean, adminId: string | null) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await lockPartnerOrders(client, partner);
    // Switching off needs no row: a partner without one is already optional.
    const exists = required || (await client.query("SELECT 1 FROM partner_settings WHERE partner_code=$1", [partner])).rowCount;
    if (exists) {
      await client.query(`INSERT INTO partner_settings(partner_code,customer_ref_required,customer_ref_required_at,customer_ref_required_by) VALUES($1,$2,now(),$3)
        ON CONFLICT(partner_code) DO UPDATE SET customer_ref_required=excluded.customer_ref_required,
          customer_ref_required_at=now(),customer_ref_required_by=excluded.customer_ref_required_by
        WHERE partner_settings.customer_ref_required IS DISTINCT FROM excluded.customer_ref_required`, [partner, required, adminId]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  bumpDiscountGeneration();
}

/** Partners among `partners` that must send the header, with when and by whom; optional partners have no entry. */
export async function customerRefRequirements(partners: string[], connection: Connection = db) {
  const { rows } = await connection.query<{ partner_code: string; at: Date | null; by: string | null }>(
    `SELECT s.partner_code,s.customer_ref_required_at AS at,COALESCE(NULLIF(a.name,''),a.email) AS by
     FROM partner_settings s LEFT JOIN accounts a ON a.id=s.customer_ref_required_by
     WHERE s.partner_code=ANY($1::text[]) AND s.customer_ref_required`, [partners]);
  return new Map<string, CustomerRefRequirement>(rows.map(row => [row.partner_code, { at: row.at, by: row.by }]));
}
