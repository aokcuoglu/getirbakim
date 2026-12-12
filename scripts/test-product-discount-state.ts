import assert from "node:assert/strict";
import { test } from "node:test";
import { closeReasonLabels, discountDisplay, hiddenText, hiddenTone, missingCampaignEnd, type DiscountHidden } from "../src/modules/admin/product-discount-state";
import type { DiscountRow, ListingDiscount } from "../src/modules/store/price-discount";

// Why a campaign does or does not strike its old price through (#1906, #1907): pure decisions of what the admin sees.
const at = new Date("2026-12-11T09:00:00Z");
const now = "2026-12-11T12:00";
const until = "2026-12-20T12:00";
const campaign = { sale_price_kurus: 15_000, sale_from: null, sale_until: until };
const row: DiscountRow = { id: "1", listingId: "L", since: "2026-12-10", openedAt: at, referenceKurus: 20_000, openingPriceKurus: 15_000, campaignFrom: null,
  campaignUntil: new Date("2026-12-20T09:00:00Z"), closedAt: null, closeReason: null, closingPriceKurus: null, window: [], coveredSince: "2026-11-01" };
const shownRow = { available: true, price_kurus: 15_000, pricing_snapshot: { price_kind: "sale", sale_until: "2026-12-20T09:00:00Z" } };
const listing = (extra: Partial<ListingDiscount> = {}): ListingDiscount => ({ listingId: "L", price: 15_000, onSale: true, listed: true, shown: shownRow, open: row, verdict: null, ...extra });
const hidden = (value: ReturnType<typeof discountDisplay>) => value.state === "hidden" ? value.reasons : [value.state];

test("missingCampaignEnd: a campaign price without an end date", () => {
  assert.equal(missingCampaignEnd({ sale_price_kurus: 15_000, sale_until: null }), true);
  assert.equal(missingCampaignEnd({ sale_price_kurus: 15_000, sale_until: "" }), true);
  assert.equal(missingCampaignEnd({ sale_price_kurus: 15_000, sale_until: until }), false);
  assert.equal(missingCampaignEnd({ sale_price_kurus: null, sale_until: null }), false);
});

test("no campaign shows nothing; a campaign that has not started or has ended says so", () => {
  assert.deepEqual(discountDisplay({ campaign: null, now, listing: listing(), at }), { state: "none" });
  assert.deepEqual(discountDisplay({ campaign: { ...campaign, sale_price_kurus: null }, now, listing: listing(), at }), { state: "none" });
  assert.deepEqual(hidden(discountDisplay({ campaign: { ...campaign, sale_from: "2026-12-12T00:00" }, now, listing: null, at })), ["not-started"]);
  assert.deepEqual(hidden(discountDisplay({ campaign: { ...campaign, sale_until: "2026-12-11T12:00" }, now, listing: listing(), at })), ["ended"]);
});

test("an unlisted listing or one that is not on sale", () => {
  assert.deepEqual(hidden(discountDisplay({ campaign, now, listing: null, at })), ["unlisted"]);
  assert.deepEqual(hidden(discountDisplay({ campaign, now, listing: listing({ listed: false }), at })), ["unlisted"]);
  assert.deepEqual(hidden(discountDisplay({ campaign, now, listing: listing({ onSale: false }), at })), ["not-below-regular"]);
});

test("an open discount of a dated campaign is shown with its reference and window", () => {
  const display = discountDisplay({ campaign, now, listing: listing(), at });
  assert.ok(display.state === "shown");
  assert.deepEqual([display.referenceKurus, display.since, display.windowText], [20_000, "2026-12-10", "10–20 Aralık"]);
});

test("an open discount of a campaign without an end date is never shown", () => {
  const display = discountDisplay({ campaign: { ...campaign, sale_until: null }, now, listing: listing({ shown: { ...shownRow, pricing_snapshot: { price_kind: "sale" } } }), at });
  assert.deepEqual(hidden(display), ["no-end-date"]);
});

test("an open discount hidden because the price reached the reference or the product is out of stock", () => {
  assert.deepEqual(hidden(discountDisplay({ campaign, now, listing: listing({ price: 20_000, shown: { ...shownRow, price_kurus: 20_000 } }), at })), ["price-at-reference"]);
  assert.deepEqual(hidden(discountDisplay({ campaign, now, listing: listing({ shown: { ...shownRow, available: false } }), at })), ["out-of-stock"]);
  assert.deepEqual(hidden(discountDisplay({ campaign: { ...campaign, sale_until: null }, now, listing: listing({ shown: { ...shownRow, available: false, pricing_snapshot: { price_kind: "sale" } } }), at })), ["no-end-date", "out-of-stock"]);
  const display = discountDisplay({ campaign, now, listing: listing({ shown: { ...shownRow, available: false } }), at });
  assert.ok(display.state === "hidden" && display.referenceKurus === 20_000);
});

test("without an open discount the verdict's refusal is passed through", () => {
  for (const reason of ["short-history", "unsampled-day", "unpriced-day", "raised-since-start"] as const) {
    const display = discountDisplay({ campaign, now, listing: listing({ open: null, verdict: { ok: false, reason, coveredSince: "2026-12-05" } }), at });
    assert.deepEqual(hidden(display), [reason]);
    assert.ok(display.state === "hidden" && display.coveredSince === "2026-12-05");
  }
  assert.deepEqual(hidden(discountDisplay({ campaign, now, listing: listing({ open: null, verdict: { ok: false, reason: "no-discount", coveredSince: null } }), at })), ["price-at-reference"]);
  const small = discountDisplay({ campaign, now, listing: listing({ open: null, verdict: { ok: false, reason: "under-min-percent", referenceKurus: 20_000, coveredSince: null } }), at });
  assert.ok(small.state === "hidden" && small.reasons[0] === "under-min-percent" && small.referenceKurus === 20_000);
});

test("a passing verdict is pending the next hourly run; a missing end date comes first", () => {
  assert.deepEqual(hidden(discountDisplay({ campaign, now, listing: listing({ open: null, verdict: { ok: true, referenceKurus: 20_000 } }), at })), ["pending"]);
  assert.deepEqual(hidden(discountDisplay({ campaign: { ...campaign, sale_until: null }, now, listing: listing({ open: null, verdict: { ok: false, reason: "unsampled-day", coveredSince: null } }), at })), ["no-end-date", "unsampled-day"]);
});

test("every reason has a text and a tone; every close reason a label", () => {
  const all: DiscountHidden[] = ["not-started", "ended", "unlisted", "not-below-regular", "no-end-date", "out-of-stock", "price-at-reference", "under-min-percent",
    "short-history", "unsampled-day", "unpriced-day", "raised-since-start", "pending"];
  for (const reason of all) { assert.ok(hiddenText(reason).length > 10, reason); assert.ok(hiddenTone[reason], reason); }
  assert.equal(hiddenText("under-min-percent", { reference: "₺200,00" }), "İndirim %5'in altında (referans ₺200,00).");
  assert.match(hiddenText("short-history", { coveredSince: "2026-12-05" }), /2026-12-05 tarihinde başladı/);
  assert.deepEqual(Object.keys(closeReasonLabels).sort(), ["campaign", "price", "unlisted"]);
});
