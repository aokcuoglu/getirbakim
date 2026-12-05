import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { maskReviewerName, reviewableOrder, reviewInput, reviewNoticeText, reviewStatusLabel } from "../src/modules/store/review-rules";
import { REVIEW_PURGE_BATCH, pruneAllUnpublishedReviews, pruneUnpublishedReviews } from "../src/modules/store/review-retention";
import { isolatedSchema } from "./isolated-schema";

// Verified-purchase reviews (#1716): the pure rules (name masking, input, eligibility) and the database behaviour of
// submission and moderation in an isolated copy of the schema. Nothing is written to the shared database's tables.

describe("maskReviewerName", () => {
  test("masks both names to their first letter by default", () => {
    assert.equal(maskReviewerName("Ahmet Yılmaz", false), "A*** Y***");
  });
  test("shows only the first name when asked; the surname stays masked", () => {
    assert.equal(maskReviewerName("Ahmet Yılmaz", true), "Ahmet Y***");
  });
  test("uses only the first and last word of three or more", () => {
    assert.equal(maskReviewerName("Ahmet Can Yılmaz", false), "A*** Y***");
    assert.equal(maskReviewerName("ahmet can yılmaz", true), "Ahmet Y***");
  });
  test("a single word is a first name", () => {
    assert.equal(maskReviewerName("Ahmet", false), "A***");
    assert.equal(maskReviewerName("Ahmet", true), "Ahmet");
  });
  test("follows Turkish letter case", () => {
    assert.equal(maskReviewerName("ilker şahin", false), "İ*** Ş***");
    assert.equal(maskReviewerName("İLKER ŞAHİN", true), "İlker Ş***");
    assert.equal(maskReviewerName("ışıl ıldır", true), "Işıl I***");
  });
  test("ignores extra whitespace", () => {
    assert.equal(maskReviewerName("  Ahmet \t  Yılmaz \n", false), "A*** Y***");
  });
  test("an empty or blank name reads Müşteri", () => {
    assert.equal(maskReviewerName("", false), "Müşteri");
    assert.equal(maskReviewerName("   ", true), "Müşteri");
  });
  test("a first name joined to other characters is never shown in full", () => {
    assert.equal(maskReviewerName("Ahmet.Yılmaz", true), "A***");
    assert.equal(maskReviewerName("Yılmaz,Ahmet", true), "Y***");
    assert.equal(maskReviewerName("Ahmet/Yılmaz Demir", true), "A*** D***");
    assert.equal(maskReviewerName("Ayşe-Nur Yılmaz", true), "Ayşe-nur Y***");
  });
  test("never shows a full surname, an e-mail or a number", () => {
    for (const name of ["Ahmet Yılmaz", "Ahmet Can Yılmaz", "ahmet@example.com Yılmaz", "5551234567 Yılmaz", "Ahmet.Yılmaz", "Yılmaz,Ahmet"]) {
      for (const first of [false, true]) {
        const masked = maskReviewerName(name, first);
        assert.ok(!masked.includes("Yılmaz") && !masked.includes("ılmaz") && !masked.includes("@") && !/\d/.test(masked), `${name} → ${masked}`);
      }
    }
  });
});

describe("reviewInput", () => {
  const valid = { orderId: randomUUID(), productId: randomUUID(), rating: "5" };
  test("accepts a rating alone and trims text", () => {
    const parsed = reviewInput.parse({ ...valid, title: "  İyi  ", body: " Tam uydu ", showFirstName: "on" });
    assert.deepEqual([parsed.rating, parsed.title, parsed.body, parsed.showFirstName], [5, "İyi", "Tam uydu", true]);
    assert.equal(reviewInput.parse(valid).showFirstName, false);
    assert.equal(reviewInput.parse(valid).title, "");
  });
  test("rejects a bad rating, ids and over-long text", () => {
    for (const rating of ["0", "6", "2.5", "", "abc"]) assert.equal(reviewInput.safeParse({ ...valid, rating }).success, false, rating);
    assert.equal(reviewInput.safeParse({ orderId: valid.orderId, productId: valid.productId }).success, false);
    assert.equal(reviewInput.safeParse({ ...valid, orderId: "1" }).success, false);
    assert.equal(reviewInput.safeParse({ ...valid, productId: "x" }).success, false);
    assert.equal(reviewInput.safeParse({ ...valid, title: "a".repeat(81) }).success, false);
    assert.equal(reviewInput.safeParse({ ...valid, body: "a".repeat(2001) }).success, false);
    assert.equal(reviewInput.safeParse({ ...valid, title: "a".repeat(80), body: "a".repeat(2000) }).success, true);
  });
});

