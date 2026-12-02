import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import * as nextServer from "next/server";
import { isolatedSchema } from "./isolated-schema";

// The /yonetim/partnerler discount action (#1130) in an isolated copy of the schema: admin first, validation, known
// partners only, and the audit row naming the admin. Also the per-order invoice undo action of /yonetim/siparisler (#1038)
// and the webhook requeue actions (#1002). Pricing with the discount is covered in scripts/test-partner-orders.ts.
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let actions: typeof import("../src/modules/admin/partner-actions");
let customers: typeof import("../src/modules/partner/customers");
let customerList: typeof import("../src/modules/admin/partner-customers");
let closeDb: () => Promise<void>;
let admin = "";
// null = not signed in as an admin: requireAdmin redirects (throws) like the real one.
let signedIn: string | null = null;
const originalKeys = process.env.PARTNER_API_KEYS;
const originalWebhooks = process.env.PARTNER_WEBHOOKS_JSON;
const originalFetch = globalThis.fetch;
// Work handed to after(): run by the test when it wants to.
const afterTasks: (() => unknown)[] = [];

mock.module("next/navigation", { namedExports: { redirect: (to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); } } });
mock.module("next/cache", { namedExports: { revalidatePath: () => undefined } });
mock.module("next/server", { namedExports: { ...nextServer, after: (task: () => unknown) => { afterTasks.push(task); } } });
mock.module("../src/modules/auth/session.ts", { namedExports: { requireAdmin: async () => {
  if (!signedIn) throw new Error("NEXT_REDIRECT /giris");
  return { id: signedIn };
} } });

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const settings = async () => (await schema.pool.query<{ partner_code: string; discount_bps: number | null; updated_by: string | null }>(
  "SELECT partner_code,discount_bps,updated_by::text FROM partner_settings ORDER BY partner_code")).rows;
const changes = async () => (await schema.pool.query<{ partner_code: string; old_discount_bps: number | null; new_discount_bps: number | null; changed_by: string | null }>(
  "SELECT partner_code,old_discount_bps,new_discount_bps,changed_by::text FROM partner_discount_changes ORDER BY id")).rows;

before(async () => {
  schema = await isolatedSchema("partner_discount_test");
  process.env.PARTNER_API_KEYS = `bakimx:${"k".repeat(24)}`;
  // Only bakimx has an endpoint; "other" is known through its orders.
  process.env.PARTNER_WEBHOOKS_JSON = JSON.stringify({ bakimx: { url: "https://bakimx.example.invalid/hooks", secret: "s".repeat(32) } });
  admin = (await schema.pool.query<{ id: string }>(`INSERT INTO accounts(name,email,password_hash,role,approved)
    VALUES('Admin','discount@example.invalid','x','admin',true) RETURNING id::text`)).rows[0].id;
  const [{ db }, actionsModule, customersModule, listModule] = await Promise.all([import("../src/lib/db"), import("../src/modules/admin/partner-actions"),
    import("../src/modules/partner/customers"), import("../src/modules/admin/partner-customers")]);
  actions = actionsModule;
  customerList = listModule;
  customers = customersModule;
  closeDb = () => db.end();
});
beforeEach(async () => {
  signedIn = null;
  afterTasks.length = 0;
  globalThis.fetch = originalFetch;
  await schema.pool.query("DELETE FROM partner_settings; DELETE FROM partner_discount_changes; DELETE FROM partner_customers; DELETE FROM partner_customer_discount_changes; DELETE FROM commerce_orders WHERE owner_kind='partner'");
});
after(async () => {
  if (originalKeys === undefined) delete process.env.PARTNER_API_KEYS; else process.env.PARTNER_API_KEYS = originalKeys;
  if (originalWebhooks === undefined) delete process.env.PARTNER_WEBHOOKS_JSON; else process.env.PARTNER_WEBHOOKS_JSON = originalWebhooks;
  globalThis.fetch = originalFetch;
  await closeDb?.(); await schema?.drop();
});

