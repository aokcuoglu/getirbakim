import assert from "node:assert/strict";
import { after, before, describe, mock, test } from "node:test";
import { brandTierInput } from "../src/modules/admin/brand-tier-store";
import { brandTierValues } from "../src/modules/admin/brand-tiers";
import { kitTiers } from "../src/modules/store/maintenance-kit";
import { isolatedSchema } from "./isolated-schema";

// Admin brand tiers (#1681): the form's input rule, the store that sets and clears a master brand's Bakım Robotu class,
// what brand_merge does with the classes, and the Markalar list's "Sınıf" column, in an isolated copy of the schema.
// Nothing is written to the shared database's tables.

describe("brandTierInput", () => {
  test("accepts an empty tier (clear) and the three classes", () => {
    for (const tier of ["", ...brandTierValues]) assert.ok(brandTierInput.safeParse({ id: "42", tier }).success, tier);
  });
  test("rejects other spellings and a non-numeric id", () => {
    for (const tier of ["premium", "Bütçe", "Budget "]) assert.equal(brandTierInput.safeParse({ id: "42", tier }).success, false, tier);
    for (const id of ["abc", "4 2", "", "1".repeat(19)]) assert.equal(brandTierInput.safeParse({ id, tier: "Budget" }).success, false, id);
  });
  test("the classes are the ones the kit tiers rank by", () => {
    assert.deepEqual([...brandTierValues], kitTiers.map(tier => tier.brandClass));
  });
});

describe("brand tiers in the database", () => {
  let schema: Awaited<ReturnType<typeof isolatedSchema>>;
  let tierStore: typeof import("../src/modules/admin/brand-tier-store");
  let matching: typeof import("../src/modules/admin/product-matching");
  let closeDb: () => Promise<void>;
  let admin = "", other = "";

  const brand = async (key: string, items = 10) => {
    const id = (await schema.pool.query<{ id: string }>("INSERT INTO brands(key,name) VALUES($1,$1) RETURNING id::text", [key])).rows[0].id;
    await schema.pool.query("INSERT INTO supplier_brands(supplier,label,brand_id,items) VALUES('basbug',$1,$2,$3)", [key, id, items]);
    return id;
  };
  const tiers = async () => (await schema.pool.query<{ brand_id: string; tier: string; updated_by: string | null; updated_at: Date }>(
    "SELECT brand_id::text,tier,updated_by,updated_at FROM brand_tiers ORDER BY brand_id")).rows;
  const merge = async (source: string, target: string) =>
    (await schema.pool.query<{ id: string | null }>("SELECT brand_merge($1,$2,$3)::text AS id", [source, target, admin])).rows[0].id;
  const account = async (email: string) => (await schema.pool.query<{ id: string }>(`INSERT INTO accounts(name,email,password_hash,role,approved)
    VALUES('A',$1,'x','admin',true) RETURNING id`, [email])).rows[0].id;

  before(async () => {
    schema = await isolatedSchema("brand_tiers_test");
    admin = await account("tiers@example.invalid");
    other = await account("tiers2@example.invalid");
    mock.module("../src/modules/auth/session.ts", { namedExports: { requireAdmin: async () => ({ id: admin }) } });
    const [{ db }, storeModule, matchingModule] = await Promise.all([import("../src/lib/db"), import("../src/modules/admin/brand-tier-store"),
      import("../src/modules/admin/product-matching")]);
    tierStore = storeModule;
    matching = matchingModule;
    closeDb = () => db.end();
  });
  after(async () => { await closeDb?.(); await schema?.drop(); });

  test("a merge carries the source's class, with who set it, to a target without one", async () => {
    const [source, target] = [await brand("MERGESRC"), await brand("MERGEDST")];
    assert.equal(await tierStore.setBrandTier(schema.pool, source, "Premium", other), true);
    assert.equal(await merge(source, target), target);
    assert.deepEqual((await tiers()).map(({ brand_id, tier, updated_by }) => ({ brand_id, tier, updated_by })), [{ brand_id: target, tier: "Premium", updated_by: other }]);
    await schema.pool.query("DELETE FROM brand_tiers");
  });
  test("a target with its own class keeps it; the source's class goes with the source", async () => {
    const [source, target] = [await brand("KEEPSRC"), await brand("KEEPDST")];
    await tierStore.setBrandTier(schema.pool, source, "Premium", admin);
    await tierStore.setBrandTier(schema.pool, target, "Budget", admin);
    assert.equal(await merge(source, target), target);
    assert.deepEqual((await tiers()).map(({ brand_id, tier }) => ({ brand_id, tier })), [{ brand_id: target, tier: "Budget" }]);
    await schema.pool.query("DELETE FROM brand_tiers");
  });
  test("a merge of brands without classes adds none", async () => {
    const [source, target] = [await brand("NONESRC"), await brand("NONEDST")];
    assert.equal(await merge(source, target), target);
    assert.deepEqual(await tiers(), []);
  });

  test("setBrandTier sets, overwrites, clears, and leaves an unknown brand alone", async () => {
    const id = await brand("SETTIER");
    assert.equal(await tierStore.setBrandTier(schema.pool, id, "Budget", admin), true);
    const [first] = await tiers();
    assert.deepEqual([first.brand_id, first.tier, first.updated_by], [id, "Budget", admin]);
    // now() is the transaction's start: a later statement gets a later time.
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(await tierStore.setBrandTier(schema.pool, id, "Price/Performance", other), true);
    const [second] = await tiers();
    assert.deepEqual([second.tier, second.updated_by], ["Price/Performance", other]);
    assert.ok(second.updated_at > first.updated_at);
    assert.equal(await tierStore.setBrandTier(schema.pool, id, null, admin), true);
    assert.deepEqual(await tiers(), []);
    // Clearing a brand without a class is fine too.
    assert.equal(await tierStore.setBrandTier(schema.pool, id, null, admin), true);
    assert.equal(await tierStore.setBrandTier(schema.pool, "999999999", "Premium", admin), false);
    assert.equal(await tierStore.setBrandTier(schema.pool, "999999999", null, admin), false);
    assert.deepEqual(await tiers(), []);
  });
  test("the table takes only the kit's classes", async () => {
    const id = await brand("CHECKTIER");
    await assert.rejects(schema.pool.query("INSERT INTO brand_tiers(brand_id,tier) VALUES($1,'Ekonomik')", [id]), (error: unknown) =>
      (error as { code?: string }).code === "23514");
    for (const tier of kitTiers.map(entry => entry.brandClass)) {
      await schema.pool.query("INSERT INTO brand_tiers(brand_id,tier) VALUES($1,$2) ON CONFLICT (brand_id) DO UPDATE SET tier=EXCLUDED.tier", [id, tier]);
    }
    await schema.pool.query("DELETE FROM brand_tiers");
  });
  test("the Markalar list shows each brand's class, null without one", async () => {
    const [classed, plain] = [await brand("LISTCLASSED", 900), await brand("LISTPLAIN", 800)];
    await tierStore.setBrandTier(schema.pool, classed, "Price/Performance", admin);
    const data = await matching.productMatchingData({ tab: "brands", scope: "all" });
    assert.ok("brands" in data);
    const shown = Object.fromEntries(data.brands.map(row => [row.id, row.tier]));
    assert.equal(shown[classed], "Price/Performance");
    assert.equal(shown[plain], null);
  });
});
