import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";
import { guestCartLineKeepDays } from "../src/modules/store/cart-retention";

// Abandoned-cart report (#1866) in an isolated copy of the schema.
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let report: typeof import("../src/modules/admin/cart-report");
let cart: typeof import("../src/modules/store/cart");
let closeDb: () => Promise<void>;

before(async () => {
  schema = await isolatedSchema("cart_report_test");
  const [{ db }, r, c] = await Promise.all([import("../src/lib/db"), import("../src/modules/admin/cart-report"), import("../src/modules/store/cart")]);
  report = r; cart = c;
  closeDb = () => db.end();
});
after(async () => { await closeDb?.(); await schema?.drop(); });

const line = (kind: string, owner: string, product: string, quantity: number, hoursAgo: number | null) => schema.pool.query(
  `INSERT INTO commerce_cart_items (owner_kind,owner_id,product_id,quantity,added_at)
   VALUES ($1,$2,$3,$4,CASE WHEN $5::int IS NULL THEN NULL ELSE now()-make_interval(hours=>$5::int) END)`, [kind, owner, product, quantity, hoursAgo]);
const order = (kind: string, owner: string, status: string, daysAgo: number) => schema.pool.query(
  `INSERT INTO commerce_orders (owner_kind,owner_id,request_key,customer_name,email,phone,address,total_kurus,subtotal_kurus,discount_percent,payment_status,paid_at,created_at)
   VALUES ($1,$2,gen_random_uuid(),'Ayşe','cart@example.invalid','05550000000','Adres',10000,10000,0,$3,
    CASE WHEN $3 IN ('paid','refunded') THEN now()-make_interval(days=>$4::int) END,now()-make_interval(days=>$4::int))`, [kind, owner, status, daysAgo]);

test("cartConversionRate divides converted owners by converted plus abandoned-only, null without either", () => {
  assert.equal(report.cartConversionRate(1, 3), 0.25);
  assert.equal(report.cartConversionRate(2, 0), 1);
  assert.equal(report.cartConversionRate(0, 0), null);
  assert.equal(report.cartReportPeriods.at(-1), guestCartLineKeepDays, "the longest period is how long expired guest lines stay");
});

test("abandoned products: lines older than 24 hours within the period, counted per product; fresh and undated lines left out", async () => {
  const shared = "00000000-0000-4000-8000-000000000001", single = "00000000-0000-4000-8000-000000000002";
  const fresh = "00000000-0000-4000-8000-000000000003", undated = "00000000-0000-4000-8000-000000000004", old = "00000000-0000-4000-8000-000000000005";
  await line("guest", "g1", shared, 2, 48);
  await line("guest", "g2", shared, 1, 30);
  await line("account", "a1", shared, 3, 24 * 10);
  await line("account", "a1", single, 1, 26);
  await line("guest", "g3", fresh, 1, 2);
  await line("guest", "g4", undated, 1, null);
  await line("guest", "g5", old, 4, 24 * 40);

  const month = await report.loadAbandonedProducts(30);
  assert.deepEqual(month.map(row => [row.product_id, row.carts, row.quantity]), [[shared, 3, 6], [single, 1, 1]]);
  assert.equal(month[0].name, "Ürün artık satışta değil", "a product no longer on sale keeps its row");
  assert.equal(month[0].available, false);
  assert.equal(month[0].price_kurus, null);
  const week = await report.loadAbandonedProducts(7);
  assert.deepEqual(week.map(row => [row.product_id, row.carts, row.quantity]), [[shared, 2, 3], [single, 1, 1]]);
  assert.deepEqual((await report.loadAbandonedProducts(90)).map(row => row.product_id), [shared, old, single]);
});

test("cart totals: abandoned owners, pieces, paid store orders and converted owners in the period", async () => {
  await order("account", "a1", "paid", 1);      // converted abandoned owner
  await order("guest", "g9", "paid", 3);        // paid without an abandoned line
  await order("guest", "g9", "none", 2);        // legacy offline order: handled
  await order("guest", "g1", "awaiting", 1);    // unpaid: not converted
  await order("guest", "g2", "paid", 40);       // outside the 30-day period
  await order("guest", "g2", "refunded", 5);    // paid, refunded later: still a conversion
  await order("guest", "g1", "cancelled", 1);   // cancelled before paying: not counted
  await schema.pool.query(`INSERT INTO commerce_orders (owner_kind,owner_id,request_key,customer_name,email,phone,address,total_kurus,subtotal_kurus,discount_percent,payment_status)
    VALUES ('partner','p1',gen_random_uuid(),'Bayi','p@example.invalid','05550000000','Adres',10000,10000,0,'on_account')`);
  const totals = await report.loadCartTotals(30);
  assert.deepEqual(totals, { abandoned_carts: 3, abandoned_quantity: 7, paid_orders: 4, converted_owners: 3, abandoned_only: 1 });
  const week = await report.loadCartTotals(7);
  assert.equal(week.abandoned_carts, 3);
  assert.equal(week.abandoned_only, 1);
});

test("merging a guest cart keeps the older added_at and adds quantities", async () => {
  const account = "merge-account", guest = "merge-guest";
  const both = "00000000-0000-4000-8000-0000000000a1", guestOnly = "00000000-0000-4000-8000-0000000000a2", undated = "00000000-0000-4000-8000-0000000000a3";
  await line("account", account, both, 1, 5);
  await line("guest", guest, both, 2, 50);
  await line("guest", guest, guestOnly, 1, 30);
  await line("account", account, undated, 1, null);
  await line("guest", guest, undated, 1, 40);
  await cart.moveGuestCartLines(schema.pool, account, guest);
  const rows = (await schema.pool.query<{ product_id: string; quantity: number; hours: number }>(
    `SELECT product_id::text,quantity,round(extract(epoch FROM now()-added_at)/3600)::int AS hours FROM commerce_cart_items
     WHERE owner_kind='account' AND owner_id=$1 ORDER BY product_id`, [account])).rows;
  assert.deepEqual(rows.map(row => [row.product_id, row.quantity, row.hours]), [[both, 3, 50], [guestOnly, 1, 30], [undated, 2, 40]]);
  assert.equal((await schema.pool.query("SELECT 1 FROM commerce_cart_items WHERE owner_kind='guest' AND owner_id=$1", [guest])).rowCount, 0);
});