test("the discount action needs an admin before it reads or writes anything", async () => {
  await assert.rejects(actions.savePartnerDiscountRate(form({ partner: "bakimx", discount: "10" })), /NEXT_REDIRECT \/giris/);
  assert.deepEqual(await settings(), []);
  assert.deepEqual(await changes(), []);
});

test("an admin saves a percent as basis points with an audit row; empty clears it", async () => {
  signedIn = admin;
  await assert.rejects(actions.savePartnerDiscountRate(form({ partner: "bakimx", discount: "12,5" })), /NEXT_REDIRECT \/yonetim\/partnerler\?discount=bakimx$/);
  assert.deepEqual(await settings(), [{ partner_code: "bakimx", discount_bps: 1250, updated_by: admin }]);
  await assert.rejects(actions.savePartnerDiscountRate(form({ partner: "bakimx", discount: "" })), /discount=bakimx$/);
  assert.equal((await settings())[0].discount_bps, null);
  assert.deepEqual(await changes(), [
    { partner_code: "bakimx", old_discount_bps: null, new_discount_bps: 1250, changed_by: admin },
    { partner_code: "bakimx", old_discount_bps: 1250, new_discount_bps: null, changed_by: admin },
  ]);
});

test("an invalid rate or an unknown partner is refused without a write", async () => {
  signedIn = admin;
  await assert.rejects(actions.savePartnerDiscountRate(form({ partner: "bakimx", discount: "95" })), /NEXT_REDIRECT \/yonetim\/partnerler\?error=discount&partner=bakimx$/);
  await assert.rejects(actions.savePartnerDiscountRate(form({ partner: "bakimx", discount: "abc" })), /error=discount&partner=bakimx$/);
  // An unknown code is not echoed back.
  await assert.rejects(actions.savePartnerDiscountRate(form({ partner: "stranger", discount: "10" })), /NEXT_REDIRECT \/yonetim\/partnerler\?error=discount$/);
  assert.deepEqual(await settings(), []);
  assert.deepEqual(await changes(), []);
});

test("a customer's discount (#1207) is saved with an audit row naming the admin; nothing is recorded unchanged or for an unknown customer", async () => {
  await schema.pool.query("DELETE FROM partner_customers; DELETE FROM partner_customer_discount_changes");
  const customerChanges = async () => (await schema.pool.query<{ partner_code: string; customer_ref: string; old_discount_bps: number | null; new_discount_bps: number | null; changed_by: string | null }>(
    "SELECT partner_code,customer_ref,old_discount_bps,new_discount_bps,changed_by::text FROM partner_customer_discount_changes ORDER BY id")).rows;
  const customer = async () => (await schema.pool.query<{ discount_bps: number | null; label: string; updated_by: string | null }>(
    "SELECT discount_bps,label,updated_by::text FROM partner_customers WHERE partner_code='bakimx' AND external_ref='ws_42'")).rows[0];
  // Only a customer the API has seen can be rated.
  assert.deepEqual(await customers.saveCustomerDiscount("bakimx", "ws_42", 1500, admin), { changed: false, found: false });
  assert.deepEqual(await customerChanges(), []);
  await customers.seePartnerCustomer("bakimx", "ws_42");
  assert.deepEqual(await customers.saveCustomerDiscount("bakimx", "ws_42", 1500, admin), { changed: true, found: true });
  assert.deepEqual(await customers.saveCustomerDiscount("bakimx", "ws_42", 1500, admin), { changed: false, found: true });
  assert.deepEqual(await customers.saveCustomerDiscount("bakimx", "ws_42", null, admin), { changed: true, found: true });
  assert.deepEqual(await customerChanges(), [
    { partner_code: "bakimx", customer_ref: "ws_42", old_discount_bps: null, new_discount_bps: 1500, changed_by: admin },
    { partner_code: "bakimx", customer_ref: "ws_42", old_discount_bps: 1500, new_discount_bps: null, changed_by: admin },
  ]);
  // Another partner's customer of the same reference is another customer.
  assert.deepEqual(await customers.saveCustomerDiscount("other", "ws_42", 1500, admin), { changed: false, found: false });
  // The label is the panel's name for the customer; the partner's own discount is untouched throughout.
  assert.deepEqual(await customers.saveCustomerLabel("bakimx", "ws_42", "  Usta Oto Kadıköy ", admin), { found: true });
  assert.deepEqual(await customer(), { discount_bps: null, label: "Usta Oto Kadıköy", updated_by: admin });
  assert.deepEqual(await customers.saveCustomerLabel("bakimx", "ws_43", "Yok", admin), { found: false });
  await assert.rejects(customers.saveCustomerLabel("bakimx", "ws_42", "x".repeat(121), admin), /check/i);
  assert.deepEqual(await settings(), []);
  assert.deepEqual(await changes(), []);
});