describe("reviewableOrder", () => {
  const order = (status: string, _payment_status: string, owner_kind = "account") => ({ status, owner_kind });
  test("only delivered, non-partner orders qualify; a refund after delivery does not matter (#1719)", () => {
    assert.equal(reviewableOrder(order("delivered", "paid")), true);
    assert.equal(reviewableOrder(order("delivered", "none", "guest")), true);
    assert.equal(reviewableOrder(order("delivered", "on_account", "guest")), true);
    for (const status of ["pending", "confirmed", "shipped", "cancelled", "awaiting_payment"]) assert.equal(reviewableOrder(order(status, "paid")), false, status);
    for (const payment of ["refunded", "refund_required"]) assert.equal(reviewableOrder(order("delivered", payment)), true, payment);
    for (const payment of ["refunded", "refund_required", "cancelled"]) assert.equal(reviewableOrder(order("cancelled", payment)), false, payment);
    assert.equal(reviewableOrder(order("delivered", "on_account", "partner")), false);
  });
  test("labels and notice are Turkish", () => {
    assert.deepEqual(reviewStatusLabel, { pending: "Onay bekliyor", approved: "Yayında", rejected: "Yayınlanmadı" });
    assert.match(reviewNoticeText, /maskelenerek yayınlanır/);
    assert.match(reviewNoticeText, /iletişim kanallarımızdan/);
  });
});

describe("submitReview gate", () => {
  type Access = "owner" | "admin" | "link";
  let submit: typeof import("../src/app/(store)/siparis/[id]/degerlendirme/actions").submitReview;
  let saves: string[];
  const mocks: { restore(): void }[] = [];
  // viewableOrder is mocked per order id: `visible` maps an order to how this visitor reaches it (a link only opens its own order).
  let visible: Record<string, Access>;
  const form = (orderId: string) => { const data = new FormData(); data.set("orderId", orderId); data.set("productId", randomUUID()); data.set("rating", "4"); return data; };
  const idle = { status: "idle" as const, message: "" };

  before(async () => {
    saves = [];
    visible = {};
    mocks.push(mock.module("next/cache", { namedExports: { revalidatePath: () => undefined } }));
    mocks.push(mock.module("../src/modules/store/order-read.ts", { namedExports: {
      viewableOrder: async (id: string) => visible[id] ? { access: visible[id], order: { id } } : null,
    } }));
    mocks.push(mock.module("../src/modules/store/reviews.ts", { namedExports: { saveReview: async (input: { orderId: string }) => { saves.push(input.orderId); return "saved"; } } }));
    submit = (await import("../src/app/(store)/siparis/[id]/degerlendirme/actions")).submitReview;
  });
  // The database suite below needs the real review store.
  after(() => { for (const context of mocks) context.restore(); });

  test("an owner and a signed link may submit; an admin, a stranger and a link for another order may not", async () => {
    const [owned, linked, others, strange, forged] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    visible = { [owned]: "owner", [linked]: "link", [others]: "admin" };
    assert.equal((await submit(idle, form(owned))).status, "success");
    assert.equal((await submit(idle, form(linked))).status, "success");
    for (const id of [others, strange, forged]) {
      const result = await submit(idle, form(id));
      assert.deepEqual([result.status, result.message], ["error", "Bu siparişi değerlendirme yetkin yok."], id);
    }
    assert.deepEqual(saves, [owned, linked]);
  });
  test("invalid input never reaches the order lookup", async () => {
    saves.length = 0;
    const bad = form(randomUUID()); bad.set("rating", "9");
    assert.equal((await submit(idle, bad)).status, "error");
    assert.deepEqual(saves, []);
  });
});

