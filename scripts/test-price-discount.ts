import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { PoolClient } from "pg";
import { isolatedSchema } from "./isolated-schema";
import { campaignWindowText, discountDecision, shouldClose, shownReference } from "../src/modules/store/discount-rule";
import { discountDisplay } from "../src/modules/admin/product-discount-state";
import { evaluateDiscounts, loadDiscountStatus } from "../src/modules/store/price-discount";
import { istanbulDay } from "../src/modules/store/price-history";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";

// Campaign discounts against the lawful 10-day reference (#1872): the pure rule, then the opening and closing in an isolated
// copy of the schema (admin campaign over seeded history, closing reasons, concurrency, the catalog read).
const today = "2026-12-11";
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** A 12-day series ending today (the days the rule reads): `prices` oldest first. */
const history = (prices: (number | null)[]) => prices.map((minPriceKurus, index) => ({ day: shift(today, index - (prices.length - 1)), minPriceKurus }));
const flat = (price: number, extra: (number | null)[] = []) => history([...Array<number>(12 - extra.length).fill(price), ...extra]);
const decide = (series: ReturnType<typeof history>, price: number, extra: Partial<Parameters<typeof discountDecision>[0]> = {}) =>
  discountDecision({ series, coveredSince: "2026-11-01", unsampledDays: [], price, today, campaignStart: "2026-12-01", ...extra });

test("a campaign below the lowest price of the 10 days before it opens a discount from today", () => {
  const result = decide(flat(100_000), 90_000);
  assert.ok(result.ok);
  assert.deepEqual([result.since, result.referenceKurus, result.window.length], [today, 100_000, 10]);
  assert.deepEqual([result.window[0].day, result.window[9].day], ["2026-12-01", "2026-12-10"]);
});

test("the reference is the lowest day of the window", () => {
  const prices = [...Array<number>(12).fill(100_000)]; prices[5] = 95_000;
  const result = decide(history(prices), 90_000);
  assert.ok(result.ok && result.referenceKurus === 95_000);
  assert.deepEqual(decide(history(prices), 95_000), { ok: false, reason: "no-discount" });
});

test("a history shorter than the window proves nothing", () => {
  assert.deepEqual(decide(flat(100_000), 90_000, { coveredSince: "2026-12-02" }), { ok: false, reason: "short-history" });
  assert.deepEqual(decide(flat(100_000), 90_000, { coveredSince: null }), { ok: false, reason: "short-history" });
  assert.ok(decide(flat(100_000), 90_000, { coveredSince: "2026-12-01" }).ok);
});

test("an unsampled or unpriced day in the window refuses; an unsampled today does not", () => {
  assert.deepEqual(decide(flat(100_000), 90_000, { unsampledDays: ["2026-12-05"] }), { ok: false, reason: "unsampled-day" });
  const gap = [...Array<number | null>(12).fill(100_000)]; gap[4] = null;
  assert.deepEqual(decide(history(gap), 90_000), { ok: false, reason: "unpriced-day" });
  assert.ok(decide(flat(100_000), 90_000, { unsampledDays: [today] }).ok);
});

test("a lower price on a day the campaign did not run is not skipped over (lookback is bounded by the real start)", () => {
  // 10 days at 10000, yesterday 8000, campaign starting today at 9000: the reference is 8000, so no discount.
  const prices = [...Array<number>(12).fill(10_000)]; prices[10] = 8_000;
  assert.deepEqual(decide(history(prices), 9_000, { campaignStart: today }), { ok: false, reason: "no-discount" });
  assert.deepEqual(decide(history(prices), 9_000, { campaignStart: null }), { ok: false, reason: "no-discount" });
  // The same history with a campaign that did run yesterday (at 8000) is yesterday's discount against 10000.
  const ran = [...Array<number>(12).fill(10_000)]; ran[10] = 8_000; ran[11] = 8_000;
  const result = decide(history(ran), 8_000, { campaignStart: shift(today, -1) });
  assert.ok(result.ok && result.since === shift(today, -1) && result.referenceKurus === 10_000);
  // A start older than the lookback is still clipped to it.
  assert.ok((decide(history(ran), 8_000, { campaignStart: "2026-12-01" }) as { since: string }).since === shift(today, -1));
  // Without a known start there is no lookback at all.
  assert.deepEqual(decide(flat(100_000, [90_000, 90_000]), 90_000, { campaignStart: null }), { ok: false, reason: "no-discount" });
});