const invoicedOrder = async () => (await schema.pool.query<{ id: string; number: string }>(`INSERT INTO commerce_orders(owner_kind,owner_id,request_key,customer_name,email,phone,address,
  total_kurus,subtotal_kurus,discount_percent,status,payment_status,delivered_at,partner_invoiced_at,partner_invoice_ref,partner_invoiced_by)
  VALUES('partner','bakimx',gen_random_uuid(),'Usta Oto','p@example.invalid','5551234567','Adres',1000,1000,0,'delivered','on_account',now(),
  ('2026-11-15'::date)::timestamp AT TIME ZONE 'Europe/Istanbul','GBA-1038',$1) RETURNING id::text,number::text`, [admin])).rows[0];
const invoiceState = async (id: string) => (await schema.pool.query<{ ref: string | null; audits: number }>(
  "SELECT partner_invoice_ref AS ref,(SELECT count(*)::int FROM partner_invoice_changes c WHERE c.order_id=o.id) AS audits FROM commerce_orders o WHERE id=$1", [id])).rows[0];
const undoForm = (order: string, reason: string) => form({ order, invoiceRef: "GBA-1038", invoiceDate: "2026-11-15", reason, back: "/yonetim/siparisler?status=delivered&sahip=partner&page=2" });

test("the mandatory customer header action (#1537) needs an admin and a known partner; it sets and clears the flag naming the admin", async () => {
  const flags = async () => (await schema.pool.query<{ partner_code: string; customer_ref_required: boolean; by: string | null }>(
    "SELECT partner_code,customer_ref_required,customer_ref_required_by::text AS by FROM partner_settings")).rows;
  await assert.rejects(actions.setPartnerCustomerRequired(form({ partner: "bakimx", required: "1" })), /NEXT_REDIRECT \/giris/);
  assert.deepEqual(await flags(), []);
  signedIn = admin;
  await assert.rejects(actions.setPartnerCustomerRequired(form({ partner: "stranger", required: "1" })), /NEXT_REDIRECT \/yonetim\/partnerler\/musteriler\?error=required$/);
  await assert.rejects(actions.setPartnerCustomerRequired(form({ partner: "bakimx", required: "yes" })), /\?partner=bakimx&error=required$/);
  assert.deepEqual(await flags(), []);
  await assert.rejects(actions.setPartnerCustomerRequired(form({ partner: "bakimx", required: "1" })), /NEXT_REDIRECT \/yonetim\/partnerler\/musteriler\?partner=bakimx&required=on$/);
  assert.deepEqual(await flags(), [{ partner_code: "bakimx", customer_ref_required: true, by: admin }]);
  const on = (await customerList.adminPartnerCustomers({ partner: "bakimx" })).required;
  assert.deepEqual([on.on, on.by, on.at instanceof Date], [true, "Admin", true]);
  await assert.rejects(actions.setPartnerCustomerRequired(form({ partner: "bakimx", required: "0" })), /required=off$/);
  assert.deepEqual(await flags(), [{ partner_code: "bakimx", customer_ref_required: false, by: admin }]);
  assert.equal((await customerList.adminPartnerCustomers({ partner: "bakimx" })).required.on, false);
});

