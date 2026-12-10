import "server-only";
// The page checks the admin session; kept free of it so tests can run the queries (like admin/restock.ts).
import { db } from "@/lib/db";
import { catalogRowsByIdsSql, storefrontCatalogSql } from "@/modules/store/catalog";
import { guestCartLineKeepDays } from "@/modules/store/cart-retention";
import { handledPaymentSql } from "@/modules/store/payment-states";
import { storefrontCompanies } from "@/modules/suppliers/storefront-sources";

/**
 * Abandoned-cart report (#1866). A cart line is abandoned once it has sat in the cart for `abandonedAfterHours` since
 * the product first entered it (commerce_cart_items.added_at): checkout deletes purchased lines, so a line still there
 * was not bought. A line the shopper removed is gone and not counted. Only totals and per-product counts leave this
 * module: no owner id, e-mail or per-cart row.
 */
// The longest period is how long expired guest carts' lines are kept (cart-retention.ts).
export const cartReportPeriods = [7, 30, guestCartLineKeepDays] as const;
export type CartReportPeriod = (typeof cartReportPeriods)[number];
export const abandonedAfterHours = 24;
export const cartReportLimit = 200;

export type AbandonedProduct = {
  product_id: string; name: string; display_brand: string; code: string; price_kurus: number | null; available: boolean;
  carts: number; quantity: number; last_added: Date;
};
export type CartTotals = {
  abandoned_carts: number; abandoned_quantity: number; paid_orders: number; converted_owners: number; abandoned_only: number;
};

// Lines added within the period ($days) and older than the abandonment threshold ($hours).
const linesCte = (days: string, hours: string) => `lines AS MATERIALIZED (
  SELECT owner_kind,owner_id,product_id,quantity,added_at FROM commerce_cart_items
  WHERE added_at >= now() - make_interval(days=>${days}::int) AND added_at < now() - make_interval(hours=>${hours}::int))`;

/** The most-abandoned products of the period: in how many carts they sit, how many pieces, and their current price. */
export async function loadAbandonedProducts(days: CartReportPeriod): Promise<AbandonedProduct[]> {
  // The priced rows by id array, read once (catalogRowsByIdsSql, #1158): joining the view directly re-runs its import step.
  // A product no longer on sale keeps its name from the storefront catalog (unavailable products, #475) when it is
  // still listed there; only the ids the saleable read missed are looked up.
  return (await db.query<AbandonedProduct>(`WITH ${linesCte("$2", "$3")},
   top AS MATERIALIZED (SELECT product_id,count(*)::int AS carts,sum(quantity)::int AS quantity,max(added_at) AS last_added
    FROM lines GROUP BY product_id ORDER BY carts DESC,quantity DESC,product_id LIMIT ${cartReportLimit}),
   priced AS MATERIALIZED (${catalogRowsByIdsSql("ARRAY(SELECT product_id FROM top)")}),
   listed AS MATERIALIZED (${catalogRowsByIdsSql("ARRAY(SELECT product_id FROM top WHERE product_id NOT IN (SELECT id FROM priced))", storefrontCatalogSql)})
   SELECT t.product_id::text,COALESCE(p.name,l.name,'Ürün artık satışta değil') AS name,
    COALESCE(p.display_brand,l.display_brand,'') AS display_brand,COALESCE(p.code,l.code,'') AS code,
    p.price_kurus,COALESCE(p.available,false) AS available,t.carts,t.quantity,t.last_added
   FROM top t LEFT JOIN priced p ON p.id=t.product_id LEFT JOIN listed l ON l.id=t.product_id
   ORDER BY t.carts DESC,t.quantity DESC,t.product_id`, [storefrontCompanies(), days, abandonedAfterHours])).rows;
}

/**
 * The period's totals in one statement. Paid orders are store orders (account or guest; partner orders never come from
 * a cart) whose online payment went through (`paid_at`, also when it was refunded later: the cart still converted) or
 * that are in a handled payment state without one (legacy offline 'none'; payment-states.ts), counted by when they were
 * paid, or placed for the legacy ones.
 * A cart owner converted when they have such an order in the period; `abandoned_only` owners left lines and did not.
 */
export async function loadCartTotals(days: CartReportPeriod): Promise<CartTotals> {
  return (await db.query<CartTotals>(`WITH ${linesCte("$1", "$2")},
   owners AS (SELECT DISTINCT owner_kind,owner_id FROM lines),
   paid AS MATERIALIZED (SELECT owner_kind,owner_id FROM commerce_orders
    WHERE owner_kind IN ('account','guest') AND (paid_at IS NOT NULL OR payment_status IN ${handledPaymentSql})
     AND COALESCE(paid_at,created_at) >= now() - make_interval(days=>$1::int))
   SELECT (SELECT count(*) FROM owners)::int AS abandoned_carts,
    (SELECT COALESCE(sum(quantity),0) FROM lines)::int AS abandoned_quantity,
    (SELECT count(*) FROM paid)::int AS paid_orders,
    (SELECT count(*) FROM (SELECT DISTINCT owner_kind,owner_id FROM paid) d)::int AS converted_owners,
    (SELECT count(*) FROM owners o WHERE NOT EXISTS (SELECT 1 FROM paid p WHERE p.owner_kind=o.owner_kind AND p.owner_id=o.owner_id))::int AS abandoned_only`,
  [days, abandonedAfterHours])).rows[0];
}

/** Cart → order rate: owners with a paid order over them plus owners who only abandoned; null without either. */
export function cartConversionRate(converted: number, abandonedOnly: number): number | null {
  const total = converted + abandonedOnly;
  return total ? converted / total : null;
}
