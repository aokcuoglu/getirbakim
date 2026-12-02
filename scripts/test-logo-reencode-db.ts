import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import sharp from "sharp";
import { logoCacheControl } from "../src/modules/store/manufacturer-logo-cache";
import { assertApplyAllowed, describeDatabase, type LogoTable, updateLogoRow } from "./reencode-logos";
import { isolatedSchema } from "./isolated-schema";

// updateLogoRow's old-sha guard runs in an isolated copy of the schema; nothing touches the shared tables.

describe("logoCacheControl", () => {
  const sha = "a".repeat(64);
  test("matching version is immutable; stale, garbage or missing version is cached for an hour", () => {
    assert.equal(logoCacheControl(sha, sha), "public, max-age=31536000, immutable");
    assert.equal(logoCacheControl("b".repeat(64), sha), "public, max-age=3600");
    assert.equal(logoCacheControl("garbage", sha), "public, max-age=3600");
    assert.equal(logoCacheControl(null, sha), "public, max-age=3600");
  });
});

describe("reencode-logos safety", () => {
  test("describeDatabase hides the password and requires DATABASE_URL", () => {
    assert.deepEqual(describeDatabase("postgres://app:secret@db.example:5432/shop"), { host: "db.example:5432", port: "5432", user: "app", name: "shop" });
    assert.throws(() => describeDatabase(undefined), /DATABASE_URL/);
  });
  test("--apply is refused on the prod tunnel and non-default ports without --yes-remote", () => {
    assert.doesNotThrow(() => assertApplyAllowed("5432", false));
    assert.throws(() => assertApplyAllowed("15432", false));
    assert.throws(() => assertApplyAllowed("6543", false), /--yes-remote/);
    assert.doesNotThrow(() => assertApplyAllowed("6543", true));
  });
});

describe("updateLogoRow", () => {
  let schema: Awaited<ReturnType<typeof isolatedSchema>>;
  before(async () => { schema = await isolatedSchema("logo_reencode"); });
  after(async () => { await schema.drop(); });

  const big = () => sharp({ create: { width: 360, height: 180, channels: 4, background: { r: 9, g: 9, b: 9, alpha: 1 } } }).png().toBuffer();
  async function guarded(table: LogoTable, key: string, oldSha: string, select: string) {
    const small = await sharp(await big()).resize(240, 100, { fit: "inside" }).png().toBuffer();
    const row = { key, bytes: small, sha256: "d".repeat(64), width: 240, height: 100 };
    const client = await schema.pool.connect();
    try {
      assert.equal(await updateLogoRow(client, table, { ...row, oldSha256: "e".repeat(64) }), 0);
      assert.equal(await updateLogoRow(client, table, { ...row, oldSha256: oldSha }), 1);
      assert.equal(await updateLogoRow(client, table, { ...row, oldSha256: oldSha }), 0);
    } finally { client.release(); }
    assert.deepEqual((await schema.pool.query(select, [key])).rows[0], { width: 240, height: 100, sha256: "d".repeat(64) });
  }

  test("manufacturer_logos: updates with the right sha and touches nothing with a wrong one", async () => {
    const oldSha = "c".repeat(64);
    await schema.pool.query(
      "INSERT INTO manufacturer_logos(brand_key,manufacturer,image_data,sha256,width,height,source_url,evidence_source_url) VALUES('TEST','Test',$1,$2,360,180,'https://x.test','https://x.test')",
      [await big(), oldSha]);
    await guarded("manufacturer_logos", "TEST", oldSha, "SELECT width,height,sha256 FROM manufacturer_logos WHERE brand_key=$1");
  });
  test("brand_logos (#1617): the same guard, keyed by brand id", async () => {
    const oldSha = "f".repeat(64);
    const id = (await schema.pool.query<{ id: string }>("INSERT INTO brands(key,name) VALUES('LOGOTEST','Logo Test') RETURNING id::text")).rows[0].id;
    await schema.pool.query("INSERT INTO brand_logos(brand_id,image_data,sha256,width,height) VALUES($1,$2,$3,360,180)", [id, await big(), oldSha]);
    await guarded("brand_logos", id, oldSha, "SELECT width,height,sha256 FROM brand_logos WHERE brand_id=$1");
  });
});