test("the per-order invoice undo (#1038) needs an admin and a reason, then returns to the order list with the order number", async () => {
  const order = await invoicedOrder(), last = await invoicedOrder();
  await assert.rejects(actions.undoPartnerOrderInvoiceMark({ status: "idle" }, undoForm(order.id, "Yanlış faturaya girdi")), /NEXT_REDIRECT \/giris/);
  assert.deepEqual(await invoiceState(order.id), { ref: "GBA-1038", audits: 0 });
  signedIn = admin;
  const short = await actions.undoPartnerOrderInvoiceMark({ status: "idle" }, undoForm(order.id, " abc "));
  assert.equal(short.status, "error");
  assert.ok(short.errors?.reason?.length);
  assert.deepEqual(await invoiceState(order.id), { ref: "GBA-1038", audits: 0 });
  const done = await actions.undoPartnerOrderInvoiceMark({ status: "idle" }, undoForm(order.id, "Yanlış faturaya girdi"));
  assert.equal(done.status, "success");
  assert.ok(done.next?.startsWith("/yonetim/siparisler?"));
  const next = new URLSearchParams(done.next?.split("?")[1]);
  assert.deepEqual([next.get("invoice_undone"), next.get("status"), next.get("sahip"), next.get("page")], [order.number, "delivered", "partner", "2"]);
  assert.deepEqual(await invoiceState(order.id), { ref: null, audits: 1 });
  // The invoice's last order says so: invoice_emptied instead of invoice_undone.
  const emptied = await actions.undoPartnerOrderInvoiceMark({ status: "idle" }, undoForm(last.id, "Yanlış faturaya girdi"));
  const lastNext = new URLSearchParams(emptied.next?.split("?")[1]);
  assert.deepEqual([lastNext.get("invoice_emptied"), lastNext.get("invoice_undone")], [last.number, null]);
  const again = await actions.undoPartnerOrderInvoiceMark({ status: "idle" }, undoForm(order.id, "Yanlış faturaya girdi"));
  assert.deepEqual([again.status, again.next], ["error", undefined]);
  assert.match(again.message ?? "", /artık faturalandı olarak işaretli değil/);
});

/** A partner order with one webhook event given up (dead). */
async function deadWebhook(partner = "bakimx") {
  const order = (await schema.pool.query<{ id: string }>(`INSERT INTO commerce_orders(owner_kind,owner_id,request_key,customer_name,email,phone,address,
    total_kurus,subtotal_kurus,discount_percent,status,payment_status) VALUES('partner',$1,gen_random_uuid(),'Usta Oto','p@example.invalid','5551234567','Adres',1000,1000,0,'pending','on_account')
    RETURNING id::text`, [partner])).rows[0].id;
  await schema.pool.query("UPDATE commerce_orders SET status='confirmed' WHERE id=$1", [order]);
  return (await schema.pool.query<{ id: string }>(`UPDATE partner_webhook_events SET status='dead',attempts=15,last_error='gave up after 15 attempts: HTTP 500',
    created_at=now()-interval '73 hours' WHERE order_id=$1 RETURNING id::text`, [order])).rows[0].id;
}
const webhookRow = async (id: string) => (await schema.pool.query<{ status: string; attempts: number; requeued_by: string | null }>(
  "SELECT status,attempts,requeued_by::text FROM partner_webhook_events WHERE id=$1", [id])).rows[0];
/** Answers every webhook POST with `status` and counts them. */
function answer(status: number) {
  const calls: string[] = [];
  globalThis.fetch = async input => { calls.push(String(input)); return new Response(null, { status }); };
  return calls;
}

