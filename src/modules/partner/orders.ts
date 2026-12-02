import "server-only";
import type { PoolClient } from "pg";
import { db } from "@/lib/db";
import { catalogRowsByIds, type CatalogProduct } from "@/modules/store/catalog";
import { shippingFee, shippingRule, type ShippingRule } from "@/modules/store/orders";
import { checkedLineSnapshot, checkoutItemsOf, livePriceChanges, lockCheckoutSources, refreshSupplierLines, type SupplierLineRefresh } from "@/modules/store/supplier-checkout";
import { supplierCheckoutMode } from "@/modules/store/supplier-checkout-policy";
import { decodeOfferId, encodeOfferId } from "./dto";
import { lineAmounts, partnerOrderLimitEnv, resolveOrderLimitKurus, toPartnerOrderDto, type PartnerOrderLineRow, type PartnerOrderRow } from "./order-dto";
import { addressText, type OrderRequest, type QuoteRequest } from "./order-schema";
import { customerDiscount } from "./customers";
import { assertCustomerRef } from "./customer-required";
import { assertPartnerIntakeOpen } from "./intake";
import { lockPartnerOrders, partnerExposure, partnerOrderLimit } from "./limits";
import { partnerDiscountEnv, resolvePartnerDiscountBps, resolvePartnerPrice } from "./pricing";
import { assertQuoteMatches, fingerprintOrderRequest, PartnerOrderError, partnerQuoteSecretEnv, partnerQuoteTtlMs, quoteSecret, signQuote, verifyQuote, type QuoteLine } from "./quotes";

/**
 * Partner orders (#426): a partner (BakımX) quotes offer lines, then orders them on account. The order is a regular
 * commerce_orders row (owner_kind 'partner', owner_id = partner code, payment_status 'on_account', status 'pending'), so
 * operations confirm, procure, ship and cancel it in /yonetim/siparisler like any other order. Supplier lines get the
 * storefront's live check (refreshSupplierLines, same Başbuğ/SETA/Dinamik policy) and nothing is reserved at a supplier.
 */
type Connection = Pick<PoolClient, "query">;
type OfferRow = CatalogProduct & { id: string };
/**
 * `limitKurus` and `discountBps` are the deployment fallbacks (PARTNER_ORDER_LIMIT_KURUS, PARTNER_B2B_DISCOUNT_BPS); a
 * partner's /yonetim limit (limits.ts) and discount (discounts.ts) override them.
 */
export type PartnerOrderConfig = { discountBps: number; secret: string | undefined; limitKurus: number | null; now?: () => number };

/** The deployment's partner order settings; a missing secret or limit is refused where it is needed (fail closed). */
export function partnerOrderConfig(): PartnerOrderConfig {
  return {
    discountBps: resolvePartnerDiscountBps(process.env[partnerDiscountEnv]),
    secret: process.env[partnerQuoteSecretEnv],
    limitKurus: resolveOrderLimitKurus(process.env[partnerOrderLimitEnv]),
  };
}

/** Catalog rows behind offer ids, priced like the storefront (one read by id array, #1158). */
async function offerRows(ids: string[], connection: Connection = db) {
  return new Map((await catalogRowsByIds(ids, connection)).map((row): [string, OfferRow] => [row.id, row]));
}

/** The B2B unit price (kuruş, VAT excluded) the partner pays for a sellable supplier row, null when it is not offered. */
function unitPrice(row: OfferRow | undefined, discountBps: number) {
  // Partners get supplier-backed parts only, like the products endpoint.
  if (!row || row.source !== "supplier" || !row.available || row.price_kurus == null) return null;
  const price = resolvePartnerPrice(row.pricing_snapshot, row.price_kurus, discountBps);
  return price.b2bPriceKurus == null ? null : { unitNetKurus: price.b2bPriceKurus, vatRateBps: price.vatRateBps, listPriceKurus: price.listPriceKurus, discountBps: price.discountBps };
}

