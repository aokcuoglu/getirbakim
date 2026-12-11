// Pure rules of a lawful campaign discount (#1872): when a discount may be opened against the lowest price of the previous
// 10 days, when it stops, and when a card may strike the reference through. No server-only import: the recorder script
// runs this on the AWS operations task without react-server.
import { campaignEndText, saleUntil } from "./best-offer";

/** Ticari Reklam ve Haksız Ticari Uygulamalar Yönetmeliği m.14(3): the lowest price of the 10 days before the discount. */
export const REFERENCE_WINDOW_DAYS = 10;
/** A discount smaller than this (whole percent, rounded down) is not advertised as a discount. */
export const MIN_DISCOUNT_PERCENT = 5;
/** A campaign that began up to this many days ago is still evaluated from its own start day (the hourly run may miss midnight). */
export const OPEN_LOOKBACK_DAYS = 1;

const dayMs = 86_400_000;
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);

export type DiscountDecision =
  | { ok: true; since: string; referenceKurus: number; window: { day: string; minPriceKurus: number }[] }
  | { ok: false; reason: DiscountRefusal };
export type DiscountRefusal = "no-discount" | "short-history" | "unsampled-day" | "unpriced-day" | "raised-since-start";

/**
 * Whether a discount of `price` may open today. The discount began on day S, today or up to `lookbackDays` earlier (the
 * earliest S that qualifies wins). The reference R is the lowest daily minimum of the `windowDays` days before S; it counts
 * only if the history covers the whole window, every day of it was sampled and priced, and no recorded day from S up to
 * today was at or above R (the price was already lowered then). Today may be unsampled: the price is read live.
 * `series` is oldest first, one entry per day (loadPriceHistory).
 */
export function discountDecision({ series, coveredSince, unsampledDays, price, today, windowDays = REFERENCE_WINDOW_DAYS, minPercent = MIN_DISCOUNT_PERCENT, lookbackDays = OPEN_LOOKBACK_DAYS }: {
  series: { day: string; minPriceKurus: number | null }[]; coveredSince: string | null; unsampledDays: string[];
  price: number; today: string; windowDays?: number; minPercent?: number; lookbackDays?: number;
}): DiscountDecision {
  const byDay = new Map(series.map(entry => [entry.day, entry.minPriceKurus]));
  let reason: DiscountRefusal = "no-discount";
  for (let back = lookbackDays; back >= 0; back--) {
    const since = shift(today, -back), first = shift(since, -windowDays);
    if (coveredSince === null || coveredSince > first) { reason = "short-history"; continue; }
    const window: { day: string; minPriceKurus: number }[] = [];
    let blocked: DiscountRefusal | null = null;
    for (let offset = 0; offset < windowDays && !blocked; offset++) {
      const day = shift(first, offset), min = byDay.get(day);
      if (unsampledDays.includes(day)) blocked = "unsampled-day";
      else if (min === null || min === undefined) blocked = "unpriced-day";
      else window.push({ day, minPriceKurus: min });
    }
    if (blocked) { reason = blocked; continue; }
    const referenceKurus = Math.min(...window.map(entry => entry.minPriceKurus));
    let raised = false;
    for (let day = since; day < today; day = shift(day, 1)) {
      const min = byDay.get(day);
      if (min !== null && min !== undefined && min >= referenceKurus) raised = true;
    }
    if (raised) { reason = "raised-since-start"; continue; }
    if (price >= referenceKurus || Math.floor((referenceKurus - price) * 100 / referenceKurus) < minPercent) { reason = "no-discount"; continue; }
    return { ok: true, since, referenceKurus, window };
  }
  return { ok: false, reason };
}

/** Why an open discount stops showing: the listing left the priced catalog, its campaign ended, or its price reached the reference. */
export function shouldClose({ price, onSale, listed, referenceKurus }: { price: number | null; onSale: boolean; listed: boolean; referenceKurus: number }): "unlisted" | "campaign" | "price" | null {
  if (!listed) return "unlisted";
  if (price === null) return null;
  if (!onSale) return "campaign";
  return price >= referenceKurus ? "price" : null;
}

/**
 * The reference a card may strike through, or null: a running campaign with an end date (the law requires start and end
 * dates, m.14(1)), an open discount whose reference is above the price, a sellable listing, and never a service account's
 * own price (its discounted price has no reference).
 */
export function shownReference(product: { available: boolean; price_kurus: number | null; pricing_snapshot?: Record<string, unknown> | null; discount?: { referenceKurus: number; since: string } },
  { service = false, now = new Date() }: { service?: boolean; now?: Date } = {}): { referenceKurus: number; since: string; until: Date } | null {
  const { discount, price_kurus: price } = product;
  if (service || !discount || !product.available || price === null || product.pricing_snapshot?.price_kind !== "sale") return null;
  const until = saleUntil(product);
  if (!until || until <= now || price >= discount.referenceKurus) return null;
  return { referenceKurus: discount.referenceKurus, since: discount.since, until };
}

/** "20 Kasım 2026 – 30 Kasım 2026" in Istanbul time; `since` is the Istanbul day the discount began. */
export function campaignWindowText(since: string, until: Date): string {
  return `${campaignDayText(new Date(`${since}T00:00:00+03:00`))} – ${campaignEndText(until)}`;
}
const campaignDayText = (date: Date) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", year: "numeric" }).format(date);