test("the webhook requeue actions (#1002) need an admin before they read or write anything", async () => {
  const id = await deadWebhook();
  const calls = answer(204);
  await assert.rejects(actions.requeuePartnerWebhookEvent(form({ event: id })), /NEXT_REDIRECT \/giris/);
  await assert.rejects(actions.requeuePartnerWebhookEvents(form({ partner: "bakimx" })), /NEXT_REDIRECT \/giris/);
  assert.deepEqual(await webhookRow(id), { status: "dead", attempts: 15, requeued_by: null });
  assert.deepEqual([calls.length, afterTasks.length], [0, 0]);
});

test("an invalid event, an unknown partner or a partner without an endpoint is refused without a write", async () => {
  signedIn = admin;
  const id = await deadWebhook(), other = await deadWebhook("other");
  const calls = answer(204);
  await assert.rejects(actions.requeuePartnerWebhookEvent(form({ event: "not-a-uuid" })), /NEXT_REDIRECT \/yonetim\/partnerler\?webhook=gone$/);
  await assert.rejects(actions.requeuePartnerWebhookEvent(form({ event: crypto.randomUUID() })), /webhook=gone$/);
  await assert.rejects(actions.requeuePartnerWebhookEvent(form({ event: other })), /NEXT_REDIRECT \/yonetim\/partnerler\?webhook=no_endpoint&partner=other$/);
  await assert.rejects(actions.requeuePartnerWebhookEvents(form({ partner: "other" })), /webhook=no_endpoint&partner=other$/);
  // An unknown code is not echoed back.
  await assert.rejects(actions.requeuePartnerWebhookEvents(form({ partner: "stranger" })), /NEXT_REDIRECT \/yonetim\/partnerler\?webhook=gone$/);
  for (const event of [id, other]) assert.deepEqual(await webhookRow(event), { status: "dead", attempts: 15, requeued_by: null });
  assert.deepEqual([calls.length, afterTasks.length], [0, 0]);
});

test("an admin's requeue of one event sends it at once and says whether the endpoint took it", async () => {
  signedIn = admin;
  const delivered = await deadWebhook();
  const ok = answer(204);
  await assert.rejects(actions.requeuePartnerWebhookEvent(form({ event: delivered })), /NEXT_REDIRECT \/yonetim\/partnerler\?webhook=delivered&partner=bakimx$/);
  assert.deepEqual(await webhookRow(delivered), { status: "delivered", attempts: 1, requeued_by: admin });
  assert.deepEqual(ok, ["https://bakimx.example.invalid/hooks"]);
  // A second click finds no dead row.
  await assert.rejects(actions.requeuePartnerWebhookEvent(form({ event: delivered })), /webhook=gone$/);

  const failing = await deadWebhook();
  answer(500);
  const original = console.error;
  console.error = () => undefined;
  try {
    await assert.rejects(actions.requeuePartnerWebhookEvent(form({ event: failing })), /NEXT_REDIRECT \/yonetim\/partnerler\?webhook=pending&partner=bakimx$/);
  } finally { console.error = original; }
  assert.deepEqual(await webhookRow(failing), { status: "pending", attempts: 1, requeued_by: admin });
});

test("an admin's requeue of a partner's given-up events queues them all and sends them after the answer", async () => {
  signedIn = admin;
  await schema.pool.query("UPDATE partner_webhook_events SET status='delivered' WHERE status<>'delivered'");
  const ids = [await deadWebhook(), await deadWebhook()], other = await deadWebhook("other");
  const calls = answer(204);
  await assert.rejects(actions.requeuePartnerWebhookEvents(form({ partner: "bakimx" })), /NEXT_REDIRECT \/yonetim\/partnerler\?webhook=queued&partner=bakimx&count=2$/);
  for (const id of ids) assert.deepEqual(await webhookRow(id), { status: "pending", attempts: 0, requeued_by: admin });
  assert.deepEqual(await webhookRow(other), { status: "dead", attempts: 15, requeued_by: null });
  assert.equal(calls.length, 0, "nothing is sent before the answer");
  assert.equal(afterTasks.length, 1);
  await afterTasks[0]();
  for (const id of ids) assert.equal((await webhookRow(id)).status, "delivered");
  assert.equal(calls.length, 2);
  // Nothing left to requeue.
  await assert.rejects(actions.requeuePartnerWebhookEvents(form({ partner: "bakimx" })), /webhook=gone$/);
  assert.equal(afterTasks.length, 1);
});

