import type { Pool, PoolClient } from "pg";
import { bestOffer } from "./best-offer";
import { discountDecision, MIN_DISCOUNT_PERCENT, OPEN_LOOKBACK_DAYS, REFERENCE_WINDOW_DAYS, shouldClose, type DiscountDecision, type DiscountRefusal } from "./discount-rule";
import { istanbulDay, loadPriceHistory } from "./price-history";
import { storefrontCompanies } from "@/modules/suppliers/storefront-sources";

// Opens and closes the lawful campaign discounts of #1872 (db/price-history.sql, commerce_price_discounts). No server-only
// import: scripts/record-price-history.ts runs this on the AWS operations task without react-server.

export type DiscountResult = { opened: number; closed: number; open: number };

type Campaign = { id: string; sale_from: Date | null; sale_until: Date | null; started: string | null };
type Row = { id: string; price_kurus: number | null; available: boolean; pricing_snapshot: Record<string, unknown> | null };
type Listing = { id: string; productId: string | null; itemIds: string[]; price: number | null; onSale: boolean; listed: boolean };

/** The same read as catalogSql + catalogRowsByIdsSql (src/modules/store/catalog.ts), without that module's server-only import. */
const rowsSql = `SELECT * FROM (SELECT * FROM commerce_catalog WHERE source='store' OR company=ANY($1::text[])) catalog WHERE catalog.id=ANY($2::uuid[])`;

/** What `listing` sells at, as withBestOffers shows it: its own row, or the best of its grouped offers. */
function listingState(id: string, group: Row[], own: Row | undefined): Pick<Listing, "price" | "onSale" | "listed"> & { shown: Row | null } {
  const shown = group.length < 2 ? own : bestOffer(id, group) ?? own;
  return { price: shown?.price_kurus ?? null, onSale: shown?.pricing_snapshot?.price_kind === "sale", listed: own?.price_kurus != null, shown: shown ?? null };
}

/** The running campaigns with their terms and real start: the later of sale_from and the last time the admin set a campaign
 * field (a campaign saved today with a backdated start did not run before today; one without a start began when saved); NULL
 * when unknown, which allows no lookback. $1 limits it to the products (NULL: all), $2 is the moment. */
const campaignsSql = `SELECT DISTINCT ON (listing) listing AS id,sale_from,sale_until,started FROM (
        SELECT COALESCE(po.primary_id,ov.supplier_item_id)::text AS listing,ov.supplier_item_id,ov.sale_from,ov.sale_until,
          to_char(GREATEST(ov.sale_from,(SELECT max(c.changed_at) FROM product_override_changes c WHERE c.product_id=ov.product_id
            AND c.field IN ('sale_price_kurus','sale_from','sale_until'))) AT TIME ZONE 'Europe/Istanbul','YYYY-MM-DD') AS started
        FROM commerce_item_overrides ov LEFT JOIN product_offers po ON po.item_id=ov.supplier_item_id
        WHERE commerce_campaign_price(ov.sale_price_kurus,ov.sale_from,ov.sale_until,$2) IS NOT NULL AND ($1::uuid[] IS NULL OR ov.product_id=ANY($1))) c
      ORDER BY listing,supplier_item_id`;