function decodeLines<T extends { selectedOfferId: string }>(lines: T[]) {
  return lines.map(line => {
    const id = decodeOfferId(line.selectedOfferId);
    if (!id) throw new PartnerOrderError("OFFER_UNAVAILABLE", "Selected offer is unavailable.", 409, { selectedOfferIds: [line.selectedOfferId] });
    return { ...line, id };
  });
}

const unavailable = (ids: string[]) =>
  new PartnerOrderError("OFFER_UNAVAILABLE", "Selected offers are unavailable.", 409, { selectedOfferIds: [...new Set(ids)].map(encodeOfferId) });

/**
 * Every line with its row, price and amounts. OFFER_UNAVAILABLE names lines that cannot be sold at all;
 * QUANTITY_UNAVAILABLE names lines above the storefront's per-line cap (`max_quantity`) without the cap itself: it can
 * follow stock, and stock counts are not shared with partners (dto.ts).
 */
function priceLines<T extends { id: string; selectedOfferId: string; quantity: number }>(lines: T[], rows: Map<string, OfferRow>, discountBps: number) {
  const priced = lines.map(line => {
    const row = rows.get(line.id);
    return { line, row, price: unitPrice(row, discountBps) };
  });
  const sellable = priced.flatMap(({ line, row, price }) => row && price ? [{ line, row, price, amounts: lineAmounts(price.unitNetKurus, line.quantity, price.vatRateBps) }] : []);
  if (sellable.length !== priced.length) throw unavailable(priced.filter(item => !item.price).map(item => item.line.id));
  const tooMany = sellable.filter(({ line, row }) => line.quantity > row.max_quantity);
  if (tooMany.length) {
    throw new PartnerOrderError("QUANTITY_UNAVAILABLE", "Requested quantity is above what can be ordered.", 409,
      { lines: tooMany.map(({ line }) => ({ selectedOfferId: line.selectedOfferId, requestedQuantity: line.quantity })) });
  }
  return sellable;
}

/** Order totals: sums of the lines, plus the store's shipping rule on the VAT-included goods total (shippingFee). */
function orderAmounts(priced: ReturnType<typeof priceLines>, rule: ShippingRule) {
  const sum = (key: "lineNetKurus" | "lineVatKurus" | "lineGrossKurus") => priced.reduce((total, item) => total + item.amounts[key], 0);
  const goodsKurus = sum("lineGrossKurus");
  const shippingKurus = shippingFee(goodsKurus, priced.length, rule).fee;
  return { netKurus: sum("lineNetKurus"), vatKurus: sum("lineVatKurus"), shippingKurus, grossKurus: goodsKurus + shippingKurus };
}

/**
 * A binding quote for the lines on saved supplier data; the order re-checks it live. Nothing is reserved. Priced for the
 * partner's customer `customerRef` (#1207, null = the partner's own discount), which the quote is bound to.
 */
export async function quotePartnerOrder(partner: string, customerRef: string | null, request: QuoteRequest, config: PartnerOrderConfig) {
  const now = (config.now ?? Date.now)();
  // Fails closed before any database work when the signing secret is missing.
  quoteSecret(config.secret);
  // A partner that must name its customer (#1537) gets no quote without one; a paused partner (#1009) gets none either.
  await assertCustomerRef(partner, customerRef);
  await assertPartnerIntakeOpen(partner);
  const lines = decodeLines(request.lines);
  const [rows, rule, discount] = await Promise.all([offerRows(lines.map(line => line.id)), shippingRule(), customerDiscount(partner, customerRef, config.discountBps)]);
  const priced = priceLines(lines, rows, discount.discountBps);
  const totals = orderAmounts(priced, rule);
  const expiresAt = now + partnerQuoteTtlMs;
  const confirmationToken = signQuote({
    version: 1, partner, ...(customerRef == null ? {} : { customer: customerRef }), issuedAt: now, expiresAt, shippingKurus: totals.shippingKurus,
    lines: priced.map(({ line, price }) => ({ selectedOfferId: line.selectedOfferId, quantity: line.quantity, unitNetKurus: price.unitNetKurus })),
  }, config.secret);
  return {
    contractVersion: "2.0" as const,
    lines: priced.map(({ line, price, amounts }) => ({ selectedOfferId: line.selectedOfferId, quantity: line.quantity, unitNetKurus: price.unitNetKurus, vatRateBps: price.vatRateBps, ...amounts })),
    totals,
    currency: "TRY" as const,
    expiresAt: new Date(expiresAt).toISOString(),
    confirmationToken,
  };
}