const customerRow = async (ref: string) => (await schema.pool.query<{ discount_bps: number | null; label: string }>(
  "SELECT discount_bps,label FROM partner_customers WHERE partner_code='bakimx' AND external_ref=$1", [ref])).rows[0];
const customerAudits = async () => (await schema.pool.query<{ customer_ref: string; changed_by: string | null }>(
  "SELECT customer_ref,changed_by::text FROM partner_customer_discount_changes ORDER BY id")).rows;
const customerForm = (values: Record<string, string>) => form({ partner: "bakimx", ref: "ws_42", label: "", discount: "", expected: "", ...values });

test("the customer action (#1535) needs an admin before it writes anything", async () => {
  await customers.seePartnerCustomer("bakimx", "ws_42");
  await assert.rejects(actions.savePartnerCustomer({ status: "idle" }, customerForm({ discount: "10", label: "Usta" })), /NEXT_REDIRECT \/giris/);
  assert.deepEqual(await customerRow("ws_42"), { discount_bps: null, label: "" });
  assert.deepEqual(await customerAudits(), []);
});

test("the customer action refuses a bad label, rate, reference, partner or an unseen customer without a write", async () => {
  signedIn = admin;
  await customers.seePartnerCustomer("bakimx", "ws_42");
  const long = await actions.savePartnerCustomer({ status: "idle" }, customerForm({ label: "x".repeat(121) }));
  assert.equal(long.status, "error");
  assert.ok(long.errors?.label?.length);
  for (const discount of ["95", "abc"]) {
    const bad = await actions.savePartnerCustomer({ status: "idle" }, customerForm({ discount }));
    assert.equal(bad.status, "error");
    assert.ok(bad.errors?.discount?.length);
  }
  assert.equal((await actions.savePartnerCustomer({ status: "idle" }, customerForm({ ref: "bad ref!", discount: "10" }))).status, "error");
  assert.match((await actions.savePartnerCustomer({ status: "idle" }, customerForm({ partner: "stranger", discount: "10" }))).message ?? "", /Partner bulunamadı/);
  const unseen = await actions.savePartnerCustomer({ status: "idle" }, customerForm({ ref: "ws_99", discount: "10" }));
  assert.match(unseen.message ?? "", /artık kayıtlı değil/);
  assert.deepEqual(await customerRow("ws_42"), { discount_bps: null, label: "" });
  assert.deepEqual(await customerAudits(), []);
});

test("the customer action refuses a save when the rate changed since the dialog opened", async () => {
  signedIn = admin;
  await customers.seePartnerCustomer("bakimx", "ws_42");
  await customers.saveCustomerDiscount("bakimx", "ws_42", 1000, admin);
  const stale = await actions.savePartnerCustomer({ status: "idle" }, customerForm({ label: "Yeni ad", discount: "", expected: "" }));
  assert.match(stale.message ?? "", /siz düzenlerken değişti/);
  assert.deepEqual(await customerRow("ws_42"), { discount_bps: 1000, label: "" });
  const fresh = await actions.savePartnerCustomer({ status: "idle" }, customerForm({ label: "Yeni ad", discount: "10", expected: "1000" }));
  assert.equal(fresh.status, "success");
  assert.deepEqual(await customerRow("ws_42"), { discount_bps: 1000, label: "Yeni ad" });
});