/** The listing (as the catalog shows it) of each of `listingIds`, read with its grouped offers and product. */
async function loadListings(client: Pick<PoolClient, "query">, listingIds: string[]): Promise<(id: string) => Listing & { shown: Row | null }> {
  const links = listingIds.length ? (await client.query<{ primary_id: string; item_id: string }>(
    "SELECT primary_id::text,item_id::text FROM product_offers WHERE primary_id=ANY($1::uuid[])", [listingIds])).rows : [];
  const itemIds = [...new Set([...listingIds, ...links.map(link => link.item_id)])];
  const rows = new Map<string, Row>();
  if (itemIds.length) for (const row of (await client.query<Row>(rowsSql, [storefrontCompanies(), itemIds])).rows) rows.set(row.id, row);
  const productOf = new Map((listingIds.length ? (await client.query<{ item_id: string; product_id: string }>(
    "SELECT supplier_item_id::text AS item_id,product_id::text FROM product_sources WHERE supplier_item_id=ANY($1::uuid[])", [listingIds])).rows : [])
    .map(row => [row.item_id, row.product_id]));
  return (id: string) => {
    const members = links.filter(link => link.primary_id === id).map(link => link.item_id);
    const group = members.flatMap(member => rows.get(member) ?? []);
    return { id, productId: productOf.get(id) ?? null, itemIds: [...new Set([id, ...members])], ...listingState(id, group, rows.get(id)) };
  };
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
    const open = (await client.query<{ id: string; listing_id: string; reference_kurus: number; campaign_from: Date | null; campaign_until: Date | null }>(
      "SELECT id::text,listing_id::text,reference_kurus,campaign_from,campaign_until FROM commerce_price_discounts WHERE closed_at IS NULL AND ($1::uuid[] IS NULL OR product_id=ANY($1))", [products])).rows;
    const campaigns = (await client.query<Campaign>(campaignsSql, [products, at])).rows;
    const running = new Map(campaigns.map(campaign => [campaign.id, campaign]));
    const listingIds = [...new Set([...open.map(row => row.listing_id), ...campaigns.map(row => row.id)])];
    const listing = await loadListings(client, listingIds);

    let closed = 0, opened = 0;
    // A listing with a row that is still open keeps it; one closed because its campaign was replaced is evaluated afresh.
    const keeps = new Set(open.map(row => row.listing_id));
    const same = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);
    for (const discount of open) {
      const state = listing(discount.listing_id);
      const now = running.get(discount.listing_id);
      const ended = discount.campaign_until !== null && discount.campaign_until <= at;
      const replaced = now !== undefined && !(same(now.sale_from, discount.campaign_from) && same(now.sale_until, discount.campaign_until));
      const reason = shouldClose({ price: state.price, onSale: state.onSale, listed: state.listed, referenceKurus: discount.reference_kurus, ended, replaced });
      if (!reason) continue;
      const done = (await client.query("UPDATE commerce_price_discounts SET closed_at=$2,close_reason=$3,closing_price_kurus=$4 WHERE id=$1 AND closed_at IS NULL",
        [discount.id, at, reason, state.price])).rowCount ?? 0;
      closed += done;
      if (replaced && reason === "campaign" && state.listed) keeps.delete(discount.listing_id);
    }
    for (const campaign of campaigns) {
      const id = campaign.id;
      if (keeps.has(id)) continue;
      const state = listing(id);
      if (!state.listed || !state.onSale || state.price === null) continue;
      const decision = await decide(client, state, state.price, at, campaign.started);
      if (!decision.ok) continue;
      opened += (await client.query(`INSERT INTO commerce_price_discounts(listing_id,product_id,since,opened_at,reference_kurus,opening_price_kurus,window_days,evidence,campaign_from,campaign_until)
        VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (listing_id) WHERE closed_at IS NULL DO NOTHING`,
      [id, state.productId, decision.since, at, decision.referenceKurus, state.price, REFERENCE_WINDOW_DAYS, JSON.stringify({
        window: decision.window, coveredSince: decision.coveredSince, itemIds: state.itemIds, minPercent: MIN_DISCOUNT_PERCENT, campaignFrom: campaign.sale_from, campaignUntil: campaign.sale_until,
        campaignStart: campaign.started, rule: "TRHTUY m.14(3), FEY m.11(1)" }), campaign.sale_from, campaign.sale_until])).rowCount ?? 0;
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
export async function decide(client: Pick<PoolClient, "query">, listing: Pick<Listing, "productId" | "itemIds">, price: number, at: Date, campaignStart: string | null, minPercent = MIN_DISCOUNT_PERCENT):
  Promise<(Extract<DiscountDecision, { ok: true }> | Extract<DiscountDecision, { ok: false }>) & { coveredSince: string | null }> {
  const history = await loadPriceHistory(client, { productId: listing.productId ?? undefined, itemIds: listing.itemIds }, { at, days: REFERENCE_WINDOW_DAYS + OPEN_LOOKBACK_DAYS + 1 });
  return { ...discountDecision({ ...history, price, today: istanbulDay(at), campaignStart, minPercent }), coveredSince: history.coveredSince };
}

/** One discount row (commerce_price_discounts) as the admin reads it: `since` and the evidence's window days are Istanbul days. */
export type DiscountRow = {
  id: string; listingId: string; since: string; openedAt: Date; referenceKurus: number; openingPriceKurus: number;
  campaignFrom: Date | null; campaignUntil: Date | null;
  closedAt: Date | null; closeReason: "price" | "campaign" | "unlisted" | null; closingPriceKurus: number | null;
  window: { day: string; minPriceKurus: number }[]; coveredSince: string | null;
};
/** Why a running campaign has no open discount: the rule's refusal, or "under-min-percent" when only the 5 % floor stops it. */
export type DiscountVerdict = { ok: true; referenceKurus: number } | { ok: false; reason: DiscountRefusal | "under-min-percent"; referenceKurus?: number; coveredSince: string | null };
export type ListingDiscount = {
  listingId: string; price: number | null; onSale: boolean; listed: boolean;
  /** The row the store shows for the listing (best offer of its group): what shownReference reads. */
  shown: Pick<Row, "available" | "price_kurus" | "pricing_snapshot"> | null;
  open: DiscountRow | null; verdict: DiscountVerdict | null;
};

type DiscountRecord = { id: string; listing_id: string; since: string; opened_at: Date; reference_kurus: number; opening_price_kurus: number;
  campaign_from: Date | null; campaign_until: Date | null; closed_at: Date | null; close_reason: DiscountRow["closeReason"]; closing_price_kurus: number | null;
  evidence: { window?: DiscountRow["window"]; coveredSince?: string | null } | null };
const recordColumns = `id::text,listing_id::text,to_char(since,'YYYY-MM-DD') AS since,opened_at,reference_kurus,opening_price_kurus,campaign_from,campaign_until,closed_at,close_reason,closing_price_kurus,evidence`;
const discountRow = (record: DiscountRecord): DiscountRow => ({ id: record.id, listingId: record.listing_id, since: record.since, openedAt: record.opened_at,
  referenceKurus: record.reference_kurus, openingPriceKurus: record.opening_price_kurus, campaignFrom: record.campaign_from, campaignUntil: record.campaign_until,
  closedAt: record.closed_at, closeReason: record.close_reason, closingPriceKurus: record.closing_price_kurus,
  window: record.evidence?.window ?? [], coveredSince: record.evidence?.coveredSince ?? null });

/**
 * What the admin product page shows about the lawful discount (#1907) of `productId` as of `at`: each listing's open discount
 * or, for a running campaign without one, the rule's verdict now (a read-only re-run of the opening decision); and the latest
 * 20 closed discounts with their total. Writes nothing and opens no transaction.
 */
export async function loadDiscountStatus(database: Pick<Pool, "query">, productId: string, at: Date): Promise<{ listings: ListingDiscount[]; closed: DiscountRow[]; closedTotal: number }> {
  const open = (await database.query<DiscountRecord>(`SELECT ${recordColumns} FROM commerce_price_discounts WHERE product_id=$1 AND closed_at IS NULL ORDER BY id`, [productId])).rows.map(discountRow);
  const closed = (await database.query<DiscountRecord>(`SELECT ${recordColumns} FROM commerce_price_discounts WHERE product_id=$1 AND closed_at IS NOT NULL ORDER BY id DESC LIMIT 20`, [productId])).rows.map(discountRow);
  const closedTotal = Number((await database.query<{ n: string }>("SELECT count(*) AS n FROM commerce_price_discounts WHERE product_id=$1 AND closed_at IS NOT NULL", [productId])).rows[0].n);
  const campaigns = (await database.query<Campaign>(campaignsSql, [[productId], at])).rows;
  if (!open.length && !campaigns.length) return { listings: [], closed, closedTotal };
  const listing = await loadListings(database, [...new Set([...open.map(row => row.listingId), ...campaigns.map(row => row.id)])]);
  const campaignOf = new Map(campaigns.map(campaign => [campaign.id, campaign]));
  const listings: ListingDiscount[] = [];
  for (const id of new Set([...open.map(row => row.listingId), ...campaigns.map(row => row.id)])) {
    const state = listing(id);
    const row = open.find(entry => entry.listingId === id) ?? null;
    let verdict: DiscountVerdict | null = null;
    const campaign = campaignOf.get(id);
    if (!row && campaign && state.listed && state.onSale && state.price !== null) {
      const decision = await decide(database, state, state.price, at, campaign.started);
      if (decision.ok) verdict = { ok: true, referenceKurus: decision.referenceKurus };
      else if (decision.reason === "no-discount") {
        const lenient = await decide(database, state, state.price, at, campaign.started, 0);
        verdict = lenient.ok ? { ok: false, reason: "under-min-percent", referenceKurus: lenient.referenceKurus, coveredSince: lenient.coveredSince } : { ok: false, reason: "no-discount", coveredSince: decision.coveredSince };
      } else verdict = { ok: false, reason: decision.reason, coveredSince: decision.coveredSince };
    }
    listings.push({ listingId: id, price: state.price, onSale: state.onSale, listed: state.listed, shown: state.shown, open: row, verdict });
  }
  return { listings, closed, closedTotal };
}
