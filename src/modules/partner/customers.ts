import "server-only";
import type { PoolClient } from "pg";
import { db } from "@/lib/db";
import { ttlCache } from "@/lib/ttl-cache";
import { bumpDiscountGeneration, cachedPanelDiscount, cachedPartnerDiscount, discountGeneration, panelDiscounts, partnerDiscount, partnerDiscountTtlMs } from "./discounts";
import { lockPartnerOrders } from "./limits";
import { resolveCustomerDiscount } from "./pricing";

/**
 * A partner's own customers (#1207): the workshops it names in `X-Partner-Customer-Id` (customer-ref.ts). A reference is
 * registered (partner_customers) the first time any partner endpoint sees it, without a rate, so it gets the partner's
 * discount until /yonetim sets one. The customer's rate overrides the partner's (resolveCustomerDiscount); like the
 * partner's, the products endpoint reads it through a short process cache and quotes and orders read it fresh, the order
 * inside its transaction, so a change between a quote and its order surfaces as PRICE_CHANGED. Every change leaves a
 * partner_customer_discount_changes row. Without a reference everything is exactly the partner's discount (discounts.ts).
 */
type Connection = Pick<PoolClient, "query">;

/**
 * At most this many customers are registered per partner; later references get the partner's discount and are not
 * stored. A soft cap: two first sightings at the same moment may both pass it.
 */
export const maxPartnerCustomers = 5000;
// Partners whose cap was reported in this process: one log line each, not one per request.
const reportedCaps = new Set<string>();

/**
 * Registers the customer when it is new (below the cap) and moves last_seen_at at most once a day. Returns the
 * customer's own rate: null for a new, unrated or unregistered (over the cap) customer.
 */
export async function seePartnerCustomer(partner: string, ref: string, connection: Connection = db): Promise<number | null> {
  const known = (await connection.query<{ discount_bps: number | null; stale: boolean }>(
    "SELECT discount_bps,last_seen_at < now()-interval '1 day' AS stale FROM partner_customers WHERE partner_code=$1 AND external_ref=$2", [partner, ref])).rows[0];
  if (known) {
    if (known.stale) {
      await connection.query("UPDATE partner_customers SET last_seen_at=now() WHERE partner_code=$1 AND external_ref=$2 AND last_seen_at < now()-interval '1 day'", [partner, ref]);
    }
    return known.discount_bps;
  }
  const added = await connection.query(`INSERT INTO partner_customers(partner_code,external_ref)
    SELECT $1,$2 WHERE (SELECT count(*) FROM partner_customers WHERE partner_code=$1) < $3
    ON CONFLICT(partner_code,external_ref) DO NOTHING`, [partner, ref, maxPartnerCustomers]);
  if (added.rowCount) return null;
  // Not inserted: registered meanwhile by another request, or the partner is at the cap.
  const raced = (await connection.query<{ discount_bps: number | null }>(
    "SELECT discount_bps FROM partner_customers WHERE partner_code=$1 AND external_ref=$2", [partner, ref])).rows[0];
  if (raced) return raced.discount_bps;
  if (!reportedCaps.has(partner)) {
    reportedCaps.add(partner);
    console.warn(`[partner/customers] ${partner}: ${maxPartnerCustomers} customers registered; new references get the partner's discount`);
  }
  return null;
}

/** The discount for the partner's customer, read now (quotes, orders); `ref` null is the partner's discount. */
export async function customerDiscount(partner: string, ref: string | null, fallbackBps: number, connection: Connection = db) {
  if (ref == null) return partnerDiscount(partner, fallbackBps, connection);
  // One after the other: `connection` may be the order's transaction client.
  const customerBps = await seePartnerCustomer(partner, ref, connection);
  return resolveCustomerDiscount(customerBps, (await panelDiscounts([partner], connection)).get(partner), fallbackBps);
}

const cachedCustomer = ttlCache<number | null>(partnerDiscountTtlMs, 2000, Date.now, "partner-discount-customer");

/**
 * The discount for the partner's customer on the products endpoint, at most partnerDiscountTtlMs old in other processes.
 * A customer read that fails is logged and answered with the partner's discount: product prices are informational, the
 * quote reads the customer's rate again.
 */
export async function cachedCustomerDiscount(partner: string, ref: string | null, fallbackBps: number) {
  if (ref == null) return cachedPartnerDiscount(partner, fallbackBps);
  let customerBps: number | null = null;
  try {
    customerBps = await cachedCustomer(JSON.stringify([discountGeneration(), partner, ref]), () => seePartnerCustomer(partner, ref));
  } catch (error) {
    console.error(`[partner/customers] ${partner}: customer discount unavailable, partner discount used:`, error instanceof Error ? error.message : error);
  }
  return resolveCustomerDiscount(customerBps, await cachedPanelDiscount(partner), fallbackBps);
}

/**
 * Saves (or with null clears) a registered customer's rate with an audit row of the old and new value, under the
 * partner's order lock like savePartnerDiscount: an order being placed sees either the old or the new rate. Nothing is
 * recorded when the value does not change; an unknown customer is `found: false`.
 */
export async function saveCustomerDiscount(partner: string, ref: string, discountBps: number | null, adminId: string | null) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await lockPartnerOrders(client, partner);
    const old = (await client.query<{ discount_bps: number | null }>(
      "SELECT discount_bps FROM partner_customers WHERE partner_code=$1 AND external_ref=$2 FOR UPDATE", [partner, ref])).rows[0];
    const changed = !!old && old.discount_bps !== discountBps;
    if (changed) {
      await client.query("UPDATE partner_customers SET discount_bps=$3,updated_at=now(),updated_by=$4 WHERE partner_code=$1 AND external_ref=$2",
        [partner, ref, discountBps, adminId]);
      await client.query(`INSERT INTO partner_customer_discount_changes(partner_code,customer_ref,old_discount_bps,new_discount_bps,changed_by)
        VALUES($1,$2,$3,$4,$5)`, [partner, ref, old.discount_bps, discountBps, adminId]);
    }
    await client.query("COMMIT");
    if (changed) bumpDiscountGeneration();
    return { changed, found: !!old };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Renames a registered customer for the panel (at most 120 characters); an unknown customer is `found: false`. */
export async function saveCustomerLabel(partner: string, ref: string, label: string, adminId: string | null) {
  const { rowCount } = await db.query("UPDATE partner_customers SET label=$3,updated_at=now(),updated_by=$4 WHERE partner_code=$1 AND external_ref=$2",
    [partner, ref, label.trim(), adminId]);
  return { found: rowCount === 1 };
}