test("the percentage is rounded down: 4.99 is no discount, 5.00 is", () => {
  assert.deepEqual(decide(flat(10_000), 9_501), { ok: false, reason: "no-discount" });
  assert.ok(decide(flat(10_000), 9_500).ok);
  assert.deepEqual(decide(flat(10_000), 10_000), { ok: false, reason: "no-discount" });
  assert.deepEqual(decide(flat(10_000), 12_000), { ok: false, reason: "no-discount" });
});

test("a campaign that began yesterday (the run missed midnight) keeps yesterday as its start", () => {
  const result = decide(flat(100_000, [90_000, 90_000]), 90_000);
  assert.ok(result.ok);
  assert.deepEqual([result.since, result.referenceKurus], ["2026-12-10", 100_000]);
  assert.equal(result.window[9].day, "2026-12-09");
});

test("a day from the start on at or above the reference moves the start to a later day", () => {
  // Yesterday was still at the regular price: the discount starts today, and yesterday belongs to its window.
  assert.equal((decide(flat(100_000, [100_000, 100_000]), 90_000) as { since: string }).since, today);
  // Two days back, lookback 2: the 2nd day was the regular price, so the start is the 1st.
  const result = decide(flat(100_000, [100_000, 90_000, 90_000]), 90_000, { lookbackDays: 2 });
  assert.ok(result.ok && result.since === "2026-12-10");
});

test("an earlier lower price inside the window lowers the reference (a re-run campaign gains nothing)", () => {
  const rerun = [...Array<number>(12).fill(100_000)]; rerun[7] = 80_000;
  assert.deepEqual(decide(history(rerun), 80_000), { ok: false, reason: "no-discount" });
});

test("closing: unlisted, campaign ended, price at the reference; an unpriced listed row stays", () => {
  const base = { price: 90_000, onSale: true, listed: true, referenceKurus: 100_000 };
  assert.equal(shouldClose(base), null);
  assert.equal(shouldClose({ ...base, listed: false, price: null }), "unlisted");
  assert.equal(shouldClose({ ...base, onSale: false }), "campaign");
  assert.equal(shouldClose({ ...base, price: 100_000 }), "price");
  assert.equal(shouldClose({ ...base, price: 120_000 }), "price");
  assert.equal(shouldClose({ ...base, price: null }), null);
  assert.equal(shouldClose({ ...base, ended: true }), "campaign");
  assert.equal(shouldClose({ ...base, replaced: true }), "campaign");
});

test("shownReference: a running dated campaign with an open discount, never a service price", () => {
  const now = new Date("2026-12-11T09:00:00Z");
  const sale = { available: true, price_kurus: 90_000, pricing_snapshot: { price_kind: "sale", list_price_kurus: 120_000, sale_until: "2026-12-20T20:59:00Z" }, discount: { referenceKurus: 100_000, since: "2026-12-10" } };
  assert.deepEqual(shownReference(sale, { now }), { referenceKurus: 100_000, since: "2026-12-10", until: new Date("2026-12-20T20:59:00Z") });
  assert.equal(shownReference(sale, { now, discountPercent: 10 }), null);
  assert.equal(shownReference({ ...sale, discount: undefined }, { now }), null);
  assert.equal(shownReference({ ...sale, pricing_snapshot: { price_kind: "sale", list_price_kurus: 120_000 } }, { now }), null);
  assert.equal(shownReference(sale, { now: new Date("2026-12-21T00:00:00Z") }), null);
  assert.equal(shownReference({ ...sale, price_kurus: 100_000 }, { now }), null);
  assert.equal(shownReference({ ...sale, available: false }, { now }), null);
  assert.equal(shownReference({ ...sale, pricing_snapshot: { price_kind: "fixed" } }, { now }), null);
});