test("an admin saves a customer's rate and name; an empty rate falls back to the partner's", async () => {
  signedIn = admin;
  await customers.seePartnerCustomer("bakimx", "ws_42");
  const saved = await actions.savePartnerCustomer({ status: "idle" }, customerForm({ discount: "12,5", label: "  Usta Oto  ", q: "usta", sort: "orders", dir: "desc", page: "2", rate: "bogus" }));
  assert.equal(saved.status, "success");
  const next = new URL(saved.next ?? "", "https://example.invalid");
  assert.equal(next.pathname, "/yonetim/partnerler/musteriler");
  assert.deepEqual([next.searchParams.get("saved"), next.searchParams.get("partner"), next.searchParams.get("q"), next.searchParams.get("sort")], ["ws_42", "bakimx", "usta", "orders"]);
  assert.deepEqual(await customerRow("ws_42"), { discount_bps: 1250, label: "Usta Oto" });
  assert.deepEqual(await customerAudits(), [{ customer_ref: "ws_42", changed_by: admin }]);
  assert.deepEqual(await customers.cachedCustomerDiscount("bakimx", "ws_42", 0), { discountBps: 1250, source: "customer" });
  await actions.savePartnerCustomer({ status: "idle" }, customerForm({ discount: "", label: "Usta Oto", expected: "1250" }));
  assert.equal((await customerRow("ws_42")).discount_bps, null);
  assert.equal((await customerAudits()).length, 2);
  assert.deepEqual(await customers.cachedCustomerDiscount("bakimx", "ws_42", 0), { discountBps: 0, source: "none" });
});

/** A partner order that carries a customer reference. */
const referencedOrder = (ref: string, status = "pending", partner = "bakimx") => schema.pool.query(`INSERT INTO commerce_orders(owner_kind,owner_id,request_key,customer_name,email,phone,address,
  total_kurus,subtotal_kurus,discount_percent,status,payment_status,partner_customer_ref) VALUES('partner',$1,gen_random_uuid(),'Usta Oto','p@example.invalid','5551234567','Adres',1000,1000,0,$2,'on_account',$3)`,
  [partner, status, ref]);

test("the customer list (#1535) needs an admin, counts live orders per customer and reports unregistered references without listing them", async () => {
  await assert.rejects(customerList.adminPartnerCustomers({ partner: "bakimx" }), /NEXT_REDIRECT \/giris/);
  signedIn = admin;
  for (const ref of ["ws_1", "ws_2", "ws_3"]) await customers.seePartnerCustomer("bakimx", ref);
  await customers.seePartnerCustomer("other", "ws_1");
  await referencedOrder("ws_1"); await referencedOrder("ws_1", "confirmed"); await referencedOrder("ws_1", "cancelled"); await referencedOrder("ws_2", "cancelled");
  await referencedOrder("ghost"); await referencedOrder("ghost"); await referencedOrder("ghost2");
  const data = await customerList.adminPartnerCustomers({ partner: "bakimx" });
  assert.equal(data.partner, "bakimx");
  assert.deepEqual(data.customers.map(row => row.ref).sort(), ["ws_1", "ws_2", "ws_3"]);
  const byRef = new Map(data.customers.map(row => [row.ref, row]));
  assert.deepEqual([byRef.get("ws_1")?.orders, byRef.get("ws_2")?.orders, byRef.get("ws_3")?.orders], [2, 0, 0]);
  assert.ok(byRef.get("ws_1")?.lastOrderAt);
  assert.equal(byRef.get("ws_2")?.lastOrderAt, null);
  assert.deepEqual([data.summary.registered, data.summary.rated, data.summary.unregisteredRefs, data.summary.unregisteredOrders], [3, 0, 2, 3]);
  // Another partner's customer of the same reference is not listed; an unknown partner falls back to the first one.
  await referencedOrder("ws_1", "pending", "other");
  assert.equal((await customerList.adminPartnerCustomers({ partner: "stranger" })).partner, "bakimx");
  assert.deepEqual((await customerList.adminPartnerCustomers({ partner: "other" })).customers.map(row => row.ref), ["ws_1"]);
});

