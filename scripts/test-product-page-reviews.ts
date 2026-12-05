import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, describe, mock, test } from "node:test";
import { storefrontCompanies } from "../src/modules/suppliers/storefront-sources";
import { productReviewPageSize, ratingText, reviewPageFrom, reviewsHref } from "../src/modules/store/review-display";
import { isolatedSchema } from "./isolated-schema";

// Approved reviews on the product page (#1717): the pure helpers, the read in an isolated copy of the schema, and the
// source rules the page and the admin actions must keep. Reviews of a deleted supplier row resolve through the master
// stored at approval, and a product no longer sold keeps a "no longer sold" page while a review is recent (#1728).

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
  let reviewsSql = "";
  let admin: typeof import("../src/modules/admin/reviews");
  let discontinued: typeof import("../src/modules/store/discontinued-product.server").getDiscontinuedProduct;
  let catalog: typeof import("../src/modules/store/catalog");
  let adminId = "";
  let closeDb: () => Promise<void>;
  let seq = 0;

  async function item(data: Record<string, string> = {}) {
    return (await schema.pool.query<{ id: string }>(
      `INSERT INTO supplier_items (supplier,company,list_group,warehouse,code,product_data,price_data,product_count,price_count,stock_count,first_seen_at,last_seen_at,changed_at)
       VALUES ('basbug','c','g','w',$1,$2,'{}'::jsonb,1,1,0,now(),now(),now()) RETURNING id`, [`R${++seq}`, data])).rows[0].id;
  }
  /** A Başbuğ row the store sells (its company, the MRK warehouse, stock and a TL cost). */
  async function soldItem() {
    return (await schema.pool.query<{ id: string }>(
      `INSERT INTO supplier_items (supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,product_count,price_count,stock_count,first_seen_at,last_seen_at,changed_at)
       VALUES ('basbug',$2,'G','MRK',$1,'{"uk":"BOSCH","ac":"FREN DISKI","dc":"TL"}','{"nf":100}','{"stok":3}',1,1,1,now(),now(),now()) RETURNING id`,
    [`S${++seq}`, storefrontCompanies()[0]])).rows[0].id;
  }
  async function product(name: string | null = null) {
    return (await schema.pool.query<{ id: string }>(
      `INSERT INTO products (brand,part_number,brand_label,code,name) VALUES ('B',$1,'B',$1,$2) RETURNING id`, [`P${++seq}`, name])).rows[0].id;
  }
  const link = (itemId: string, productId: string) => schema.pool.query(
    `INSERT INTO product_sources (supplier_item_id,product_id) VALUES ($1,$2)
     ON CONFLICT (supplier_item_id) DO UPDATE SET product_id=EXCLUDED.product_id`, [itemId, productId]);
  /** One master product with `count` sibling source items. */
  async function master(count: number) {
    const id = await product();
    const items: string[] = [];
    for (let index = 0; index < count; index++) {
      const itemId = await item();
      await link(itemId, id);
      items.push(itemId);
    }
    return items;
  }
  const productOf = async (itemId: string) => (await schema.pool.query<{ id: string }>(
    "SELECT product_id::text AS id FROM product_sources WHERE supplier_item_id=$1", [itemId])).rows[0].id;
  /** Deletes a supplier row (its product_sources link cascades), as a rebuild of the supplier data does. */
  const remove = (itemId: string) => schema.pool.query("DELETE FROM supplier_items WHERE id=$1", [itemId]);
  /**
   * A review of the order line keyed by `itemId` (the line key is a supplier item id). An approved one stores the item's
   * master as moderateReview does; `moderatedAt` is an SQL interval before now.
   */
  async function review(itemId: string, rating: number, createdAt: string, status = "approved",
    over: { title?: string; body?: string; name?: string; moderatedAgo?: string; code?: string; lineName?: string } = {}) {
    const orderId = (await schema.pool.query<{ id: string }>(`INSERT INTO commerce_orders(owner_kind,owner_id,request_key,customer_name,email,phone,address,
      total_kurus,subtotal_kurus,discount_percent,status,payment_status)
      VALUES('account',$1,$2,'Ahmet Yılmaz','t@example.invalid','5551234567','Test address',10000,10000,0,'delivered','paid') RETURNING id`, [randomUUID(), randomUUID()])).rows[0].id;
    await schema.pool.query(`INSERT INTO commerce_order_items(order_id,product_id,code,name,supplier,quantity,unit_price_kurus,pricing_snapshot)
      VALUES($1,$2,$3,$4,'basbug',1,1000,'{}')`, [orderId, itemId, over.code ?? "REV-1", over.lineName ?? "Review part"]);
    return (await schema.pool.query<{ id: string }>(`INSERT INTO product_reviews(order_id,product_id,rating,title,body,display_name,status,moderated_at,created_at,master_product_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $7='pending' THEN NULL ELSE now()-$9::interval END,$8,
       CASE WHEN $7='approved' THEN (SELECT product_id FROM product_sources WHERE supplier_item_id=$2) END) RETURNING id`,
    [orderId, itemId, rating, over.title ?? "", over.body ?? "", over.name ?? "A*** Y***", status, createdAt, over.moderatedAgo ?? "0"])).rows[0].id;
  }

  before(async () => {
    schema = await isolatedSchema("product_page_reviews_test");
    adminId = (await schema.pool.query<{ id: string }>(`INSERT INTO accounts(name,email,password_hash,role,approved)
      VALUES('A','page-reviews@example.invalid','x','admin',true) RETURNING id`)).rows[0].id;
    mock.module("../src/modules/auth/session.ts", { namedExports: { requireAdmin: async () => ({ id: adminId }) } });
    const { db } = await import("../src/lib/db");
    ({ getProductReviews: read, reviewsSql } = await import("../src/modules/store/product-reviews.server"));
    admin = await import("../src/modules/admin/reviews");
    ({ getDiscontinuedProduct: discontinued } = await import("../src/modules/store/discontinued-product.server"));
    catalog = await import("../src/modules/store/catalog");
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

  test("the read uses the indexes: no sequential scan of product_reviews, product_sources or products", async () => {
    const [a] = await master(2);
    await review(a, 5, "2026-06-01T10:00:00Z");
    const lone = await item();
    await review(lone, 4, "2026-06-01T10:00:00Z");
    await remove(lone);
    const client = await schema.pool.connect();
    try {
      await client.query("SET enable_seqscan=off");
      // A linked item, and a deleted one (no link, no product of its id: the stored masters' arm).
      for (const id of [a, lone]) {
        const plan = (await client.query<{ "QUERY PLAN": string }>(
          `EXPLAIN ${reviewsSql}`, [id, productReviewPageSize, 0])).rows.map(row => row["QUERY PLAN"]).join("\n");
        assert.doesNotMatch(plan, /Seq Scan on (product_reviews|product_sources|products)\b/);
        // The merged products are probed by the master's ids, never read as a whole index (a merge join scanned it).
        assert.match(plan, /products_merged_into_idx[^\n]*\n\s+Index Cond: \(merged_into = ANY/);
        assert.doesNotMatch(plan, /Merge (Semi )?Join/);
      }
    } finally { client.release(); }
  });

  test("the backfill stores the master of approved reviews only, once (#1728)", async () => {
    const [a] = await master(1);
    const approved = await review(a, 5, "2026-06-02T10:00:00Z");
    const pending = await review(a, 4, "2026-06-02T11:00:00Z", "pending");
    const masterOf = async (id: string) => (await schema.pool.query<{ m: string | null }>(
      "SELECT master_product_id::text AS m FROM product_reviews WHERE id=$1", [id])).rows[0].m;
    const versions = async () => (await schema.pool.query<{ v: string }>("SELECT string_agg(updated_at::text,',' ORDER BY id) AS v FROM product_reviews")).rows[0].v;
    const file = await readFile("db/product-reviews.sql", "utf8");
    // A table from before #1728: the column is missing, so the guarded block adds and fills it.
    await schema.pool.query("ALTER TABLE product_reviews DROP COLUMN master_product_id");
    const before = await versions();
    await schema.pool.query(file);
    assert.equal(await masterOf(approved), await productOf(a));
    assert.equal(await masterOf(pending), null);
    assert.equal(await versions(), before, "updated_at is the moderation version check");
    // A second run neither refills nor moves a stored master.
    await link(a, await product());
    await schema.pool.query(file);
    assert.notEqual(await masterOf(approved), await productOf(a));
  });

  test("moderateReview stores the live master on approval; a rejection or an unlinked item keeps it", async () => {
    const [a] = await master(1);
    const first = await productOf(a);
    const id = await review(a, 5, "2026-06-03T10:00:00Z", "pending");
    const state = async () => (await schema.pool.query<{ m: string | null; v: string }>(
      "SELECT master_product_id::text AS m,updated_at::text AS v FROM product_reviews WHERE id=$1", [id])).rows[0];
    assert.ok(await admin.moderateReview(id, "approved", null, adminId, (await state()).v));
    assert.equal((await state()).m, first);
    const second = await product();
    await link(a, second);
    assert.ok(await admin.moderateReview(id, "rejected", "Neden", adminId, (await state()).v));
    assert.equal((await state()).m, first);
    assert.ok(await admin.moderateReview(id, "approved", null, adminId, (await state()).v));
    assert.equal((await state()).m, second);
    await schema.pool.query("DELETE FROM product_sources WHERE supplier_item_id=$1", [a]);
    assert.ok(await admin.moderateReview(id, "rejected", "Neden", adminId, (await state()).v));
    assert.ok(await admin.moderateReview(id, "approved", null, adminId, (await state()).v));
    assert.equal((await state()).m, second);
  });

  test("a deleted supplier row keeps its reviews on its product, and on its own address", async () => {
    const [a, b] = await master(2);
    await review(a, 2, "2026-06-04T10:00:00Z");
    await review(b, 4, "2026-06-04T11:00:00Z");
    await remove(a);
    const sibling = await read(b, 1);
    assert.equal(sibling?.total, 2);
    assert.equal(sibling?.average, 3);
    assert.equal((await read(a, 1))?.total, 2);
  });

  test("a master merged after the deletion resolves on its target", async () => {
    const [a, b] = await master(2);
    const old = await productOf(a);
    await review(a, 5, "2026-06-05T10:00:00Z");
    await remove(a);
    const target = await product();
    await link(b, target);
    await schema.pool.query("UPDATE products SET merged_into=$2 WHERE id=$1", [old, target]);
    assert.equal((await read(b, 1))?.total, 1);
    assert.equal((await read(a, 1))?.total, 1);
  });

  test("a deleted item without sources keeps its own reviews", async () => {
    const lone = await item();
    await review(lone, 3, "2026-06-06T10:00:00Z");
    await remove(lone);
    assert.equal((await read(lone, 1))?.total, 1);
  });

  test("a live link wins over a stale stored master: no review counts twice", async () => {
    const [a, b] = await master(2);
    const [c] = await master(1);
    await review(a, 5, "2026-06-07T10:00:00Z");
    // The item moved to another product after the approval; its stored master still names the first one.
    await link(a, await productOf(c));
    assert.equal(await read(b, 1), null);
    assert.equal((await read(c, 1))?.total, 1);
    assert.equal((await read(a, 1))?.total, 1);
  });

  test("the admin's count covers a master's recent approved reviews, deleted rows included", async () => {
    const [a, b] = await master(2);
    const id = await productOf(a);
    await review(a, 5, "2026-06-08T10:00:00Z", "approved", { moderatedAgo: "11 months" });
    await review(b, 5, "2026-06-08T10:00:00Z", "approved", { moderatedAgo: "13 months" });
    await review(b, 5, "2026-06-08T11:00:00Z", "pending");
    await remove(a);
    assert.equal(await admin.recentApprovedReviewCount(id), 1);
    assert.equal(await admin.recentApprovedReviewCount(await product()), 0);
  });

  describe("discontinued product (#1728)", () => {
    const hide = (itemId: string, productId: string) => schema.pool.query(
      "INSERT INTO commerce_item_overrides(supplier_item_id,product_id,hidden) VALUES($1,$2,true)", [itemId, productId]);

    test("a hidden product with an approved review of 11 months keeps its page", async () => {
      const id = await product();
      const a = await item({ uk: "MANN", ac: "YAG FILTRESI" });
      await link(a, id);
      await hide(a, id);
      await review(a, 4, "2026-07-01T10:00:00Z", "approved", { moderatedAgo: "11 months" });
      const gone = await discontinued(a);
      assert.ok(gone && "page" in gone);
      assert.deepEqual([gone.page.name, gone.page.brand, gone.page.display_brand, gone.page.itemExists], ["YAG FILTRESI", "MANN", "MANN", true]);
      assert.equal(gone.page.code, gone.page.display_code);
    });

    test("13 months, or only pending and rejected reviews, give a 404", async () => {
      const id = await product();
      const [old, unpublished] = [await item(), await item()];
      for (const row of [old, unpublished]) { await link(row, id); await hide(row, id); }
      await review(old, 4, "2026-07-02T10:00:00Z", "approved", { moderatedAgo: "13 months" });
      await review(unpublished, 4, "2026-07-02T10:00:00Z", "pending");
      await review(unpublished, 1, "2026-07-02T11:00:00Z", "rejected");
      assert.equal(await discontinued(old), null);
      assert.equal(await discontinued(unpublished), null);
    });

    test("a deleted row whose sibling the store shows redirects there", async () => {
      const id = await product();
      const [a, shown] = [await item(), await soldItem()];
      await link(a, id);
      await link(shown, id);
      assert.equal((await catalog.storefrontRowsByIds([shown])).length, 1, "the sibling is on sale");
      await review(a, 5, "2026-07-03T10:00:00Z");
      await remove(a);
      assert.deepEqual(await discontinued(a), { redirectId: shown });
    });

    test("a hidden product never redirects to its hidden sibling", async () => {
      const id = await product();
      const [a, shown] = [await item(), await soldItem()];
      for (const row of [a, shown]) { await link(row, id); await hide(row, id); }
      await review(a, 5, "2026-07-04T10:00:00Z");
      const gone = await discontinued(a);
      assert.ok(gone && "page" in gone);
    });

    test("a deleted row prints its master's name, else its order line's", async () => {
      const id = await product("FREN BALATASI");
      const a = await item();
      await link(a, id);
      await review(a, 5, "2026-07-05T10:00:00Z");
      await remove(a);
      const named = await discontinued(a);
      assert.ok(named && "page" in named);
      assert.deepEqual([named.page.name, named.page.itemExists], ["FREN BALATASI", false]);
      const lone = await item();
      await review(lone, 5, "2026-07-05T11:00:00Z", "approved", { code: "OLD-9", lineName: "Eski Parça" });
      await remove(lone);
      const line = await discontinued(lone);
      assert.ok(line && "page" in line);
      assert.deepEqual([line.page.name, line.page.name_overridden, line.page.code, line.page.display_code, line.page.brand, line.page.itemExists],
        ["Eski Parça", true, "OLD-9", "OLD-9", "", false]);
    });

    test("an address without any product or review stays a 404", async () => {
      assert.equal(await discontinued(randomUUID()), null);
      assert.equal(await discontinued("not-a-uuid"), null);
    });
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
  test("the discontinued page sells nothing and emits no structured data (#1728)", async () => {
    const source = await readFile("src/components/discontinued-product.tsx", "utf8");
    assert.doesNotMatch(source, /PurchaseForm|RestockRequestForm|JsonLd|TrackViewItem|GarageButton|PaymentOptions/);
    assert.doesNotMatch(source, /["']use client["']/);
  });
  test("the discontinued branch is noindex without a canonical and runs before the page streams (#1728)", async () => {
    const page = await readFile("src/app/(store)/urun/[id]/page.tsx", "utf8");
    const metadata = page.slice(page.indexOf("export async function generateMetadata"), page.indexOf("export default async function Detail"));
    const branch = metadata.slice(metadata.indexOf("if (!product) {"), metadata.indexOf("const path = productPath(product)"));
    assert.match(branch, /robots: \{ index: false, follow: true \}/);
    assert.doesNotMatch(branch, /alternates:|canonical:|openGraph:/);
    const detail = page.slice(page.indexOf("export default async function Detail"));
    const gone = detail.indexOf("const gone = await discontinuedView(id);");
    assert.ok(gone > 0 && gone < detail.indexOf("permanentRedirect("));
    assert.match(detail, /if \(!gone\) notFound\(\);\s*if \("redirectId" in gone\) \{[^}]*redirect\(withQuery\(/);
    assert.match(detail, /getProductReviews\(id, reviewPageFrom\(query\.yorumlar\)\)/);
  });
  test("the discontinued note promises reviews below only when there are some (#1728)", async () => {
    const source = await readFile("src/components/discontinued-product.tsx", "utf8");
    assert.match(source, /\{reviews\?\.total \? " Daha önce satın alan müşterilerimizin değerlendirmelerini aşağıda okuyabilirsin\." : ""\}/);
  });
  test("a hidden product with recent reviews gets one warning, not a contradicting info alert (#1728)", async () => {
    const page = await readFile("src/app/yonetim/urunler/[id]/page.tsx", "utf8");
    assert.match(page, /\{!edit\?\.hidden && recentReviews > 0 && <Alert variant="info"/);
    const hidden = page.slice(page.indexOf("{edit?.hidden && <Alert variant=\"warning\">"));
    assert.match(hidden.slice(0, hidden.indexOf("</Alert>")), /recentReviews > 0[\s\S]*açık kalır; satın alınamaz ve arama motorlarında görünmez\./);
  });
  test("the admin's recent review count checks the session first (#1728)", async () => {
    const source = await readFile("src/modules/admin/reviews.ts", "utf8");
    const body = source.slice(source.indexOf("export async function recentApprovedReviewCount"));
    assert.ok(body.indexOf("await requireAdmin()") > 0 && body.indexOf("await requireAdmin()") < body.indexOf("db.query"));
  });
  test("the product page reads one page of reviews and links the rules section", async () => {
    const page = await readFile("src/app/(store)/urun/[id]/page.tsx", "utf8");
    assert.match(page, /getProductReviews\(product\.id, reviewPageFrom\(query\.yorumlar\)\)/);
    assert.match(page, /rulesHref=\{legalSectionHref\("uyelik-ve-kullanim-kosullari", "Ürün Değerlendirmeleri"\)\}/);
    assert.match(page, /\["#degerlendirmeler", "Değerlendirmeler", Boolean\(reviews\)\]/);
    assert.match(page, /reviews: reviews && /);
  });
});