test("campaignWindowText is date only, in Istanbul time, as short as it can be", () => {
  assert.equal(campaignWindowText("2026-12-10", new Date("2026-12-31T20:59:00Z")), "10–31 Aralık");
  assert.equal(campaignWindowText("2026-11-28", new Date("2026-12-05T10:00:00Z")), "28 Kasım – 5 Aralık");
  assert.equal(campaignWindowText("2026-12-28", new Date("2027-01-05T10:00:00Z")), "28 Aralık 2026 – 5 Ocak 2027");
  assert.equal(campaignWindowText("2026-12-10", new Date("2026-12-10T15:00:00Z")), "10 Aralık");
  // Ending at Istanbul midnight, the last day is the one before; 21:00Z is Istanbul midnight.
  assert.equal(campaignWindowText("2026-12-10", new Date("2026-12-20T21:00:00Z")), "10–20 Aralık");
});

let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let client: PoolClient;
let other: PoolClient;
let store: typeof import("../src/modules/admin/product-override-store");
let catalog: typeof import("../src/modules/store/catalog");
let closeDb: () => Promise<void>;
let admin: string;
const [basbug] = storefrontCompanies();
const now = istanbulDay(new Date());

before(async () => {
  schema = await isolatedSchema("price_discount_test");
  client = await schema.pool.connect();
  other = await schema.pool.connect();
  admin = (await schema.pool.query<{ id: string }>(`INSERT INTO accounts(name,email,password_hash,role,approved)
    VALUES('Test Yönetici',$1,'x','admin',true) RETURNING id::text`, [`${randomUUID()}@example.com`])).rows[0].id;
  // The recorder ran on each of the 12 days before today.
  for (let back = 12; back >= 1; back--) await schema.pool.query(`INSERT INTO commerce_price_history_runs(day,started_at,finished_at,priced,written,closed)
    VALUES($1::date,now(),now(),1,0,0)`, [shift(now, -back)]);
  const [{ db }, storeModule, catalogModule] = await Promise.all([import("../src/lib/db"), import("../src/modules/admin/product-override-store"), import("../src/modules/store/catalog")]);
  store = storeModule; catalog = catalogModule;
  closeDb = () => db.end();
});
after(async () => { client?.release(); other?.release(); await closeDb?.(); await schema?.drop(); });