test("the customer list searches reference and name literally, filters by rate, sorts from a whitelist and pages", async () => {
  signedIn = admin;
  for (const ref of ["ws_a", "wsXb", "ws-c"]) await customers.seePartnerCustomer("bakimx", ref);
  await customers.saveCustomerLabel("bakimx", "ws_a", "Usta 100% Oto", admin);
  await customers.saveCustomerDiscount("bakimx", "wsXb", 1000, admin);
  const refs = async (params: Record<string, string>) => (await customerList.adminPartnerCustomers({ partner: "bakimx", ...params })).customers.map(row => row.ref);
  // "_" and "%" are literal: "ws_" does not match "wsXb", "100%" does not match everything.
  assert.deepEqual(await refs({ q: "ws_" }), ["ws_a"]);
  assert.deepEqual(await refs({ q: "100%" }), ["ws_a"]);
  assert.deepEqual(await refs({ q: "usta" }), ["ws_a"]);
  assert.deepEqual(await refs({ rate: "own" }), ["wsXb"]);
  assert.deepEqual((await refs({ rate: "default" })).sort(), ["ws-c", "ws_a"]);
  const ascending = await refs({ sort: "ref", dir: "asc" });
  assert.deepEqual(await refs({ sort: "ref", dir: "desc" }), [...ascending].reverse());
  // sort=rate orders by the rate shown: customers without their own rate count at the partner's (8%).
  await schema.pool.query("INSERT INTO partner_settings(partner_code,discount_bps) VALUES('bakimx',800)");
  await customers.saveCustomerDiscount("bakimx", "ws-c", 500, admin);
  assert.deepEqual(await refs({ sort: "rate", dir: "asc" }), ["ws-c", "ws_a", "wsXb"]);
  assert.deepEqual(await refs({ sort: "rate", dir: "desc" }), ["wsXb", "ws_a", "ws-c"]);
  await referencedOrder("ws-c"); await referencedOrder("ws-c"); await referencedOrder("wsXb");
  assert.deepEqual(await refs({ sort: "orders", dir: "desc" }), ["ws-c", "wsXb", "ws_a"]);
  // An unknown sort key and rate filter fall back to the default order and no filter.
  assert.equal((await refs({ sort: "id; DROP TABLE partner_customers", rate: "constructor" })).length, 3);
  const paged = await customerList.adminPartnerCustomers({ partner: "bakimx", page: "99" });
  assert.deepEqual([paged.page, paged.pages, paged.total], [1, 1, 3]);
});

test("the customer list shows the rate each customer gets and where it comes from, with the change history", async () => {
  signedIn = admin;
  await customers.seePartnerCustomer("bakimx", "ws_1");
  await customers.seePartnerCustomer("bakimx", "ws_2");
  await customers.saveCustomerDiscount("bakimx", "ws_1", 0, admin);
  const effective = async () => new Map((await customerList.adminPartnerCustomers({ partner: "bakimx" })).customers.map(row => [row.ref, row.effective]));
  delete process.env.PARTNER_B2B_DISCOUNT_BPS;
  const none = await effective();
  assert.deepEqual([none.get("ws_1"), none.get("ws_2")], [{ discountBps: 0, source: "customer" }, { discountBps: 0, source: "none" }]);
  process.env.PARTNER_B2B_DISCOUNT_BPS = "500";
  try {
    assert.deepEqual((await effective()).get("ws_2"), { discountBps: 500, source: "env" });
    await schema.pool.query("INSERT INTO partner_settings(partner_code,discount_bps) VALUES('bakimx',800)");
    const data = await customerList.adminPartnerCustomers({ partner: "bakimx" });
    assert.deepEqual(data.customers.find(row => row.ref === "ws_2")?.effective, { discountBps: 800, source: "panel" });
    assert.deepEqual(data.customers.find(row => row.ref === "ws_1")?.effective, { discountBps: 0, source: "customer" });
    assert.deepEqual(data.changes.map(change => [change.ref, change.oldBps, change.newBps, change.changedBy]), [["ws_1", null, 0, "Admin"]]);
  } finally { delete process.env.PARTNER_B2B_DISCOUNT_BPS; }
});
