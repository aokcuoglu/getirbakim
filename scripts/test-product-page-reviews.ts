import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import { productReviewPageSize, ratingText, reviewPageFrom, reviewsHref } from "../src/modules/store/review-display";
import { isolatedSchema } from "./isolated-schema";

// Approved reviews on the product page (#1717): the pure helpers, the read in an isolated copy of the schema, and the
// source rules the page and the admin actions must keep.

describe("review display helpers", () => {
  test("reviewPageFrom is an integer from 1 to 10000, otherwise 1", () => {
    assert.equal(reviewPageFrom("3"), 3);
    assert.equal(reviewPageFrom(["4", "9"]), 4);
    for (const bad of [undefined, "", "0", "-2", "1.5", "abc", "2x", " 2", "1e3", "NaN"]) assert.equal(reviewPageFrom(bad), 1, String(bad));
    assert.equal(reviewPageFrom("99999999"), 10000);
    assert.equal(reviewPageFrom("12345678901234567890"), 1);
  });
  test("ratingText has one decimal and a Turkish comma", () => {
    assert.equal(ratingText(4.64), "4,6");
    assert.equal(ratingText(5), "5,0");
    assert.equal(ratingText(1), "1,0");
  });
  test("reviewsHref keeps page 1 on the bare path", () => {
    assert.equal(reviewsHref("/urun/x-p1", 1), "/urun/x-p1#degerlendirmeler");
    assert.equal(reviewsHref("/urun/x-p1", 3), "/urun/x-p1?yorumlar=3#degerlendirmeler");
  });
});

describe("approved reviews of a product", () => {
  let schema: Awaited<ReturnType<typeof isolatedSchema>>;
  let read: typeof import("../src/modules/store/product-reviews.server").getProductReviews;
  let closeDb: () => Promise<void>;
  let seq = 0;

  async function item() {
    return (await schema.pool.query<{ id: string }>(
      `INSERT INTO supplier_items (supplier,company,list_group,warehouse,code,product_data,price_data,product_count,price_count,stock_count,first_seen_at,last_seen_at,changed_at)
       VALUES ('basbug','c','g','w',$1,'{}'::jsonb,'{}'::jsonb,1,1,0,now(),now(),now()) RETURNING id`, [`R${++seq}`])).rows[0].id;
  }
  /** One master product with `count` sibling source items. */
  async function master(count: number) {
    const id = (await schema.pool.query<{ id: string }>(
      `INSERT INTO products (brand,part_number,brand_label,code) VALUES ('B',$1,'B',$1) RETURNING id`, [`P${++seq}`])).rows[0].id;
    const items: string[] = [];
    for (let index = 0; index < count; index++) {
      const itemId = await item();
      await schema.pool.query("INSERT INTO product_sources (supplier_item_id,product_id) VALUES ($1,$2)", [itemId, id]);
      items.push(itemId);
    }
    return items;
  }
  /** A review of the order line keyed by `itemId` (the line key is a supplier item id). */
  async function review(itemId: string, rating: number, createdAt: string, status = "approved", over: { title?: string; body?: string; name?: string } = {}) {
    const orderId = (await schema.pool.query<{ id: string }>(`INSERT INTO commerce_orders(owner_kind,owner_id,request_key,customer_name,email,phone,address,
      total_kurus,subtotal_kurus,discount_percent,status,payment_status)
      VALUES('account',$1,$2,'Ahmet Yılmaz','t@example.invalid','5551234567','Test address',10000,10000,0,'delivered','paid') RETURNING id`, [randomUUID(), randomUUID()])).rows[0].id;
    await schema.pool.query(`INSERT INTO commerce_order_items(order_id,product_id,code,name,supplier,quantity,unit_price_kurus,pricing_snapshot)
      VALUES($1,$2,'REV-1','Review part','basbug',1,1000,'{}')`, [orderId, itemId]);
    return (await schema.pool.query<{ id: string }>(`INSERT INTO product_reviews(order_id,product_id,rating,title,body,display_name,status,moderated_at,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $7='pending' THEN NULL ELSE now() END,$8) RETURNING id`,
    [orderId, itemId, rating, over.title ?? "", over.body ?? "", over.name ?? "A*** Y***", status, createdAt])).rows[0].id;
  }

  before(async () => {
    schema = await isolatedSchema("product_page_reviews_test");
    const { db } = await import("../src/lib/db");
    ({ getProductReviews: read } = await import("../src/modules/store/product-reviews.server"));
    closeDb = () => db.end();
  });
  after(async () => { await closeDb?.(); await schema?.drop(); });

  test("pending and rejected reviews are never returned", async () => {
    const [a] = await master(1);
    await review(a, 5, "2026-01-01T10:00:00Z", "pending");
    await review(a, 1, "2026-01-02T10:00:00Z", "rejected");
    assert.equal(await read(a, 1), null);
    await review(a, 4, "2026-01-03T10:00:00Z");
    const result = await read(a, 1);
    assert.equal(result?.total, 1);
    assert.equal(result?.rows[0].rating, 4);
  });

  test("a sibling's review shows on the other sibling; an unrelated product gets none", async () => {
    const [a, b] = await master(2);
    const [other] = await master(1);
    await review(a, 5, "2026-02-01T10:00:00Z");
    assert.equal((await read(b, 1))?.total, 1);
    assert.equal((await read(a, 1))?.total, 1);
    assert.equal(await read(other, 1), null);
  });

  test("an item without product_sources gets its own reviews", async () => {
    const lone = await item();
    assert.equal(await read(lone, 1), null);
    await review(lone, 3, "2026-02-02T10:00:00Z");
    const result = await read(lone, 1);
    assert.equal(result?.total, 1);
    assert.equal(result?.average, 3);
  });

  test("newest first whatever the rating; total and average cover every page", async () => {
    const [a, b] = await master(2);
    const ratings = [1, 5, 2, 4, 3, 5, 1];
    for (const [index, rating] of ratings.entries()) await review(index % 2 ? b : a, rating, `2026-03-0${index + 1}T10:00:00Z`);
    const first = await read(a, 1);
    assert.equal(first?.total, 7);
    assert.equal(first?.pages, 2);
    assert.equal(first?.rows.length, productReviewPageSize);
    assert.ok(Math.abs(first!.average - 21 / 7) < 1e-9);
    assert.deepEqual(first?.rows.map(row => row.rating), [1, 5, 3, 4, 2]);
    const second = await read(b, 2);
    assert.equal(second?.page, 2);
    assert.equal(second?.total, 7);
    assert.deepEqual(second?.rows.map(row => row.rating), [5, 1]);
  });

  test("a page past the end returns the last page", async () => {
    const [a] = await master(1);
    for (let index = 1; index <= 6; index++) await review(a, 5, `2026-04-0${index}T10:00:00Z`);
    const result = await read(a, 99);
    assert.equal(result?.page, 2);
    assert.equal(result?.rows.length, 1);
  });

  test("only the public keys are returned", async () => {
    const [a] = await master(1);
    await review(a, 5, "2026-05-01T10:00:00Z", "approved", { title: "T", body: "B", name: "Ahmet Y***" });
    const result = await read(a, 1);
    assert.deepEqual(Object.keys(result!).sort(), ["average", "page", "pages", "rows", "total"]);
    assert.deepEqual(Object.keys(result!.rows[0]).sort(), ["body", "created_at", "display_name", "id", "rating", "title"]);
    assert.equal(result!.rows[0].display_name, "Ahmet Y***");
    const source = await readFile("src/modules/store/product-reviews.server.ts", "utf8");
    assert.doesNotMatch(source, /order_id|show_first_name|reject_reason|commerce_orders/);
  });

  test("the read uses the indexes: no sequential scan of product_reviews or product_sources", async () => {
    const [a] = await master(2);
    await review(a, 5, "2026-06-01T10:00:00Z");
    const client = await schema.pool.connect();
    try {
      await client.query("SET enable_seqscan=off");
      const plan = (await client.query<{ "QUERY PLAN": string }>(
        `EXPLAIN WITH items AS (SELECT $1::uuid AS id UNION SELECT m.supplier_item_id FROM product_sources s JOIN product_sources m ON m.product_id=s.product_id WHERE s.supplier_item_id=$1::uuid),
         approved AS MATERIALIZED (SELECT r.id,r.created_at FROM product_reviews r WHERE r.status='approved' AND r.product_id IN (SELECT id FROM items))
         SELECT count(*) FROM approved`, [a])).rows.map(row => row["QUERY PLAN"]).join("\n");
      assert.doesNotMatch(plan, /Seq Scan on (product_reviews|product_sources)/);
    } finally { client.release(); }
  });
});

