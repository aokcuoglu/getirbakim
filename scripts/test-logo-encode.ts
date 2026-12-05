import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { budgetLogo, compactLogo, fitImportedLogo, fitLogo, logoBoxes, logoByteBudget } from "../src/modules/store/logo-encode";
import { assertSafeSvg } from "../src/modules/store/logo-svg";
import { readLogoPng } from "../src/modules/store/manufacturer-logo-import";

const box = logoBoxes.manufacturer;
const solid = (width: number, height: number, format: "webp" | "png", alpha = 1) =>
  sharp({ create: { width, height, channels: 4, background: { r: 200, g: 30, b: 30, alpha } } })[format]().toBuffer();

test("oversize logo is fitted inside the box keeping its ratio", async () => {
  const out = await fitLogo(await solid(480, 120, "webp"), box, "webp");
  assert.equal(out.changed, true);
  assert.deepEqual([out.width, out.height], [240, 60]);
  const meta = await sharp(out.bytes).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format], [240, 60, "webp"]);
});

test("logo already inside the box is returned untouched and never enlarged", async () => {
  const input = await solid(100, 40, "webp");
  const out = await fitLogo(input, box, "webp");
  assert.equal(out.changed, false);
  assert(out.bytes.equals(input));
  assert.deepEqual([out.width, out.height], [100, 40]);
});

test("a re-encode that would be larger keeps the input untouched", async () => {
  // A 2-colour palette PNG is tiny; the resized full-colour re-encode is bigger.
  const stripes = Buffer.alloc(260 * 130 * 3);
  for (let i = 0; i < stripes.length; i++) stripes[i] = Math.floor(i / 3 / 4) % 2 ? 255 : 0;
  const input = await sharp(stripes, { raw: { width: 260, height: 130, channels: 3 } }).png({ palette: true, colours: 2 }).toBuffer();
  const out = await fitLogo(input, box, "png");
  assert.equal(out.changed, false);
  assert(out.bytes.equals(input));
  assert.deepEqual([out.width, out.height], [260, 130]);
});

test("an oversized photo-like logo still shrinks", async () => {
  const noise = Buffer.alloc(800 * 400 * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 7919 + (i >> 3) * 104729) & 255;
  const input = await sharp(noise, { raw: { width: 800, height: 400, channels: 3 } }).png().toBuffer();
  const out = await fitLogo(input, box, "png");
  assert.equal(out.changed, true);
  assert(out.bytes.length < input.length);
  assert(out.width <= box.width && out.height <= box.height);
});

test("a second pass is idempotent", async () => {
  const first = await fitLogo(await solid(600, 300, "webp"), box, "webp");
  const second = await fitLogo(first.bytes, box, "webp");
  assert.equal(second.changed, false);
  assert(second.bytes.equals(first.bytes));
  assert.equal(second.sha256, first.sha256);
});

test("alpha survives the resize", async () => {
  const out = await fitLogo(await solid(480, 200, "png", 0.5), box, "webp");
  const { data, info } = await sharp(out.bytes).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4);
  assert(data[3] > 100 && data[3] < 155);
});

test("png in, png out passes readLogoPng and the sha256 matches", async () => {
  const out = await fitLogo(await solid(480, 200, "png"), box, "png");
  const parsed = readLogoPng(out.bytes);
  assert.deepEqual([parsed.width, parsed.height], [out.width, out.height]);
  assert.equal(out.sha256, createHash("sha256").update(out.bytes).digest("hex"));
  assert.equal(parsed.sha256, out.sha256);
});

test("a logo within the byte budget is returned untouched", async () => {
  const input = await solid(100, 40, "webp");
  const out = await compactLogo(input);
  assert.equal(out.changed, false);
  assert(out.bytes.equals(input));
});

test("an over-budget logo shrinks, keeps its size and alpha, and a second pass is a no-op", async () => {
  const raw = Buffer.alloc(184 * 84 * 4);
  for (let i = 0; i < raw.length; i += 4) {
    const pixel = i / 4;
    raw[i] = (pixel * 7919) & 255;
    raw[i + 1] = (pixel * 104729) & 255;
    raw[i + 2] = (pixel * 1299709) & 255;
    raw[i + 3] = pixel % 184 < 60 ? 128 : 255;
  }
  const input = await sharp(raw, { raw: { width: 184, height: 84, channels: 4 } }).webp({ quality: 100 }).toBuffer();
  assert(input.length > logoByteBudget);
  const out = await compactLogo(input);
  assert.equal(out.changed, true);
  assert(out.bytes.length <= input.length * 0.9);
  const meta = await sharp(out.bytes).metadata();
  assert.deepEqual([meta.width, meta.height, meta.format], [184, 84, "webp"]);
  const { data, info } = await sharp(out.bytes).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4);
  assert(Math.abs(data[3] - 128) < 40);
  const again = await compactLogo(out.bytes);
  assert.equal(again.changed, false);
  assert(again.bytes.equals(out.bytes));
});

