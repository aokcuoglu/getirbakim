import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { importSeta, prepareSetaImport, setaProductData, SetaImportError } from "../src/modules/suppliers/seta-import";
import { applyRejectedImport } from "../src/modules/suppliers/rejected-import";

// Shapes copied from the live response (2026-10-11).
const filter = {
  product_no: "STO-026", product_name: "GOLF VII 1.2TSI 1.4 TSI (12>), JETTA IV 1.4 TSI (11>)  ", price: "105.00", currency: "TRY" as const, stock: true,
  image: "https://b2b-admin.setafilter.com.tr/uploads/stock/STO-026/a.jpeg", oems: ["04E 115 561 D", "04E 115 561 T"],
  category: "Yağ Filtreleri", brand: "Volkswagen", cross: { Mahle: "OC977/1", Mann: "W 712/95" },
};
const part = {
  product_no: "SMT-HYN-00058", product_name: "TERMOSTAT HYUNDAİ H100 KMY KİA BONGO 15 88°", price: "150.00", currency: "TRY" as const, stock: true,
  image: "https://b2b-admin.setafilter.com.tr/uploads/stock/x.png", oems: ["25510-4A750"], category: "Yedek Parça ", brand: null, cross: [] as [],
};

test("rows map onto the storefront's shared field names", () => {
  const data = setaProductData(filter);
  assert.equal(data.ac, "Yağ Filtresi");
  assert.equal(data.ac2, "GOLF VII 1.2TSI 1.4 TSI (12>), JETTA IV 1.4 TSI (11>)");
  assert.equal(data.uk, "SETA");
  assert.equal(data.oe, "04E 115 561 D / 04E 115 561 T");
  assert.equal(data.dc, "TRY");
  assert.equal(data.category, "filtre");
  assert.equal(data.vehicle_brand, "Volkswagen");
});

test("spare parts are named by their description; an empty cross array becomes an object", () => {
  const data = setaProductData(part);
  assert.equal(data.ac, "TERMOSTAT HYUNDAİ H100 KMY KİA BONGO 15 88°");
  assert.equal(data.ac2, "");
  assert.equal(data.category, "yedek-parca");
  assert.deepEqual(data.cross, {});
});

test("a missing category is taken from the code prefix", () => {
  const data = setaProductData({ ...filter, product_no: "STA-700", category: null });
  assert.equal(data.ac, "Hava Filtresi");
  assert.equal(data.category, "filtre");
  assert.equal(data.source_category, null);
});

test("price is TRY cost, stock is an availability flag, zero price stays unpriced", () => {
  const result = prepareSetaImport([filter, { ...part, price: "0.00", stock: false }]);
  const [a, b] = result.items;
  assert.deepEqual(a.price_data, { nf: 105, price: "105.00" });
  assert.deepEqual(a.stock_data, { stok: 1 });
  assert.equal(b.price_data, null);
  assert.deepEqual(b.stock_data, { stok: 0 });
  assert.equal(result.quality.missingPrices, 1);
  assert.equal(result.quality.outOfStock, 1);
});

test("codes are trimmed; identical duplicates merge, differing ones are flagged", () => {
  const same = prepareSetaImport([filter, { ...filter, product_no: " STO-026 " }]);
  assert.equal(same.items.length, 1);
  assert.equal(same.items[0].product_count, 2);
  assert.equal(same.items[0].conflicting, false);
  const differing = prepareSetaImport([filter, { ...filter, price: "110.00" }]);
  assert.equal(differing.items[0].conflicting, true);
  assert.equal(differing.quality.conflictingCodes, 1);
});

test("empty lists, other currencies and malformed prices are contract errors", () => {
  assert.throws(() => prepareSetaImport([]));
  assert.throws(() => prepareSetaImport([{ ...filter, currency: "EUR" }]));
  assert.throws(() => prepareSetaImport([{ ...filter, price: "1,05" }]));
  assert.throws(() => prepareSetaImport({ data: [filter] }));
});

test("PostgreSQL: a SETA import succeeds and a rejected run is applied by an approved fresh fetch (#1766)", { skip: !process.env.DATABASE_URL && "DATABASE_URL not set" }, async () => {
  const root = new Pool({ connectionString: process.env.DATABASE_URL });
  const namespace = `seta_test_${randomBytes(8).toString("hex")}`;
  await root.query(`CREATE SCHEMA ${namespace}`);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${namespace}` });
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.SETA_API_KEY;
  const list = (count: number) => Array.from({ length: count }, (_, i) => ({ ...filter, product_no: `STO-${100 + i}` }));
  let current = list(10);
  try {
    process.env.SETA_API_KEY = "integration-test";
    globalThis.fetch = async () => new Response(JSON.stringify(current), { headers: { "Content-Type": "application/json" } });
    await pool.query(await readFile("db/schema.sql", "utf8"));
    const admin = (await pool.query("INSERT INTO accounts(name,email,password_hash,role) VALUES('Admin','admin@example.test','x','admin') RETURNING id")).rows[0].id as string;
    assert.equal((await importSeta(pool, { mode: "full" })).stats.added, 10);

    current = list(5);
    await assert.rejects(importSeta(pool, { mode: "full" }), (error: unknown) => error instanceof SetaImportError && error.reason === "rejected");
    const rejectedId = (await pool.query("SELECT id FROM supplier_imports WHERE status='rejected'")).rows[0].id as string;
    const applied = await applyRejectedImport(pool, { importId: rejectedId, accountId: admin });
    assert.equal(applied.ok && !applied.already ? applied.products : -1, 5);
    const run = (await pool.query("SELECT status,approved_by,approved_at,review_note FROM supplier_imports WHERE approved_import_id=$1", [rejectedId])).rows[0];
    assert.equal(run.status, "succeeded"); assert.equal(run.approved_by, admin); assert.ok(run.approved_at);
    assert.match(run.review_note, /^Panel onayı: reddedilen çekim #/);
    assert.equal((await pool.query("SELECT consecutive_failures FROM supplier_sync_scopes WHERE supplier='seta'")).rows[0].consecutive_failures, 0);
    assert.deepEqual(await applyRejectedImport(pool, { importId: rejectedId, accountId: admin }), { ok: true, already: true });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.SETA_API_KEY; else process.env.SETA_API_KEY = originalKey;
    await pool.end(); await root.query(`DROP SCHEMA ${namespace} CASCADE`); await root.end();
  }
});
