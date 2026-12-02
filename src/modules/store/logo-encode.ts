import { createHash } from "node:crypto";
import sharp, { type Sharp } from "sharp";

/**
 * Pixel boxes the stored logos must fit into: twice the largest CSS display size, for 2x screens.
 * vehicle: `.make-tile-logo` (92 × 42), manufacturer: the largest `.home-brand-logo` (120 × 50).
 */
export const logoBoxes = {
  vehicle: { width: 184, height: 84 },
  manufacturer: { width: 240, height: 100 },
} as const;

/**
 * Lighthouse image-delivery ignores savings of 4096 B or less, so a logo within this budget is never flagged (#1602).
 * `fitLogo` handles pixels; `compactLogo` handles bytes (WebP and PNG).
 */
export const logoByteBudget = 4096;

/** WebP (quality, alphaQuality) steps, gentlest first. */
const compactRungs = [[80, 100], [80, 80], [75, 80], [70, 70], [60, 60]] as const;
/**
 * PNG palette (quality, colours) steps, gentlest first (#1617). A logo has few colours, so a 256-colour palette with
 * its antialiasing looks the same as the full-colour file at a third of the bytes; the format and pixel size stay.
 */
const paletteRungs = [[100, 256], [90, 256], [80, 128], [70, 64]] as const;

export type LogoBox = { width: number; height: number };

/**
 * Fits a logo inside `box` without enlarging it. A logo already inside the box is returned untouched, so a second
 * run never adds another lossy pass. The goal is fewer bytes: a re-encode that is not smaller is discarded too.
 */
export async function fitLogo(bytes: Buffer, box: LogoBox, format: "webp" | "png") {
  const meta = await sharp(bytes).metadata();
  if (!meta.width || !meta.height) throw new Error("Unreadable logo dimensions");
  if (meta.width <= box.width && meta.height <= box.height) {
    return { bytes, width: meta.width, height: meta.height, sha256: sha256Of(bytes), changed: false };
  }
  const resized = () => sharp(bytes).resize({ ...box, fit: "inside", withoutEnlargement: true });
  // PNG: the full-colour file or a 256-colour palette at quality 90 (libimagequant falls back to full colour when it
  // cannot meet 100), whichever is smaller; a source that is already a palette PNG is otherwise kept oversized, its
  // full-colour resize being larger (#1617).
  const encodes = format === "webp"
    ? [resized().webp({ quality: 90, alphaQuality: 100, effort: 6 })]
    : [resized().png({ compressionLevel: 9 }), resized().png({ palette: true, quality: 90, colours: 256, effort: 10, compressionLevel: 9 })];
  const outputs = await Promise.all(encodes.map(image => image.toBuffer({ resolveWithObject: true })));
  const { data, info } = outputs.reduce((best, output) => output.data.length < best.data.length ? output : best);
  if (data.length >= bytes.length) return { bytes, width: meta.width, height: meta.height, sha256: sha256Of(bytes), changed: false };
  return { bytes: data, width: info.width, height: info.height, sha256: sha256Of(data), changed: true };
}

/**
 * Import path for a downloaded source: trims outer padding and fits it inside `box` as WebP, keeping colours and ratio.
 * Never enlarges: a raster source smaller than the box keeps its own pixel size (#1618); SVG is rasterised at 300 dpi.
 */
export async function fitImportedLogo(input: Buffer, box: LogoBox) {
  return sharp(input, { density: 300, limitInputPixels: false })
    .trim()
    .resize({ ...box, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 90, alphaQuality: 100, effort: 6 })
    .toBuffer({ resolveWithObject: true });
}

/**
 * Shrinks a WebP or PNG logo over `logoByteBudget` with stronger lossy compression (WebP quality, PNG palette), at its
 * current pixel size and format. A logo within the budget, or of another format, is returned untouched.
 *
 * A logo that stays over the budget even at the last rung would be compacted again by the next run (an already
 * quantized palette PNG re-quantizes ≥10% smaller, #1691). So passes repeat until one changes nothing, and a second
 * run is a no-op. Every repeated pass is at least 10% smaller, so the loop ends.
 */
export async function compactLogo(bytes: Buffer) {
  let out = await compactOnce(bytes);
  while (out.changed) {
    const next = await compactOnce(out.bytes);
    if (!next.changed) break;
    out = next;
  }
  return out;
}

/**
 * One compaction pass: the first rung that is within the budget and at least 10% smaller; if none is, the last rung
 * when it is at least 10% smaller, else the input.
 */
async function compactOnce(bytes: Buffer) {
  const meta = await sharp(bytes).metadata();
  if (!meta.width || !meta.height) throw new Error("Unreadable logo dimensions");
  const untouched = { bytes, width: meta.width, height: meta.height, sha256: sha256Of(bytes), changed: false };
  if ((meta.format !== "webp" && meta.format !== "png") || bytes.length <= logoByteBudget) return untouched;
  const limit = bytes.length * 0.9;
  const encoders = meta.format === "webp"
    ? compactRungs.map(([quality, alphaQuality]) => (image: Sharp) => image.webp({ quality, alphaQuality, effort: 6 }))
    : paletteRungs.map(([quality, colours]) => (image: Sharp) =>
      image.png({ palette: true, quality, colours, effort: 10, compressionLevel: 9 }));
  let best: { data: Buffer; width: number; height: number } | undefined;
  for (const encode of encoders) {
    const { data, info } = await encode(sharp(bytes)).toBuffer({ resolveWithObject: true });
    best = { data, width: info.width, height: info.height };
    if (data.length <= logoByteBudget && data.length <= limit) break;
  }
  if (!best || best.data.length > limit) return untouched;
  return { bytes: best.data, width: best.width, height: best.height, sha256: sha256Of(best.data), changed: true };
}

/**
 * The pixel box and the byte budget every stored logo meets (#1617): `fitLogo`, then `compactLogo`. Static files, the
 * manufacturer_logos rows (PNG) and admin brand_logos (WebP) all go through it; a second run changes nothing.
 */
export async function budgetLogo(bytes: Buffer, box: LogoBox, format: "webp" | "png") {
  const fit = await fitLogo(bytes, box, format);
  const out = await compactLogo(fit.bytes);
  return { ...out, changed: fit.changed || out.changed };
}

function sha256Of(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}