function noiseRgb(width: number, height: number) {
  const noise = Buffer.alloc(width * height * 3);
  let seed = 1;
  for (let i = 0; i < noise.length; i++) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    noise[i] = seed >>> 24;
  }
  return sharp(noise, { raw: { width, height, channels: 3 } });
}

test("an over-budget PNG becomes a palette PNG of the same size that readLogoPng accepts (#1617)", async () => {
  const input = await noiseRgb(184, 84).png().toBuffer();
  assert(input.length > logoByteBudget);
  const out = await compactLogo(input);
  assert.equal(out.changed, true);
  assert(out.bytes.length <= input.length * 0.9);
  const parsed = readLogoPng(out.bytes);
  assert.deepEqual([parsed.width, parsed.height, parsed.sha256], [184, 84, out.sha256]);
  assert.equal((await sharp(out.bytes).metadata()).format, "png");
  const again = await compactLogo(out.bytes);
  assert.equal(again.changed, false);
  assert(again.bytes.equals(out.bytes));
});

test("an over-budget palette PNG that stays over the budget converges in one run (#1691)", async () => {
  // A small gradient logo with soft shapes: quantized again, it keeps shrinking ≥10% while still over the budget.
  const circles = Array.from({ length: 25 }, (_, i) => `<circle cx="${(i * 37) % 114}" cy="${(i * 53) % 100}" r="${6 + (i % 9)}" fill="url(#r)"/>`).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="114" height="100"><defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a3d91"/><stop offset="1" stop-color="#e8f0ff"/></linearGradient>
    <radialGradient id="r"><stop offset="0" stop-color="#ffcc00"/><stop offset="1" stop-color="#c0392b" stop-opacity="0.2"/></radialGradient>
  </defs><rect width="114" height="100" fill="url(#g)" rx="12"/>${circles}</svg>`;
  const input = await sharp(Buffer.from(svg)).png({ palette: true, colours: 256 }).toBuffer();
  assert(input.length > logoByteBudget);
  const out = await budgetLogo(input, box, "png");
  assert.equal(out.changed, true);
  assert(out.bytes.length > logoByteBudget, "the fixture must stay over the budget to cover the repeated pass");
  assert.equal(readLogoPng(out.bytes).sha256, out.sha256);
  const again = await budgetLogo(out.bytes, box, "png");
  assert.equal(again.changed, false);
  assert(again.bytes.equals(out.bytes));
});

test("budgetLogo fits, then compacts; a second run changes nothing", async () => {
  const input = await noiseRgb(480, 200).png().toBuffer();
  const out = await budgetLogo(input, box, "png");
  assert.equal(out.changed, true);
  assert.deepEqual([out.width, out.height], [240, 100]);
  assert.equal(readLogoPng(out.bytes).sha256, out.sha256);
  const again = await budgetLogo(out.bytes, box, "png");
  assert.equal(again.changed, false);
  assert(again.bytes.equals(out.bytes));
});

test("an over-budget logo of another format (JPEG) is returned untouched", async () => {
  const input = await noiseRgb(184, 84).jpeg({ quality: 95 }).toBuffer();
  assert(input.length > logoByteBudget);
  const out = await compactLogo(input);
  assert.equal(out.changed, false);
  assert(out.bytes.equals(input));
});

test("brand-logos registry files exist, match their entries and fit the 2x boxes", async () => {
  const registry = JSON.parse(readFileSync("data/brand-logos.json", "utf8")) as Record<"vehicles" | "manufacturers", Record<string, { src: string; width: number; height: number; sha256: string }>>;
  for (const [set, limit] of [["vehicles", logoBoxes.vehicle], ["manufacturers", logoBoxes.manufacturer]] as const) {
    for (const [name, entry] of Object.entries(registry[set])) {
      const bytes = readFileSync(`public${entry.src}`);
      const meta = await sharp(bytes).metadata();
      assert.equal(createHash("sha256").update(bytes).digest("hex"), entry.sha256, `${set}/${name} sha256`);
      assert.deepEqual([meta.width, meta.height], [entry.width, entry.height], `${set}/${name} size`);
      assert(entry.width <= limit.width && entry.height <= limit.height, `${set}/${name} inside box`);
      if (entry.src.endsWith(".svg")) {
        // #1615: a served SVG passes the sanitizer as it is and stays inside the budget gzipped (how it is sent).
        assert.doesNotThrow(() => assertSafeSvg(bytes.toString()), `${set}/${name} unsafe SVG`);
        assert(gzipSync(bytes, { level: 9 }).length <= logoByteBudget, `${set}/${name} SVG over the byte budget gzipped`);
      } else {
        assert(bytes.length <= logoByteBudget || !(await compactLogo(bytes)).changed, `${set}/${name} over the byte budget: run logos:reencode -- static --apply`);
      }
    }
  }
});

test("import never upscales a raster source smaller than the box (#1618)", async () => {
  const { info } = await fitImportedLogo(await solid(150, 56, "png"), logoBoxes.vehicle);
  assert.deepEqual([info.width, info.height], [150, 56]);
  const big = await fitImportedLogo(await solid(800, 200, "png"), logoBoxes.vehicle);
  assert.deepEqual([big.info.width, big.info.height], [184, 46]);
});