const orderColumns = `id::text,number::text,request_key::text,status,payment_status,total_kurus::text,shipping_kurus::text,note,customer_name,phone,email,
  delivery_province,delivery_district,delivery_address_line,delivery_postal_code,carrier,carrier_name,tracking_no,tracking_url,
  shipped_at,delivered_at,cancelled_by,cancelled_at,created_at,cancel_requested_at,cancel_request_rejected_at,partner_customer_ref`;

/** One of the partner's own orders as the contract DTO; another partner's (or a store) order is not found. */
export async function readOrder(partner: string, where: "id" | "request_key", value: string, connection: Connection = db) {
  const order = (await connection.query<PartnerOrderRow & { partner_fingerprint: string | null }>(
    `SELECT ${orderColumns},partner_fingerprint FROM commerce_orders WHERE owner_kind='partner' AND owner_id=$1 AND ${where === "id" ? "id" : "request_key"}=$2::uuid`,
    [partner, value])).rows[0];
  if (!order) return null;
  const lines = (await connection.query<PartnerOrderLineRow>(
    "SELECT product_id::text,code,name,quantity,unit_price_kurus::text,pricing_snapshot FROM commerce_order_items WHERE order_id=$1 ORDER BY code,product_id",
    [order.id])).rows;
  return { dto: toPartnerOrderDto(order, lines), fingerprint: order.partner_fingerprint };
}

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const limitUnavailable = () => new PartnerOrderError("ORDER_LIMIT_UNAVAILABLE", "Partner ordering is not configured.", 503);
export const notFound = () => new PartnerOrderError("ORDER_NOT_FOUND", "Order not found.", 404);

export async function getPartnerOrder(partner: string, id: string) {
  const found = uuidPattern.test(id) ? await readOrder(partner, "id", id) : null;
  if (!found) throw notFound();
  return found.dto;
}

export async function getPartnerOrderByKey(partner: string, key: string) {
  const found = uuidPattern.test(key) ? await readOrder(partner, "request_key", key) : null;
  if (!found) throw notFound();
  return found.dto;
}

/** The order an Idempotency-Key already created: the same body replays it, another body is a conflict. */
function replay(found: NonNullable<Awaited<ReturnType<typeof readOrder>>>, fingerprint: string) {
  if (found.fingerprint !== fingerprint) throw new PartnerOrderError("IDEMPOTENCY_CONFLICT", "The Idempotency-Key was used for another request.", 409);
  return { order: found.dto, replayed: true };
}

/**
 * Places a partner order on account. Checked in this order: idempotent replay, the mandatory customer header (#1537), the partner's order intake switch (#1009),
 * configuration (limit, quote secret), the signed quote (partner, lines, expiry), the live supplier check, then in one
 * transaction under the partner's lock: replay, the customer header and the intake switch again, availability, prices against the quote, the
 * open-order limit, and the insert. An order created before a pause still replays. `customerRef` (#1207, null = none) is
 * the partner's customer: its discount prices the order, the quote must be for it, and the order keeps it.
 */
