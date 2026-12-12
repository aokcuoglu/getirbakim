// Pure rules of a lawful campaign discount (#1872): when a discount may be opened against the lowest price of the previous
// 10 days, when it stops, and when a card may strike the reference through. No server-only import: the recorder script
// runs this on the AWS operations task without react-server.
import { saleUntil } from "./best-offer";

/** Ticari Reklam ve Haksız Ticari Uygulamalar Yönetmeliği m.14(3): the lowest price of the 10 days before the discount. */
export const REFERENCE_WINDOW_DAYS = 10;
/** A discount smaller than this (whole percent, rounded down) is not advertised as a discount. */
export const MIN_DISCOUNT_PERCENT = 5;
/** A campaign that really began up to this many days ago is still evaluated from its own start day (the hourly run may miss midnight). */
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
 * `campaignStart` is the Istanbul day the campaign really began (its sale_from, or when the admin last set its fields): S is
 * never earlier, so a lower price on a day the campaign did not run cannot be skipped over; without a known start S is today.
 * `series` is oldest first, one entry per day (loadPriceHistory).
 */
export function discountDecision({ series, coveredSince, unsampledDays, price, today, campaignStart, windowDays = REFERENCE_WINDOW_DAYS, minPercent = MIN_DISCOUNT_PERCENT, lookbackDays = OPEN_LOOKBACK_DAYS }: {
  series: { day: string; minPriceKurus: number | null }[]; coveredSince: string | null; unsampledDays: string[];
  price: number; today: string; campaignStart: string | null; windowDays?: number; minPercent?: number; lookbackDays?: number;
}): DiscountDecision {
  const earliest = campaignStart === null ? today : campaignStart > shift(today, -lookbackDays) ? campaignStart : shift(today, -lookbackDays);
  const byDay = new Map(series.map(entry => [entry.day, entry.minPriceKurus]));
  let reason: DiscountRefusal = "no-discount";
  for (let since = earliest; since <= today; since = shift(since, 1)) {
    const first = shift(since, -windowDays);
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

/**
 * Why an open discount stops showing: the listing left the priced catalog; its campaign ended (not on sale, or the stored end
 * has passed: `ended`) or was replaced by another (`replaced`: the running campaign's terms differ from those stored at
 * opening); or its price reached the reference.
 */
export function shouldClose({ price, onSale, listed, referenceKurus, ended = false, replaced = false }: { price: number | null; onSale: boolean; listed: boolean; referenceKurus: number; ended?: boolean; replaced?: boolean }): "unlisted" | "campaign" | "price" | null {
  if (!listed) return "unlisted";
  if (ended || replaced) return "campaign";
  if (price === null) return null;
  if (!onSale) return "campaign";
  return price >= referenceKurus ? "price" : null;
}

/**
 * The reference a card may strike through, or null: a running campaign with an end date (the law requires start and end
 * dates, m.14(1)), an open discount whose reference is above the price, a sellable listing, and never an approved service
 * account's own price (`discountPercent` > 0; its discounted price has no reference). The one gate card, home card and product page use.
 */
export function shownReference(product: { available: boolean; price_kurus: number | null; pricing_snapshot?: Record<string, unknown> | null; discount?: { referenceKurus: number; since: string } },
  { discountPercent = 0, now = new Date() }: { discountPercent?: number; now?: Date } = {}): { referenceKurus: number; since: string; until: Date } | null {
  const { discount, price_kurus: price } = product;
  if (discountPercent > 0 || !discount || !product.available || price === null || product.pricing_snapshot?.price_kind !== "sale") return null;
  const until = saleUntil(product);
  if (!until || until <= now || price >= discount.referenceKurus) return null;
  return { referenceKurus: discount.referenceKurus, since: discount.since, until };
}

/**
 * The campaign's days, date only, in Istanbul time, as short as stays unambiguous: "10–31 Aralık" (one month), "28 Kasım –
 * 5 Aralık" (one year), "28 Aralık 2026 – 5 Ocak 2027". `since` is the Istanbul day the discount began; the last day is the
 * one before `until` when the campaign ends at midnight (`until` is exclusive).
 */
export function campaignWindowText(since: string, until: Date): string {
  const [fromYear, fromMonth, fromDay] = since.split("-").map(Number);
  const last = dayParts.formatToParts(new Date(until.getTime() - 1)).reduce<Record<string, string>>((parts, part) => ({ ...parts, [part.type]: part.value }), {});
  const [toYear, toMonth, toDay] = [Number(last.year), Number(last.month), Number(last.day)];
  const monthName = (month: number) => monthNames.format(new Date(Date.UTC(2026, month - 1, 15)));
  if (fromYear !== toYear) return `${fromDay} ${monthName(fromMonth)} ${fromYear} – ${toDay} ${monthName(toMonth)} ${toYear}`;
  if (fromMonth !== toMonth) return `${fromDay} ${monthName(fromMonth)} – ${toDay} ${monthName(toMonth)}`;
  return fromDay === toDay ? `${fromDay} ${monthName(fromMonth)}` : `${fromDay}–${toDay} ${monthName(fromMonth)}`;
}
const dayParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "numeric", day: "numeric" });
const monthNames = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", month: "long" });
