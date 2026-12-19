// Builds every brand raster from the committed lossless masters in scripts/brand/masters (run from the repo root).
//   node scripts/brand/build-logo-assets.mjs --import <dir>   refresh the masters from the designer's PNG export
//   npm run brand:build                                       regenerate public/brand and the Next app icons
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";

const masters = "scripts/brand/masters";
const out = "public/brand";
const COBALT = "#1e50da";

const lossless = { lossless: true, effort: 6 };

async function importMasters(dir) {
  const lockups = { "logo-light": "getirbakim-logo.png", "logo-dark": "getirbakim-logo-koyu.png", "logo-slogan": "getirbakim-logo-slogan.png" };
  await mkdir(masters, { recursive: true });
  for (const [name, file] of Object.entries(lockups)) {
    await sharp(`${dir}/${file}`).resize(1270, 484).webp(lossless).toFile(`${masters}/${name}.webp`);
  }
  await sharp(`${dir}/getirbakim-rozet.png`).resize({ width: 1024 }).webp(lossless).toFile(`${masters}/badge.webp`);
  console.log("Masters imported.");
}

/** Wordmark of a 1270x484 lockup without the tagline (it starts at x=800,y=283; the g descender stays). */
async function wordmark(lockup) {
  const { data, info } = await sharp(lockup).extract({ left: 586, top: 165, width: 684, height: 133 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let y = 276 - 165; y < info.height; y++) {
    for (let x = 760 - 586; x < info.width; x++) data[(y * info.width + x) * 4 + 3] = 0;
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

/** Compact header lockup: badge and wordmark, no tagline, 316x80 (displayed at 158x40). */
async function compactLockup(master) {
  const badge = await sharp(master).extract({ left: 0, top: 0, width: 562, height: 484 }).resize({ height: 80 }).png().toBuffer();
  const badgeWidth = (await sharp(badge).metadata()).width;
  const gap = Math.round(80 * 0.14);
  const width = 316;
  const wordWidth = width - badgeWidth - gap;
  const scale = wordWidth / 684;
  const word = await sharp(await wordmark(master)).resize({ width: wordWidth }).png().toBuffer();
  const wordHeight = (await sharp(word).metadata()).height;
  const top = Math.max(0, Math.min(80 - wordHeight, Math.round(40 - 52 * scale + 1.6)));
  return sharp({ create: { width, height: 80, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: badge, left: 0, top: 0 }, { input: word, left: badgeWidth + gap, top }])
    .webp({ quality: 90, alphaQuality: 90 });
}

async function headCrop(badgeFile, size, fractions) {
  const W = (await sharp(badgeFile).metadata()).width;
  const crop = { left: Math.round(fractions.left * W), top: Math.round(fractions.top * W), width: Math.round(fractions.size * W), height: Math.round(fractions.size * W) };
  const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${Math.round(size * 0.22)}" fill="#fff"/></svg>`);
  return sharp(badgeFile).extract(crop).flatten({ background: COBALT }).resize(size, size).composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

const headFractions = { left: 0.2656, top: 0, size: 0.5312 };
const tightFractions = { left: 0.3121, top: 0.0398, size: 0.4382 };

function ico(sizes, images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length + sizes.length * 16;
  const entries = images.map((image, index) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(sizes[index], 0);
    entry.writeUInt8(sizes[index], 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(image.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += image.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images]);
}

const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
/** The badge contained in `inner` px, centred on a square `size` canvas of `background` (opaque or transparent). */
async function containedBadge(size, inner, background) {
  const badge = await sharp(`${masters}/badge.webp`).resize(inner, inner, { fit: "contain", background: transparent }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } }).composite([{ input: badge, gravity: "centre" }]);
}

async function build() {
  await mkdir(out, { recursive: true });
  await (await compactLockup(`${masters}/logo-light.webp`)).toFile(`${out}/logo-light.webp`);
  await (await compactLockup(`${masters}/logo-dark.webp`)).toFile(`${out}/logo-dark.webp`);
  await sharp(`${masters}/logo-light.webp`).png({ palette: true, quality: 90, effort: 10 }).toFile(`${out}/logo-light.png`);
  await sharp(`${masters}/logo-dark.webp`).png({ palette: true, quality: 90, effort: 10 }).toFile(`${out}/logo-dark.png`);

  const white = { r: 255, g: 255, b: 255, alpha: 1 };
  await (await containedBadge(512, 440, white)).flatten({ background: "#ffffff" }).png({ palette: true, quality: 90, effort: 10 }).toFile(`${out}/profile.png`);
  await (await containedBadge(192, 192, transparent)).png({ palette: true, quality: 90, effort: 10 }).toFile(`${out}/icon-192.png`);
  await (await containedBadge(512, 512, transparent)).png({ palette: true, quality: 90, effort: 10 }).toFile(`${out}/icon-512.png`);

  const slogan = await sharp(`${masters}/logo-slogan.webp`).resize({ width: 980 }).png().toBuffer();
  const sloganHeight = (await sharp(slogan).metadata()).height;
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#f5f8ff" } })
    .composite([{ input: slogan, left: 110, top: Math.round((630 - sloganHeight) / 2) }])
    .png({ palette: true, quality: 90, effort: 10 }).toFile(`${out}/social-getirbakim.png`);

  const badgeFile = `${masters}/badge.webp`;
  const sizes = [16, 32, 48];
  const images = await Promise.all(sizes.map((size) => headCrop(badgeFile, size, size === 16 ? tightFractions : headFractions)));
  await writeFile("src/app/favicon.ico", ico(sizes, images));
  await writeFile("src/app/icon.png", await headCrop(badgeFile, 96, headFractions));
  await (await containedBadge(180, 148, white)).flatten({ background: "#ffffff" }).removeAlpha().png().toFile("src/app/apple-icon.png");
  console.log("Brand assets generated.");
}

const importAt = process.argv.indexOf("--import");
if (importAt !== -1) await importMasters(process.argv[importAt + 1]);
else await build();
