import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { defaultSocialImage, siteJsonLd, siteUrl } from "../src/lib/site";

const KB = 1024;
const size = (file: string) => statSync(file).size;

test("brand outputs exist with the planned format, size and weight", async () => {
  const expected: Array<[string, string, number, number, number]> = [
    ["public/brand/logo-light.webp", "webp", 316, 80, 16 * KB],
    ["public/brand/logo-dark.webp", "webp", 316, 80, 16 * KB],
    ["public/brand/logo-light.png", "png", 1270, 484, 170 * KB],
    ["public/brand/logo-dark.png", "png", 1270, 484, 170 * KB],
    ["public/brand/profile.png", "png", 512, 512, 100 * KB],
    ["public/brand/icon-192.png", "png", 192, 192, 100 * KB],
    ["public/brand/icon-512.png", "png", 512, 512, 100 * KB],
    ["public/brand/social-getirbakim.png", "png", 1200, 630, 150 * KB],
    ["src/app/icon.png", "png", 96, 96, 40 * KB],
    ["src/app/apple-icon.png", "png", 180, 180, 60 * KB],
  ];
  for (const [file, format, width, height, cap] of expected) {
    const meta = await sharp(file).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], [format, width, height], file);
    assert.ok(size(file) <= cap, `${file} is ${size(file)} bytes, cap ${cap}`);
  }
});

test("the header logo is exactly 2x the width/height attributes of BrandLogo", async () => {
  const source = readFileSync("src/components/brand-logo.tsx", "utf8");
  const width = Number(/width="(\d+)"/.exec(source)?.[1]);
  const height = Number(/height="(\d+)"/.exec(source)?.[1]);
  const meta = await sharp("public/brand/logo-light.webp").metadata();
  assert.deepEqual([meta.width, meta.height], [width * 2, height * 2]);
});

test("favicon.ico holds 16, 32 and 48 px images; apple-icon has no alpha", async () => {
  const ico = readFileSync("src/app/favicon.ico");
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  assert.deepEqual([0, 1, 2].map((i) => ico.readUInt8(6 + i * 16)), [16, 32, 48]);
  assert.equal((await sharp("src/app/apple-icon.png").metadata()).hasAlpha, false);
});

test("share image and structured-data logo match the files", async () => {
  const meta = await sharp(join("public", defaultSocialImage.url)).metadata();
  assert.deepEqual([meta.width, meta.height], [defaultSocialImage.width, defaultSocialImage.height]);
  const org = siteJsonLd["@graph"].find((node) => node["@type"] === "Organization");
  const logo = (org as { logo: string }).logo;
  assert.ok(logo.endsWith("/brand/icon-512.png"));
  assert.ok(existsSync(join("public", logo.slice(siteUrl.length))));
});

test("removed brand files are gone and nothing refers to them", () => {
  const removed = [
    "scripts/render-brand.mjs", "scripts/generate-brand.py", "public/brand/logo-light.svg", "public/brand/logo-dark.svg", "public/brand/profile.svg",
    "public/brand/favicon-32.png", "public/brand/social-getirbakim.svg", "public/brand/social-bir-bakalim.svg", "public/brand/social-bir-bakalim.png",
    "public/brand/social-servisler.svg", "public/brand/social-servisler.png", "src/app/icon.svg", "src/app/icon1.png",
  ];
  for (const file of removed) assert.ok(!existsSync(file), `${file} should be deleted`);
  const stale = /render-brand|generate-brand|logo-(light|dark)\.svg|brand\/profile\.svg|favicon-32|social-bir-bakalim|social-servisler|servicesSocialImage|icon1\.png/;
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
  const files = [...walk("src"), ...walk("scripts"), ...walk("docs"), "README.md", "DESIGN.md"].filter((file) => /\.(tsx?|mjs|md|css|json|py)$/.test(file) && file !== "scripts/test-brand-assets.ts");
  for (const file of files) assert.ok(!stale.test(readFileSync(file, "utf8")), `${file} refers to a removed brand file`);
});
