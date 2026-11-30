import { carrierLabel } from "@/modules/store/shipment";
import { encodeOfferId } from "./dto";

/**
 * The partner order contract (#426, docs/partner-order-contract.md, document 2.5; the order object stays `contractVersion: "2.0"`). Pure: rows
 * in, DTO out, so scripts/test-partner.ts checks the mapping and that no supplier internals (cost, markup, supplier,
 * company) leak. `customerRef` (#1536) is present only for orders placed with the customer header and the key is
 * omitted otherwise (never null): partner parsers are strict about unknown keys.
 */
export const partnerOrderLimitEnv = "PARTNER_ORDER_LIMIT_KURUS";

/** Open-order limit per partner in kuruş (VAT included). Unset, zero or malformed is null: orders are refused (fail closed). */
export function resolveOrderLimitKurus(raw: string | undefined | null): number | null {
  const text = raw?.trim() ?? "";
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * One order line's amounts. VAT is computed once per line from the line's net total (unit net × quantity), half up,
 * the way an e-invoice line is; order totals are sums of lines. `vatRateBps` 2000 = 20%.
 */
export function lineAmounts(unitNetKurus: number, quantity: number, vatRateBps: number) {
  const lineNetKurus = unitNetKurus * quantity;
  const lineVatKurus = Math.round(lineNetKurus * vatRateBps / 10000);
  return { lineNetKurus, lineVatKurus, lineGrossKurus: lineNetKurus + lineVatKurus };
}

export type PartnerOrderStatus = "REQUESTED" | "CONFIRMED" | "SHIPPED" | "COMPLETED" | "CANCELLED";

/**
 * Store order status → contract status. The 1.0 names are kept where they still mean the same; RESERVATION_EXPIRED is
 * gone (nothing is reserved, nothing expires) and REJECTED is not emitted: an order operations refuse is CANCELLED with
 * `cancelledBy: "GETIRBAKIM"`. A partner order never waits for payment; `awaiting_payment` is mapped defensively.
 */
export function partnerOrderStatus(status: string): PartnerOrderStatus {
  switch (status) {
    case "confirmed": return "CONFIRMED";
    case "shipped": return "SHIPPED";
    case "delivered": return "COMPLETED";
    case "cancelled": return "CANCELLED";
    default: return "REQUESTED";
  }
}

export type PartnerOrderRow = {
  id: string; number: string; request_key: string; status: string; payment_status: string;
  total_kurus: string; shipping_kurus: string; note: string;
  customer_name: string; phone: string; email: string;
  delivery_province: string | null; delivery_district: string | null; delivery_address_line: string | null; delivery_postal_code: string | null;
  carrier: string | null; carrier_name: string | null; tracking_no: string | null; tracking_url: string | null;
  shipped_at: Date | null; delivered_at: Date | null; cancelled_by: string | null; cancelled_at: Date | null; created_at: Date;
  cancel_requested_at: Date | null; cancel_request_rejected_at: Date | null;
  partner_customer_ref: string | null;
};
/**
 * `pricing_snapshot.partner` holds the binding unit net price and the line's amounts the order was taken at;
 * `unit_price_kurus` is the line gross divided by the quantity (rounded), for the store's own screens.
 */
export type PartnerOrderLineRow = { product_id: string; code: string; name: string; quantity: number; unit_price_kurus: string; pricing_snapshot: Record<string, unknown> };
export type PartnerLinePrice = { unit_net_kurus: number; vat_rate_bps: number; line_net_kurus: number; line_vat_kurus: number; line_gross_kurus: number };

export function linePrice(line: PartnerOrderLineRow): PartnerLinePrice {
  const partner = line.pricing_snapshot.partner as Partial<PartnerLinePrice> | undefined;
  const numbers = [partner?.unit_net_kurus, partner?.vat_rate_bps, partner?.line_net_kurus, partner?.line_vat_kurus, partner?.line_gross_kurus];
  if (partner && numbers.every(value => typeof value === "number")) return partner as PartnerLinePrice;
  // Every partner line is written with these values; the fallback only keeps a hand-edited row readable.
  const gross = Number(line.unit_price_kurus);
  return { unit_net_kurus: gross, vat_rate_bps: 0, line_net_kurus: gross * line.quantity, line_vat_kurus: 0, line_gross_kurus: gross * line.quantity };
}

const iso = (value: Date | null) => value ? new Date(value).toISOString() : null;

export type PartnerCancellationRequestStatus = "PENDING" | "APPROVED" | "REJECTED";

/**
 * The partner's cancel request on a confirmed order (DELETE after confirmation), null when none was made. Operations
 * decide it: REJECTED is final, APPROVED means the order was cancelled after it (decidedAt = the cancellation time).
 */
export function cancellationRequest(order: Pick<PartnerOrderRow, "status" | "cancelled_at" | "cancel_requested_at" | "cancel_request_rejected_at">) {
  if (!order.cancel_requested_at) return null;
  const status: PartnerCancellationRequestStatus = order.cancel_request_rejected_at ? "REJECTED" : order.status === "cancelled" ? "APPROVED" : "PENDING";
  const decidedAt = status === "REJECTED" ? order.cancel_request_rejected_at : status === "APPROVED" ? order.cancelled_at : null;
  return { status, requestedAt: iso(order.cancel_requested_at), decidedAt: iso(decidedAt) };
}

export function toPartnerOrderDto(order: PartnerOrderRow, lines: PartnerOrderLineRow[]) {
  const priced = lines.map(line => ({ line, price: linePrice(line) }));
  const netKurus = priced.reduce((sum, { price }) => sum + price.line_net_kurus, 0);
  const vatKurus = priced.reduce((sum, { price }) => sum + price.line_vat_kurus, 0);
  const shipped = order.shipped_at != null || order.tracking_no != null;
  return {
    contractVersion: "2.0" as const,
    id: order.id,
    number: Number(order.number),
    idempotencyKey: order.request_key,
    ...(order.partner_customer_ref == null ? {} : { customerRef: order.partner_customer_ref }),
    status: partnerOrderStatus(order.status),
    paymentStatus: "ON_ACCOUNT" as const,
    currency: "TRY" as const,
    totals: { netKurus, vatKurus, shippingKurus: Number(order.shipping_kurus), grossKurus: Number(order.total_kurus) },
    lines: priced.map(({ line, price }) => ({
      selectedOfferId: encodeOfferId(line.product_id),
      partNo: line.code,
      name: line.name,
      quantity: line.quantity,
      unitNetKurus: price.unit_net_kurus,
      vatRateBps: price.vat_rate_bps,
      lineNetKurus: price.line_net_kurus,
      lineVatKurus: price.line_vat_kurus,
      lineGrossKurus: price.line_gross_kurus,
    })),
    shippingAddress: {
      recipientName: order.customer_name, phone: order.phone, email: order.email || null,
      province: order.delivery_province, district: order.delivery_district, addressLine: order.delivery_address_line, postalCode: order.delivery_postal_code,
    },
    note: order.note,
    shipment: shipped ? {
      carrier: order.carrier ? carrierLabel(order.carrier, order.carrier_name) : null,
      trackingNo: order.tracking_no, trackingUrl: order.tracking_url, shippedAt: iso(order.shipped_at), deliveredAt: iso(order.delivered_at),
    } : null,
    cancelledBy: order.status !== "cancelled" ? null : order.cancelled_by === "customer" ? "PARTNER" as const : "GETIRBAKIM" as const,
    cancelledAt: iso(order.cancelled_at),
    cancellationRequest: cancellationRequest(order),
    createdAt: iso(order.created_at),
  };
}
export type PartnerOrderDto = ReturnType<typeof toPartnerOrderDto> & { customerRef?: string };