describe("source rules", () => {
  test("approval, rejection and deletion refresh the product pages after requireAdmin", async () => {
    const source = await readFile("src/modules/admin/review-actions.ts", "utf8");
    assert.equal(source.match(/revalidatePath\('\/\(store\)\/urun\/\[id\]', 'page'\)/g)?.length, 2);
    assert.match(source, /if \(changed\) revalidatePath\('\/\(store\)\/urun\/\[id\]', 'page'\)/);
    assert.match(source, /if \(deleted\) \{[\s\S]*revalidatePath\('\/\(store\)\/urun\/\[id\]', 'page'\)/);
    for (const name of ["decide", "deleteReviewAction"]) {
      const body = source.slice(source.indexOf(`function ${name}`));
      assert.ok(body.indexOf("requireAdmin()") < body.indexOf("revalidatePath"), name);
    }
  });
  test("the reviews section is a server component without the write-side rules", async () => {
    const source = await readFile("src/components/product-reviews.tsx", "utf8");
    assert.doesNotMatch(source, /["']use client["']/);
    assert.doesNotMatch(source, /review-rules/);
  });
  test("the product page reads one page of reviews and links the rules section", async () => {
    const page = await readFile("src/app/(store)/urun/[id]/page.tsx", "utf8");
    assert.match(page, /getProductReviews\(product\.id, reviewPageFrom\(query\.yorumlar\)\)/);
    assert.match(page, /rulesHref=\{legalSectionHref\("uyelik-ve-kullanim-kosullari", "Ürün Değerlendirmeleri"\)\}/);
    assert.match(page, /\["#degerlendirmeler", "Değerlendirmeler", Boolean\(reviews\)\]/);
    assert.match(page, /reviews: reviews && /);
  });
});
