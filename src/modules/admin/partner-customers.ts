import "server-only";
import { db } from "@/lib/db";
import { sortOrder } from "@/lib/table-sort";
import { requireAdmin } from "@/modules/auth/session";
import { maxPartnerCustomers } from "@/modules/partner/customers";
import { customerRefRequirements } from "@/modules/partner/customer-required";
import { panelDiscounts } from "@/modules/partner/discounts";
import { knownPartners } from "@/modules/partner/limits";
import { partnerDiscountEnv, resolveCustomerDiscount, type CustomerDiscount, resolvePartnerDiscount, resolvePartnerDiscountBps } from "@/modules/partner/pricing";
import { customerRateFilters } from "./partner-input";

/** /yonetim/partnerler/musteriler (#1535): the customers a partner names in X-Partner-Customer-Id, with their rates. */
export const partnerCustomersPageSize = 50;
const historyLimit = 50;

export type PartnerCustomerRow = {
  id: string; ref: string; label: string; discountBps: number | null; firstSeenAt: Date; lastSeenAt: Date; orders: number; lastOrderAt: Date | null;
  effective: CustomerDiscount;
};
export type PartnerCustomerChange = { ref: string; label: string; oldBps: number | null; newBps: number | null; changedBy: string | null; changedAt: Date };

/** `%` and `_` typed in the search box match themselves. */
const likePattern = (text: string) => `%${text.replace(/[%_\\]/g, "\\$&")}%`;

/** Per partner: how many customers are registered (the partners page). */
export async function partnerCustomerCounts(codes: string[]) {
  const { rows } = await db.query<{ partner_code: string; customers: number }>(
    "SELECT partner_code,count(*)::int AS customers FROM partner_customers WHERE partner_code=ANY($1::text[]) GROUP BY 1", [codes]);
  return new Map(rows.map(row => [row.partner_code, row.customers]));
}

/** A registered customer's own rate now (null = follows the partner's); undefined when it is not registered. */
export async function customerOwnRate(partner: string, ref: string) {
  const { rows } = await db.query<{ discount_bps: number | null }>("SELECT discount_bps FROM partner_customers WHERE partner_code=$1 AND external_ref=$2", [partner, ref]);
  return rows[0] ? rows[0].discount_bps : undefined;
}

/** The last discount changes of one partner's customers, newest first. */
async function customerDiscountChanges(partner: string): Promise<PartnerCustomerChange[]> {
  const { rows } = await db.query<{ ref: string; label: string | null; old_bps: number | null; new_bps: number | null; changed_by: string | null; changed_at: Date }>(
    `SELECT ch.customer_ref AS ref,c.label,ch.old_discount_bps AS old_bps,ch.new_discount_bps AS new_bps,
      COALESCE(NULLIF(a.name,''),a.email) AS changed_by,ch.changed_at
     FROM partner_customer_discount_changes ch LEFT JOIN accounts a ON a.id=ch.changed_by
      LEFT JOIN partner_customers c ON c.partner_code=ch.partner_code AND c.external_ref=ch.customer_ref
     WHERE ch.partner_code=$1 ORDER BY ch.changed_at DESC,ch.id DESC LIMIT ${historyLimit}`, [partner]);
  return rows.map(row => ({ ref: row.ref, label: row.label ?? "", oldBps: row.old_bps, newBps: row.new_bps, changedBy: row.changed_by, changedAt: row.changed_at }));
}

