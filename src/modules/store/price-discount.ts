import type { PoolClient } from "pg";
import { bestOffer } from "./best-offer";
import { discountDecision, MIN_DISCOUNT_PERCENT, OPEN_LOOKBACK_DAYS, REFERENCE_WINDOW_DAYS, shouldClose, type DiscountDecision } from "./discount-rule";
import { istanbulDay, loadPriceHistory } from "./price-history";
import { storefrontCompanies } from "@/modules/suppliers/storefront-sources";

// Opens and closes the lawful campaign discounts of #1872 (db/price-history.sql, commerce_price_discounts). No server-only
// import: scripts/record-price-history.ts runs this on the AWS operations task without react-server.

export type DiscountResult = { opened: number; closed: number; open: number };

type Row = { id: string; price_kurus: number | null; available: boolean; pricing_snapshot: Record<string, unknown> | null };
type Listing = { id: string; productId: string | null; itemIds: string[]; price: number | null; onSale: boolean; listed: boolean };

/** The same read as catalogSql + catalogRowsByIdsSql (src/modules/store/catalog.ts), without that module's server-only import. */
const rowsSql = `SELECT * FROM (SELECT * FROM commerce_catalog WHERE source='store' OR company=ANY($1::text[])) catalog WHERE catalog.id=ANY($2::uuid[])`;

/** What `listing` sells at, as withBestOffers shows it: its own row, or the best of its grouped offers. */
function listingState(id: string, group: Row[], own: Row | undefined): Pick<Listing, "price" | "onSale" | "listed"> {
  const shown = group.length < 2 ? own : bestOffer(id, group) ?? own;
  return { price: shown?.price_kurus ?? null, onSale: shown?.pricing_snapshot?.price_kind === "sale", listed: own?.price_kurus != null };
}

/**
 * Reconciles the campaign discounts with the catalog as of `at` (all listings, or the campaigns of `productIds`), in one
 * transaction: an open discount whose listing left the catalog, whose campaign ended or whose price reached its reference
 * is closed (shouldClose); a listing on a running campaign without an open discount gets one when the price history
 * proves the lowest price of the 10 days before the campaign began was higher (discountDecision). `dryRun` rolls back.
 */
export async function evaluateDiscounts(client: PoolClient, options: { at?: Date; productIds?: string[]; dryRun?: boolean } = {}): Promise<DiscountResult> {
  const at = options.at ?? new Date();
  const products = options.productIds ?? null;
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL statement_timeout='30s'");
    const open = (await client.query<{ id: string; listing_id: string; reference_kurus: number }>(
      "SELECT id::text,listing_id::text,reference_kurus FROM commerce_price_discounts WHERE closed_at IS NULL AND ($1::uuid[] IS NULL OR product_id=ANY($1))", [products])).rows;
    const campaigns = (await client.query<{ id: string }>(`SELECT DISTINCT COALESCE(po.primary_id,ov.supplier_item_id)::text AS id
      FROM commerce_item_overrides ov LEFT JOIN product_offers po ON po.item_id=ov.supplier_item_id
      WHERE commerce_campaign_price(ov.sale_price_kurus,ov.sale_from,ov.sale_until,$2) IS NOT NULL AND ($1::uuid[] IS NULL OR ov.product_id=ANY($1))`, [products, at])).rows;
    const listingIds = [...new Set([...open.map(row => row.listing_id), ...campaigns.map(row => row.id)])];
    const links = listingIds.length ? (await client.query<{ primary_id: string; item_id: string }>(
      "SELECT primary_id::text,item_id::text FROM product_offers WHERE primary_id=ANY($1::uuid[])", [listingIds])).rows : [];
    const itemIds = [...new Set([...listingIds, ...links.map(link => link.item_id)])];
    const rows = new Map<string, Row>();
    if (itemIds.length) for (const row of (await client.query<Row>(rowsSql, [storefrontCompanies(), itemIds])).rows) rows.set(row.id, row);
    const productOf = new Map((listingIds.length ? (await client.query<{ item_id: string; product_id: string }>(
      "SELECT supplier_item_id::text AS item_id,product_id::text FROM product_sources WHERE supplier_item_id=ANY($1::uuid[])", [listingIds])).rows : [])
      .map(row => [row.item_id, row.product_id]));
    const listing = (id: string): Listing => {
      const members = links.filter(link => link.primary_id === id).map(link => link.item_id);
      const group = members.flatMap(member => rows.get(member) ?? []);
      return { id, productId: productOf.get(id) ?? null, itemIds: [...new Set([id, ...members])], ...listingState(id, group, rows.get(id)) };
    };

    let closed = 0, opened = 0;
    const hadOpen = new Set(open.map(row => row.listing_id));
    for (const discount of open) {
      const state = listing(discount.listing_id);
      const reason = shouldClose({ price: state.price, onSale: state.onSale, listed: state.listed, referenceKurus: discount.reference_kurus });
      if (!reason) continue;
      closed += (await client.query("UPDATE commerce_price_discounts SET closed_at=$2,close_reason=$3,closing_price_kurus=$4 WHERE id=$1 AND closed_at IS NULL",
        [discount.id, at, reason, state.price])).rowCount ?? 0;
    }
    for (const { id } of campaigns) {
      if (hadOpen.has(id)) continue;
      const state = listing(id);
      if (!state.onSale || state.price === null) continue;
      const decision = await decide(client, state, state.price, at);
      if (!decision.ok) continue;
      opened += (await client.query(`INSERT INTO commerce_price_discounts(listing_id,product_id,since,opened_at,reference_kurus,opening_price_kurus,window_days,evidence)
        VALUES($1,$2,$3::date,$4,$5,$6,$7,$8) ON CONFLICT (listing_id) WHERE closed_at IS NULL DO NOTHING`,
      [id, state.productId, decision.since, at, decision.referenceKurus, state.price, REFERENCE_WINDOW_DAYS, JSON.stringify({
        window: decision.window, coveredSince: decision.coveredSince, itemIds: state.itemIds, minPercent: MIN_DISCOUNT_PERCENT, rule: "TRHTUY m.14(3), FEY m.11(1)" })])).rowCount ?? 0;
    }
    const openCount = Number((await client.query<{ n: string }>("SELECT count(*) AS n FROM commerce_price_discounts WHERE closed_at IS NULL")).rows[0].n);
    await client.query(options.dryRun ? "ROLLBACK" : "COMMIT");
    return { opened, closed, open: openCount };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/** The rule's decision for a listing now, with the history read it needs; `coveredSince` is returned for the evidence. */
export async function decide(client: Pick<PoolClient, "query">, listing: Pick<Listing, "productId" | "itemIds">, price: number, at: Date):
  Promise<(Extract<DiscountDecision, { ok: true }> & { coveredSince: string | null }) | Extract<DiscountDecision, { ok: false }>> {
  const history = await loadPriceHistory(client, { productId: listing.productId ?? undefined, itemIds: listing.itemIds }, { at, days: REFERENCE_WINDOW_DAYS + OPEN_LOOKBACK_DAYS + 1 });
  const decision = discountDecision({ ...history, price, today: istanbulDay(at) });
  return decision.ok ? { ...decision, coveredSince: history.coveredSince } : decision;
}