test("only the review action file may use a signed order link under siparis", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const root = "src/app/(store)/siparis";
  const found: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) await walk(path);
      else if (/actions?\.ts$/.test(entry.name) && /viewableOrder|ORDER_LINK_COOKIE|order-link/.test(await readFile(path, "utf8"))) found.push(path);
    }
  };
  await walk(root);
  assert.deepEqual(found, [`${root}/[id]/degerlendirme/actions.ts`]);
});

describe("product reviews in the database", () => {
  let schema: Awaited<ReturnType<typeof isolatedSchema>>;
  let reviews: typeof import("../src/modules/store/reviews");
  let admin: typeof import("../src/modules/admin/reviews");
  let closeDb: () => Promise<void>;
  let adminId = "";
  let denyAdmin = false;
  let removeAction: (form: FormData) => Promise<void>;

  /** A one-line order; returns the order and its line key. */
  async function order(status: string, payment: string, { owner = "account", name = "Ahmet Yılmaz" } = {}) {
    const id = (await schema.pool.query<{ id: string }>(`INSERT INTO commerce_orders(owner_kind,owner_id,request_key,customer_name,email,phone,address,
      total_kurus,subtotal_kurus,discount_percent,status,payment_status)
      VALUES($1,$2,$3,$4,'t@example.invalid','5551234567','Test address',10000,10000,0,$5,$6) RETURNING id::text`,
    [owner, randomUUID(), randomUUID(), name, status, payment])).rows[0].id;
    const productId = randomUUID();
    await schema.pool.query(`INSERT INTO commerce_order_items(order_id,product_id,code,name,supplier,quantity,unit_price_kurus,pricing_snapshot)
      VALUES($1,$2,'REV-1','Review part','demo',1,1000,'{}')`, [id, productId]);
    return { id, productId };
  }
  const input = (o: { id: string; productId: string }, over: Partial<{ rating: number; title: string; body: string; showFirstName: boolean }> = {}) =>
    ({ orderId: o.id, productId: o.productId, rating: 5, title: "Güzel", body: "Tam uydu", showFirstName: false, ...over });
  const row = async (o: { id: string; productId: string }) => (await schema.pool.query(
    "SELECT * FROM product_reviews WHERE order_id=$1 AND product_id=$2", [o.id, o.productId])).rows[0];
  const ver = async (o: { id: string; productId: string }) => (await schema.pool.query<{ v: string }>(
    "SELECT updated_at::text AS v FROM product_reviews WHERE order_id=$1 AND product_id=$2", [o.id, o.productId])).rows[0].v;
  const events = async (o: { id: string; productId: string }) => (await schema.pool.query<{ action: string; actor: string | null; reason: string | null }>(
    `SELECT e.action,e.actor,e.reason FROM product_review_events e JOIN product_reviews r ON r.id=e.review_id
     WHERE r.order_id=$1 AND r.product_id=$2 ORDER BY e.id`, [o.id, o.productId])).rows;

  before(async () => {
    schema = await isolatedSchema("product_reviews_test");
    adminId = (await schema.pool.query<{ id: string }>(`INSERT INTO accounts(name,email,password_hash,role,approved)
      VALUES('A','reviews@example.invalid','x','admin',true) RETURNING id`)).rows[0].id;
    mock.module("../src/modules/auth/session.ts", { namedExports: { requireAdmin: async () => { if (denyAdmin) throw new Error("forbidden"); return { id: adminId }; } } });
    mock.module("next/cache", { namedExports: { revalidatePath: () => undefined } });
    mock.module("next/navigation", { namedExports: { redirect: (url: string) => { throw new Error(`redirect:${url}`); } } });
    const [{ db }, store, adminModule] = await Promise.all([import("../src/lib/db"), import("../src/modules/store/reviews"), import("../src/modules/admin/reviews")]);
    reviews = store; admin = adminModule;
    removeAction = (await import("../src/modules/admin/review-actions")).deleteReviewAction;
    closeDb = () => db.end();
  });
  after(async () => { await closeDb?.(); await schema?.drop(); });

  test("a delivered line gets a pending review with the masked name and a submitted event", async () => {
    const o = await order("delivered", "paid");
    assert.equal(await reviews.saveReview(input(o)), "saved");
    const review = await row(o);
    assert.deepEqual([review.status, review.rating, review.title, review.body, review.display_name, review.show_first_name, review.moderated_at],
      ["pending", 5, "Güzel", "Tam uydu", "A*** Y***", false, null]);
    assert.deepEqual(await events(o), [{ action: "submitted", actor: null, reason: null }]);
  });
  test("the opt-in shows the first name", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o, { showFirstName: true }));
    assert.equal((await row(o)).display_name, "Ahmet Y***");
  });
  test("lines of orders that are not delivered or belong to a partner get no review", async () => {
    const cases = [await order("shipped", "paid"), await order("cancelled", "cancelled"), await order("cancelled", "refunded"),
      await order("cancelled", "refund_required"), await order("delivered", "on_account", { owner: "partner" })];
    for (const o of cases) {
      assert.equal(await reviews.saveReview(input(o)), "ineligible");
      assert.equal(await row(o), undefined);
    }
  });
  test("a delivered order refunded afterwards can still be reviewed (#1719)", async () => {
    for (const payment of ["refunded", "refund_required"]) {
      const o = await order("delivered", payment);
      assert.equal(await reviews.saveReview(input(o)), "saved", payment);
      assert.equal((await row(o)).status, "pending", payment);
    }
  });
  test("a product that is not on the order is refused", async () => {
    const o = await order("delivered", "paid");
    assert.equal(await reviews.saveReview({ ...input(o), productId: randomUUID() }), "ineligible");
    assert.equal(await reviews.saveReview({ ...input(o), orderId: randomUUID() }), "ineligible");
    assert.equal((await schema.pool.query("SELECT 1 FROM product_reviews WHERE order_id=$1", [o.id])).rowCount, 0);
  });
  test("resubmitting while pending edits the same row and records an edited event", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    const before = await row(o);
    assert.equal(await reviews.saveReview(input(o, { rating: 3, body: "Düzeltme" })), "saved");
    const after = await row(o);
    assert.equal(after.id, before.id);
    assert.deepEqual([after.rating, after.body, after.status], [3, "Düzeltme", "pending"]);
    assert.deepEqual((await events(o)).map(event => event.action), ["submitted", "edited"]);
    assert.equal((await schema.pool.query("SELECT 1 FROM product_reviews WHERE order_id=$1", [o.id])).rowCount, 1);
  });
  test("an approved review is frozen", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    assert.equal(await admin.moderateReview((await row(o)).id, "approved", null, adminId, await ver(o)), true);
    assert.equal(await reviews.saveReview(input(o, { rating: 1, body: "Değişti" })), "locked");
    const review = await row(o);
    assert.deepEqual([review.status, review.rating, review.body], ["approved", 5, "Tam uydu"]);
    assert.deepEqual((await events(o)).map(event => event.action), ["submitted", "approved"]);
  });
  test("editing a rejected review sends it back to pending and clears the moderation", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    await admin.moderateReview((await row(o)).id, "rejected", "Reklam içeriyor", adminId, await ver(o));
    const rejected = await row(o);
    assert.deepEqual([rejected.status, rejected.reject_reason, rejected.moderated_by], ["rejected", "Reklam içeriyor", adminId]);
    assert.equal(await reviews.saveReview(input(o, { body: "Temiz metin" })), "saved");
    const review = await row(o);
    assert.deepEqual([review.status, review.reject_reason, review.moderated_by, review.moderated_at, review.body], ["pending", null, null, null, "Temiz metin"]);
    assert.deepEqual((await events(o)).map(event => event.action), ["submitted", "rejected", "edited"]);
  });
  test("a later change of the customer name does not alter the stored name", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    await schema.pool.query("UPDATE commerce_orders SET customer_name='Mehmet Demir' WHERE id=$1", [o.id]);
    assert.equal((await row(o)).display_name, "A*** Y***");
  });
  test("moderation records who and when; repeating the decision changes nothing", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    const id = (await row(o)).id;
    assert.equal(await admin.moderateReview(id, "approved", null, adminId, await ver(o)), true);
    const approved = await row(o);
    assert.deepEqual([approved.status, approved.moderated_by, approved.reject_reason], ["approved", adminId, null]);
    assert.ok(approved.moderated_at instanceof Date);
    assert.equal(await admin.moderateReview(id, "approved", null, adminId, await ver(o)), false);
    // Approved reviews can still be rejected later.
    assert.equal(await admin.moderateReview(id, "rejected", "Sonradan kaldırıldı", adminId, await ver(o)), true);
    assert.deepEqual((await events(o)).map(event => [event.action, event.actor, event.reason]),
      [["submitted", null, null], ["approved", adminId, null], ["rejected", adminId, "Sonradan kaldırıldı"]]);
    assert.equal(await admin.moderateReview(randomUUID(), "approved", null, adminId, "x"), false);
  });
  test("the lines of an order list each review state", async () => {
    const o = await order("delivered", "paid");
    assert.equal((await reviews.orderReviewLines(o.id))[0].review, null);
    await reviews.saveReview(input(o));
    const [line] = await reviews.orderReviewLines(o.id);
    assert.deepEqual([line.product_id, line.review?.status, line.review?.rating], [o.productId, "pending", 5]);
  });
  test("the queue counts and lists reviews by status", async () => {
    const before = await admin.reviewCounts();
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    const counts = await admin.reviewCounts();
    assert.equal(counts.pending, before.pending + 1);
    assert.equal(counts.all, before.all + 1);
    assert.equal(await admin.reviewPendingCount(), counts.pending);
    const listed = await admin.loadReviews({ status: "pending", page: 1 });
    assert.ok(listed.rows.some(r => r.order_id === o.id && r.code === "REV-1" && r.name === "Review part"));
    assert.equal((await admin.loadReviews({ status: "approved", page: 1, sort: "rating", dir: "desc" })).rows.every(r => r.status === "approved"), true);
  });
  test("moderation is bound to the version the admin saw", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    const id = (await row(o)).id;
    const seen = await ver(o);
    // The buyer edits after the admin loaded the list: the old version no longer approves.
    await reviews.saveReview(input(o, { body: "Sonradan değişti" }));
    assert.equal(await admin.moderateReview(id, "approved", null, adminId, seen), false);
    assert.equal((await row(o)).status, "pending");
    assert.equal(await admin.moderateReview(id, "approved", null, adminId, await ver(o)), true);
    assert.deepEqual((await events(o)).map(event => event.action), ["submitted", "edited", "approved"]);
  });
  test("resubmitting identical content changes nothing", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    const first = await ver(o);
    assert.equal(await reviews.saveReview(input(o)), "saved");
    assert.equal(await ver(o), first);
    assert.deepEqual((await events(o)).map(event => event.action), ["submitted"]);
    // A rejected review resubmitted unchanged still goes back to pending.
    await admin.moderateReview((await row(o)).id, "rejected", "Neden", adminId, first);
    assert.equal(await reviews.saveReview(input(o)), "saved");
    assert.equal((await row(o)).status, "pending");
  });
  test("the database refuses a review of a line that is not on the order", async () => {
    const o = await order("delivered", "paid");
    await assert.rejects(schema.pool.query("INSERT INTO product_reviews(order_id,product_id,rating,display_name) VALUES($1,$2,5,'A***')", [o.id, randomUUID()]), /foreign key/);
  });
  test("deleteReview removes the review and its history, reports the order and status, and a second call finds nothing (#1719)", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    const id = (await row(o)).id;
    await admin.moderateReview(id, "rejected", "Neden", adminId, await ver(o));
    assert.deepEqual(await admin.deleteReview(id), { orderId: o.id, status: "rejected" });
    assert.equal(await row(o), undefined);
    assert.equal((await schema.pool.query("SELECT 1 FROM product_review_events WHERE review_id=$1", [id])).rowCount, 0);
    assert.equal(await admin.deleteReview(id), null);
    assert.equal(await reviews.saveReview(input(o)), "saved");
    const fresh = await row(o);
    assert.notEqual(fresh.id, id);
    assert.equal(fresh.status, "pending");
    assert.deepEqual((await events(o)).map(event => event.action), ["submitted"]);
  });
  test("deleteReviewAction checks the admin first and never deletes without one", async () => {
    const o = await order("delivered", "paid");
    await reviews.saveReview(input(o));
    const id = (await row(o)).id;
    const form = new FormData(); form.set("id", id); form.set("status", "pending");
    denyAdmin = true;
    await assert.rejects(removeAction(form), /forbidden/);
    assert.ok(await row(o));
    denyAdmin = false;
    await assert.rejects(removeAction(form), /redirect:\/yonetim\/degerlendirmeler\?status=pending&saved=deleted/);
    assert.equal(await row(o), undefined);
    await assert.rejects(removeAction(form), /redirect:.*error=delete/);
  });
  test("pruneUnpublishedReviews deletes old pending and rejected reviews with their events and nothing else (#1719)", async () => {
    const make = async (state: "pending" | "approved" | "rejected", age: string) => {
      const o = await order("delivered", "paid");
      await reviews.saveReview(input(o));
      const id = (await row(o)).id;
      if (state !== "pending") await admin.moderateReview(id, state, state === "rejected" ? "Neden" : null, adminId, await ver(o));
      await schema.pool.query(`UPDATE product_reviews SET updated_at=now() - interval '${age}' WHERE id=$1`, [id]);
      return { o, id };
    };
    const oldPending = await make("pending", "7 months"), oldRejected = await make("rejected", "7 months");
    const oldApproved = await make("approved", "7 months"), youngRejected = await make("rejected", "5 months"), freshPending = await make("pending", "1 minute");
    assert.equal(REVIEW_PURGE_BATCH, 500);
    assert.equal(await pruneUnpublishedReviews(schema.pool), 2);
    for (const gone of [oldPending, oldRejected]) {
      assert.equal(await row(gone.o), undefined);
      assert.equal((await schema.pool.query("SELECT 1 FROM product_review_events WHERE review_id=$1", [gone.id])).rowCount, 0);
    }
    for (const kept of [oldApproved, youngRejected, freshPending]) assert.ok(await row(kept.o));
    assert.equal(await pruneUnpublishedReviews(schema.pool), 0);
    const a = await make("pending", "9 months"), b = await make("pending", "8 months");
    assert.equal(await pruneUnpublishedReviews(schema.pool, 1), 1);
    assert.equal(await row(a.o), undefined);
    assert.ok(await row(b.o));
    assert.equal(await pruneUnpublishedReviews(schema.pool), 1);
    assert.equal(await pruneUnpublishedReviews(schema.pool), 0);
  });
  test("pruneAllUnpublishedReviews drains every batch (#1719)", async () => {
    const olds = [];
    for (let n = 0; n < 5; n++) {
      const o = await order("delivered", "paid");
      await reviews.saveReview(input(o));
      await schema.pool.query("UPDATE product_reviews SET updated_at=now() - interval '8 months' WHERE order_id=$1", [o.id]);
      olds.push(o);
    }
    assert.equal(await pruneAllUnpublishedReviews(schema.pool, 2), 5);
    for (const o of olds) assert.equal(await row(o), undefined);
    assert.equal(await pruneAllUnpublishedReviews(schema.pool, 2), 0);
  });
});