export async function adminPartnerCustomers(params: Record<string, string | undefined>) {
  await requireAdmin();
  const { codes } = await knownPartners();
  const partner = params.partner && codes.includes(params.partner) ? params.partner : codes[0] ?? null;
  const q = (params.q ?? "").trim().slice(0, 80);
  const rate = params.rate && Object.hasOwn(customerRateFilters, params.rate) ? params.rate as keyof typeof customerRateFilters : "";
  const base = { partners: codes, partner, filters: { q, rate }, summary: { registered: 0, rated: 0, cap: maxPartnerCustomers, unregisteredRefs: 0, unregisteredOrders: 0 } };
  if (!partner) return { ...base, customers: [] as PartnerCustomerRow[], page: 1, pages: 1, total: 0, partnerDiscount: resolvePartnerDiscount(null, 0), changes: [] as PartnerCustomerChange[], required: { on: false, at: null as Date | null, by: null as string | null } };

  const where = ["c.partner_code=$1"];
  const values: unknown[] = [partner];
  if (q) { values.push(likePattern(q)); where.push(`(c.external_ref ILIKE $${values.length} ESCAPE '\\' OR c.label ILIKE $${values.length} ESCAPE '\\')`); }
  if (rate === "own") where.push("c.discount_bps IS NOT NULL");
  if (rate === "default") where.push("c.discount_bps IS NULL");
  const filter = where.join(" AND ");
  const [panel, requirements] = await Promise.all([panelDiscounts([partner]), customerRefRequirements([partner])]);
  const requirement = requirements.get(partner);
  const fallbackBps = resolvePartnerDiscountBps(process.env[partnerDiscountEnv]);
  const partnerDiscount = resolvePartnerDiscount(panel.get(partner), fallbackBps);
  // Sorted by the rate the column shows: a customer without its own rate counts at the partner's (a resolved integer, never URL input).
  const order = sortOrder(params, { ref: "c.external_ref", label: "NULLIF(c.label,'')", rate: `COALESCE(c.discount_bps,${Math.trunc(partnerDiscount.discountBps)})`, first: "c.first_seen_at", last: "c.last_seen_at",
    orders: "COALESCE(o.orders,0)" }, "c.last_seen_at DESC, c.id DESC");

  // The order aggregates scan only the partner's referenced orders (commerce_orders_partner_customer_idx); cancelled ones are left out.
  const [summary, unregistered, count] = await Promise.all([
    db.query<{ registered: number; rated: number }>("SELECT count(*)::int AS registered,count(discount_bps)::int AS rated FROM partner_customers WHERE partner_code=$1", [partner]),
    db.query<{ refs: number; orders: number }>(`SELECT count(DISTINCT o.partner_customer_ref)::int AS refs,count(*)::int AS orders FROM commerce_orders o
      WHERE o.owner_kind='partner' AND o.owner_id=$1 AND o.partner_customer_ref IS NOT NULL AND o.status<>'cancelled'
       AND NOT EXISTS (SELECT 1 FROM partner_customers c WHERE c.partner_code=o.owner_id AND c.external_ref=o.partner_customer_ref)`, [partner]),
    db.query<{ total: number }>(`SELECT count(*)::int AS total FROM partner_customers c WHERE ${filter}`, values),
  ]);
  const total = count.rows[0].total;
  const pages = Math.max(1, Math.ceil(total / partnerCustomersPageSize));
  const requested = Number(params.page);
  const page = Number.isSafeInteger(requested) ? Math.min(Math.max(requested, 1), pages) : 1;
  const rows = await db.query<{ id: string; ref: string; label: string; discount_bps: number | null; first_seen_at: Date; last_seen_at: Date; orders: number | null; last_order_at: Date | null }>(
    `SELECT c.id::text,c.external_ref AS ref,c.label,c.discount_bps,c.first_seen_at,c.last_seen_at,o.orders,o.last_order_at
     FROM partner_customers c LEFT JOIN (SELECT partner_customer_ref AS ref,count(*)::int AS orders,max(created_at) AS last_order_at FROM commerce_orders
       WHERE owner_kind='partner' AND owner_id=$1 AND partner_customer_ref IS NOT NULL AND status<>'cancelled' GROUP BY 1) o ON o.ref=c.external_ref
     WHERE ${filter} ORDER BY ${order} LIMIT ${partnerCustomersPageSize} OFFSET ${(page - 1) * partnerCustomersPageSize}`, values);
  const changes = await customerDiscountChanges(partner);
  const panelBps = panel.get(partner);
  return {
    ...base, page, pages, total, changes,
    summary: { ...base.summary, registered: summary.rows[0].registered, rated: summary.rows[0].rated, unregisteredRefs: unregistered.rows[0].refs, unregisteredOrders: unregistered.rows[0].orders },
    partnerDiscount, required: { on: Boolean(requirement), at: requirement?.at ?? null, by: requirement?.by ?? null },
    customers: rows.rows.map((row): PartnerCustomerRow => ({ id: row.id, ref: row.ref, label: row.label, discountBps: row.discount_bps, firstSeenAt: row.first_seen_at, lastSeenAt: row.last_seen_at,
      orders: row.orders ?? 0, lastOrderAt: row.last_order_at, effective: resolveCustomerDiscount(row.discount_bps, panelBps, fallbackBps) })),
  };
}