let counter = 0;
/** A priced supplier item and its product, with a recorded price per day: `prices[n]` is the price n days before today, last first. */
async function seeded(prices: number[]) {
  const code = `DSC ${10010 + counter++}`;
  const { rows: [item] } = await schema.pool.query<{ id: string }>(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
    product_count,price_count,stock_count,conflicting,presence,first_seen_at,last_seen_at,changed_at)
    VALUES('basbug',$1,'G','MRK',$2,$3,'{"nf":100}','{"stok":2}',1,1,1,false,'present',now(),now(),now()) RETURNING id::text`,
  [basbug, code, JSON.stringify({ uk: "TEST", ac: `INDIRIM ${code}`, ac2: "", dc: "TL" })]);
  await schema.pool.query("SELECT refresh_product_matches()");
  const productId = (await schema.pool.query<{ product_id: string }>("SELECT product_id::text FROM product_sources WHERE supplier_item_id=$1", [item.id])).rows[0].product_id;
  for (const [index, price] of prices.entries()) {
    if (index + 1 < prices.length && prices[index + 1] === price) continue; // change points only
    await schema.pool.query("INSERT INTO commerce_price_history VALUES($1,$2,$3,$3,$4)", [item.id, shift(now, -(index + 1)), price, productId]);
  }
  return { itemId: item.id, productId };
}
const flatPrices = (price: number, days = 12) => Array<number>(days).fill(price);
const until = `${shift(now, 5)}T12:00`;
const campaign = (productId: string, sale: number, regular = 20_000) => store.persistProductOverride(schema.pool, productId,
  { price_kurus: regular, sale_price_kurus: sale, sale_until: until }, admin);
const discounts = async (itemId: string) => (await schema.pool.query<{ id: string; since: string; reference: number; opening: number; window_days: number; campaign_from: Date | null; campaign_until: Date | null; evidence: { campaignFrom: string | null; campaignUntil: string | null; campaignStart: string; window: { day: string; minPriceKurus: number }[]; coveredSince: string; itemIds: string[]; minPercent: number }; close_reason: string | null; closing: number | null }>(
  `SELECT id::text,to_char(since,'YYYY-MM-DD') AS since,reference_kurus AS reference,opening_price_kurus AS opening,window_days,campaign_from,campaign_until,evidence,close_reason,closing_price_kurus AS closing
  FROM commerce_price_discounts WHERE listing_id=$1 ORDER BY id`, [itemId])).rows;

test("an admin campaign over 11 days of history opens one discount with its evidence; a rerun changes nothing", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  assert.equal((await campaign(productId, 15_000)).ok, true);
  const [row] = await discounts(itemId);
  assert.equal((await discounts(itemId)).length, 1);
  assert.deepEqual([row.since, row.reference, row.opening, row.window_days, row.close_reason], [now, 20_000, 15_000, 10, null]);
  assert.equal(row.evidence.window.length, 10);
  assert.ok(row.evidence.window.every(entry => entry.minPriceKurus === 20_000));
  assert.deepEqual([row.evidence.itemIds, row.evidence.minPercent], [[itemId], 5]);
  assert.ok(row.evidence.campaignFrom === null && row.evidence.campaignUntil !== null && row.evidence.campaignStart === now);
  assert.ok(row.campaign_until !== null && row.campaign_from === null);
  assert.deepEqual(await evaluateDiscounts(client), { opened: 0, closed: 0, open: 1 });
  assert.equal((await discounts(itemId)).length, 1);
});

test("withBestOffers attaches the discount only to the campaign listing", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  assert.equal((await campaign(productId, 15_000)).ok, true);
  const plain = await seeded(flatPrices(20_000, 11));
  const [sale, regular] = await catalog.withBestOffers([(await catalog.getProduct(itemId))!, (await catalog.getProduct(plain.itemId))!]);
  assert.deepEqual(sale.discount, { referenceKurus: 20_000, since: now });
  assert.equal(sale.price_kurus, 15_000);
  assert.equal(regular.discount, undefined);
});

test("a campaign right after an earlier cheaper run gains no discount", async () => {
  // The earlier campaign sold at 15000 five days ago: the lowest price of the window is 15000, not 20000.
  const { itemId, productId } = await seeded([20_000, 20_000, 20_000, 20_000, 15_000, 15_000, 15_000, 15_000, 15_000, 20_000, 20_000, 20_000]);
  assert.equal((await campaign(productId, 15_000)).ok, true);
  assert.deepEqual(await discounts(itemId), []);
});

test("a campaign over a short history opens nothing", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 3));
  assert.equal((await campaign(productId, 15_000)).ok, true);
  assert.deepEqual(await discounts(itemId), []);
  // Opening is only worthwhile if the price is lower: a 4% campaign over full history is no discount either.
  const small = await seeded(flatPrices(20_000, 11));
  assert.equal((await campaign(small.productId, 19_300)).ok, true);
  assert.deepEqual(await discounts(small.itemId), []);
});

test("the discount closes when the price reaches the reference, and the campaign start does not reopen it", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  assert.equal((await store.persistProductOverride(schema.pool, productId, { price_kurus: 30_000, sale_price_kurus: 21_000 }, admin)).ok, true);
  const [row] = await discounts(itemId);
  assert.deepEqual([row.close_reason, row.closing], ["price", 21_000]);
  assert.equal((await discounts(itemId)).length, 1);
});

test("clearing the campaign closes the discount as campaign", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  assert.equal((await store.persistProductOverride(schema.pool, productId, { sale_price_kurus: null, sale_until: null }, admin)).ok, true);
  const [row] = await discounts(itemId);
  assert.deepEqual([row.close_reason, row.closing], ["campaign", 20_000]);
});

test("hiding the product closes the discount as unlisted", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  await store.persistProductOverride(schema.pool, productId, { hidden: true }, admin);
  assert.equal((await discounts(itemId))[0].close_reason, "unlisted");
});

test("concurrent evaluations leave one open row", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  await schema.pool.query("DELETE FROM commerce_price_discounts WHERE listing_id=$1", [itemId]);
  const results = await Promise.all([evaluateDiscounts(client, { productIds: [productId] }), evaluateDiscounts(other, { productIds: [productId] })]);
  assert.equal(results.reduce((sum, result) => sum + result.opened, 0), 1);
  assert.equal((await discounts(itemId)).length, 1);
});

test("a dry run writes nothing", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  await schema.pool.query("DELETE FROM commerce_price_discounts WHERE listing_id=$1", [itemId]);
  assert.deepEqual((await evaluateDiscounts(client, { productIds: [productId], dryRun: true })).opened, 1);
  assert.deepEqual(await discounts(itemId), []);
});

test("a campaign that ran yesterday and is saved again today gains no discount", async () => {
  // Yesterday's price was the earlier campaign's 15000; today's new campaign is 15000 again against that window.
  const { itemId, productId } = await seeded([20_000, 15_000, 20_000, 20_000, 20_000, 20_000, 20_000, 20_000, 20_000, 20_000, 20_000, 20_000]);
  assert.equal((await campaign(productId, 15_000)).ok, true);
  assert.deepEqual(await discounts(itemId), []);
});

test("an expired campaign's row closes when a new campaign is saved without an hourly run in between", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  await schema.pool.query("UPDATE commerce_price_discounts SET campaign_until=now()-interval '1 hour' WHERE listing_id=$1", [itemId]);
  assert.equal((await campaign(productId, 14_000)).ok, true);
  const rows = await discounts(itemId);
  assert.deepEqual(rows.map(row => [row.close_reason, row.opening]), [["campaign", 15_000], [null, 14_000]]);
});

test("a campaign whose terms change closes the old row and is judged afresh", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  assert.equal((await store.persistProductOverride(schema.pool, productId, { sale_until: `${shift(now, 8)}T12:00` }, admin)).ok, true);
  const rows = await discounts(itemId);
  assert.equal(rows[0].close_reason, "campaign");
  // The window ends the day before today, so a same-day replacement is judged against the same 10 earlier days.
  assert.deepEqual(rows.slice(1).map(row => [row.close_reason, row.reference]), [[null, 20_000]]);
});

test("clearing and recreating the campaign the same day opens a new row against the same earlier window", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  await store.persistProductOverride(schema.pool, productId, { sale_price_kurus: null, sale_until: null }, admin);
  await campaign(productId, 15_000);
  assert.deepEqual((await discounts(itemId)).map(row => [row.close_reason, row.reference]), [["campaign", 20_000], [null, 20_000]]);
});

test("a campaign saved today with a backdated start gains no lookback", async () => {
  // Yesterday's lower price was no campaign: the admin backdates sale_from to yesterday, which proves nothing.
  const prices = Array<number>(12).fill(20_000); prices[0] = 17_000;
  const { itemId, productId } = await seeded(prices);
  assert.equal((await store.persistProductOverride(schema.pool, productId, { price_kurus: 20_000, sale_price_kurus: 18_000, sale_from: `${shift(now, -1)}T00:00`, sale_until: until }, admin)).ok, true);
  assert.deepEqual(await discounts(itemId), []);
});

const status = (productId: string) => loadDiscountStatus(schema.pool, productId, new Date());
const rowCount = async () => Number((await schema.pool.query<{ n: string }>("SELECT count(*) AS n FROM commerce_price_discounts")).rows[0].n);

test("loadDiscountStatus returns the open discount with its 10 days of evidence", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  const result = await status(productId);
  assert.equal(result.listings.length, 1);
  const [listing] = result.listings;
  assert.deepEqual([listing.listingId, listing.price, listing.onSale, listing.verdict], [itemId, 15_000, true, null]);
  assert.ok(listing.open);
  assert.deepEqual([listing.open.referenceKurus, listing.open.openingPriceKurus, listing.open.since, listing.open.window.length, listing.open.closedAt], [20_000, 15_000, now, 10, null]);
  assert.deepEqual([result.closed, result.closedTotal], [[], 0]);
  const display = discountDisplay({ campaign: { sale_price_kurus: 15_000, sale_from: null, sale_until: until }, now: `${now}T12:00`, listing, at: new Date() });
  assert.equal(display.state, "shown");
});

test("loadDiscountStatus explains a campaign the history cannot prove yet (short history, with the day the recording began)", async () => {
  const { productId } = await seeded(flatPrices(20_000, 4));
  const removed = (await schema.pool.query<{ day: string }>("DELETE FROM commerce_price_history_runs WHERE day<$1::date RETURNING to_char(day,'YYYY-MM-DD') AS day", [shift(now, -4)])).rows.map(row => row.day);
  try {
    await campaign(productId, 15_000);
    const [listing] = (await status(productId)).listings;
    assert.equal(listing.open, null);
    assert.deepEqual(listing.verdict, { ok: false, reason: "short-history", coveredSince: shift(now, -4) });
  } finally {
    for (const day of removed) await schema.pool.query("INSERT INTO commerce_price_history_runs(day,started_at,finished_at,priced,written,closed) VALUES($1::date,now(),now(),1,0,0)", [day]);
  }
});

test("loadDiscountStatus tells a discount under 5 % from no discount", async () => {
  const small = await seeded(flatPrices(20_000, 11));
  await campaign(small.productId, 19_500);
  const rowsBefore = await rowCount();
  assert.deepEqual((await status(small.productId)).listings[0].verdict, { ok: false, reason: "under-min-percent", referenceKurus: 20_000, coveredSince: shift(now, -12) });
  assert.equal(await rowCount(), rowsBefore);
  const level = await seeded(flatPrices(15_000, 11));
  await campaign(level.productId, 15_000, 20_000);
  assert.deepEqual((await status(level.productId)).listings[0].verdict, { ok: false, reason: "no-discount", coveredSince: shift(now, -12) });
});

test("a campaign without an end date opens a discount the store never shows", async () => {
  const { itemId, productId } = await seeded(flatPrices(20_000, 11));
  assert.equal((await store.persistProductOverride(schema.pool, productId, { price_kurus: 20_000, sale_price_kurus: 15_000 }, admin)).ok, true);
  const [row] = await discounts(itemId);
  assert.ok(row && row.campaign_until === null);
  const [listing] = (await status(productId)).listings;
  assert.ok(listing.open);
  const display = discountDisplay({ campaign: { sale_price_kurus: 15_000, sale_from: null, sale_until: null }, now: `${now}T12:00`, listing, at: new Date() });
  assert.deepEqual(display.state === "hidden" && display.reasons, ["no-end-date"]);
});

test("a cleared campaign shows as a closed discount, and the loader writes nothing", async () => {
  const { productId } = await seeded(flatPrices(20_000, 11));
  await campaign(productId, 15_000);
  await store.persistProductOverride(schema.pool, productId, { sale_price_kurus: null, sale_until: null }, admin);
  const before = await rowCount();
  const result = await status(productId);
  await status(productId);
  assert.equal(await rowCount(), before);
  assert.deepEqual([result.listings, result.closedTotal, result.closed.map(row => row.closeReason)], [[], 1, ["campaign"]]);
  assert.equal(result.closed[0].referenceKurus, 20_000);
});