export async function createPartnerOrder(partner: string, customerRef: string | null, idempotencyKey: string, request: OrderRequest, config: PartnerOrderConfig) {
  // The customer is part of the request: the same key for another customer is a conflict. Without one the hash is the
  // body's alone, as before #1207 (undefined keys are dropped).
  const fingerprint = fingerprintOrderRequest({ ...request, customerRef: customerRef ?? undefined });
  // Completed retries are answered without the quote, the limit or a supplier call.
  const previous = await readOrder(partner, "request_key", idempotencyKey);
  if (previous) return replay(previous, fingerprint);
  // Without the customer header a partner that must send it (#1537) is refused; only a replay above is exempt.
  await assertCustomerRef(partner, customerRef);
  // A paused partner is refused before the limit, the quote or a supplier call; read again under the lock below.
  await assertPartnerIntakeOpen(partner);
  // Fails closed before the quote or a supplier call; the limit is read again under the partner's lock below.
  if ((await partnerOrderLimit(partner, config.limitKurus)).limitKurus == null) throw limitUnavailable();
  const quote = verifyQuote(request.confirmationToken, config.secret);
  const requested: QuoteLine[] = request.lines.map(line => ({ selectedOfferId: line.selectedOfferId, quantity: line.quantity, unitNetKurus: line.expectedUnitNetKurus }));
  assertQuoteMatches(quote, partner, customerRef, requested, (config.now ?? Date.now)());
  const lines = decodeLines(request.lines);
  const ids = lines.map(line => line.id);

  // Live supplier check outside the transaction, like the storefront (#711): no locks are held while suppliers answer.
  let refreshed: SupplierLineRefresh;
  try { refreshed = await refreshSupplierLines(await checkoutItemsOf(ids)); }
  catch { throw new PartnerOrderError("SUPPLIER_CHECK_UNAVAILABLE", "Supplier availability could not be checked; retry shortly.", 503); }

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // One order at a time per partner: the open-order limit and the Idempotency-Key check see every earlier order.
    await lockPartnerOrders(client, partner);
    const existing = await readOrder(partner, "request_key", idempotencyKey, client);
    if (existing) { await client.query("COMMIT"); return replay(existing, fingerprint); }
    // Switched meanwhile in /yonetim (setCustomerRefRequired takes the same lock).
    await assertCustomerRef(partner, customerRef, client);
    // Paused meanwhile in /yonetim (setPartnerIntakePaused takes the same lock).
    await assertPartnerIntakeOpen(partner, client);
    // (#770, #788) The supplier no longer knows the code, or the live answer said sold out: refused and named.
    const gone = [...refreshed.gone, ...refreshed.soldOut].filter(id => ids.includes(id));
    if (gone.length) throw unavailable(gone);
    await client.query("SELECT id FROM commerce_settings FOR SHARE");
    if (await supplierCheckoutMode(client) !== refreshed.mode) throw new PartnerOrderError("QUOTE_CHANGED", "Checkout rules changed; request a new quote.", 409);
    await lockCheckoutSources(client, ids, `partner ${partner}, request ${idempotencyKey}`);
    // The customer's or the partner's discount now (#1130, #1207): one changed in /yonetim since the quote changes the unit
    // prices → PRICE_CHANGED below.
    const discount = await customerDiscount(partner, customerRef, config.discountBps, client);
    const priced = priceLines(lines, await offerRows(ids, client), discount.discountBps);
    // (#861) A live cost the locked rows kept from being saved: refused only if the sale price would change. Its new
    // price is not known yet, so it is reported as null (request a new quote shortly).
    const repriced = new Set(await livePriceChanges(client, priced.flatMap(({ line, row }) =>
      refreshed.recosted[line.id] === undefined ? [] : [{ id: line.id, nf: refreshed.recosted[line.id], price: row.price_kurus }])));
    const changes = priced.filter(({ line, price }) => repriced.has(line.id) || price.unitNetKurus !== line.expectedUnitNetKurus)
      .map(({ line, price }) => ({ selectedOfferId: line.selectedOfferId, expectedUnitNetKurus: line.expectedUnitNetKurus, unitNetKurus: repriced.has(line.id) ? null : price.unitNetKurus }));
    // The shipping fee is bound by the quote too: a changed fee or threshold is a changed price.
    const totals = orderAmounts(priced, await shippingRule(client));
    const shippingChanged = totals.shippingKurus !== quote.shippingKurus;
    if (changes.length || shippingChanged) {
      throw new PartnerOrderError("PRICE_CHANGED", "Prices changed since the quote; request a new quote.", 409,
        { lines: changes, ...(shippingChanged ? { shipping: { expectedShippingKurus: quote.shippingKurus, shippingKurus: totals.shippingKurus } } : {}) });
    }

    // Exposure = open orders + delivered, uninvoiced ones (limits.ts); the limit may have changed in /yonetim meanwhile.
    const { limitKurus } = await partnerOrderLimit(partner, config.limitKurus, client);
    if (limitKurus == null) throw limitUnavailable();
    const { exposureKurus } = await partnerExposure(partner, client);
    if (exposureKurus + totals.grossKurus > limitKurus) {
      throw new PartnerOrderError("CREDIT_LIMIT_EXCEEDED", "The order would exceed the open-order limit.", 409,
        { limitKurus, openKurus: exposureKurus, orderKurus: totals.grossKurus });
    }

    const address = request.shippingAddress;
    // Invoice details are the partner's, so the order's invoice columns stay empty. No consumer pre-contract documents:
    // a B2B sale. subtotal is the goods total (VAT included), total adds the store's shipping fee.
    const order = (await client.query<{ id: string }>(`INSERT INTO commerce_orders(owner_kind,owner_id,request_key,partner_fingerprint,customer_name,email,phone,address,note,
      total_kurus,subtotal_kurus,shipping_kurus,discount_percent,status,payment_status,delivery_province,delivery_district,delivery_address_line,delivery_postal_code,partner_customer_ref)
      VALUES('partner',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,'pending','on_account',$12,$13,$14,$15,$16) RETURNING id::text`,
    [partner, idempotencyKey, fingerprint, address.recipientName, address.email, address.phone, addressText(address), request.note,
      totals.grossKurus, totals.grossKurus - totals.shippingKurus, totals.shippingKurus,
      address.province, address.district, address.addressLine, address.postalCode, customerRef])).rows[0];
    for (const { line, row, price, amounts } of priced) {
      const snapshot = checkedLineSnapshot(row.pricing_snapshot, refreshed, line.id, {
        partner: { code: partner, unit_net_kurus: price.unitNetKurus, vat_rate_bps: price.vatRateBps, line_net_kurus: amounts.lineNetKurus,
          line_vat_kurus: amounts.lineVatKurus, line_gross_kurus: amounts.lineGrossKurus,
          list_price_kurus: price.listPriceKurus, discount_bps: price.discountBps, quote_issued_at: new Date(quote.issuedAt).toISOString(),
          // (#1207) Whose discount was asked for: discount_bps above is what the cost floor left of it.
          customer_ref: customerRef, requested_discount_bps: discount.discountBps, discount_source: discount.source },
      });
      // VAT is per line, so the unit gross the store's screens show is the line gross spread over the quantity (rounded).
      const unitGross = Math.max(1, Math.round(amounts.lineGrossKurus / line.quantity));
      // Supplier lines only: nothing is reserved (reserved_quantity 0), operations order it from the supplier.
      await client.query(`INSERT INTO commerce_order_items(order_id,product_id,code,name,supplier,quantity,unit_price_kurus,pricing_snapshot,vehicle,fitment_level,reserved_quantity)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULL,'no_vehicle',0)`, [order.id, line.id, row.code, row.name, row.supplier, line.quantity, unitGross, JSON.stringify(snapshot)]);
    }
    const created = await readOrder(partner, "id", order.id, client);
    if (!created) throw new Error(`Partner order ${order.id} is missing in its own transaction`);
    await client.query("COMMIT");
    return { order: created.dto, replayed: false };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
