import { createHash } from "node:crypto";
import sharp from "sharp";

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
 * `fitLogo` handles pixels; `compactLogo` handles bytes (WebP only).
 */
export const logoByteBudget = 4096;

/** (quality, alphaQuality) steps, gentlest first. */
const compactRungs = [[80, 100], [80, 80], [75, 80], [70, 70], [60, 60]] as const;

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
  const resized = sharp(bytes).resize({ ...box, fit: "inside", withoutEnlargement: true });
  const { data, info } = await (format === "webp"
    ? resized.webp({ quality: 90, alphaQuality: 100, effort: 6 })
    : resized.png({ compressionLevel: 9 })
  ).toBuffer({ resolveWithObject: true });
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
 * Shrinks a WebP logo over `logoByteBudget` with stronger lossy compression, at its current pixel size. Takes the first
 * rung that is within the budget and at least 10% smaller; if none is, the last rung when it is at least 10% smaller,
 * else the input. A logo within the budget, or not WebP, is returned untouched, so a second run changes nothing.
 */
export async function compactLogo(bytes: Buffer) {
  const meta = await sharp(bytes).metadata();
  if (!meta.width || !meta.height) throw new Error("Unreadable logo dimensions");
  const untouched = { bytes, width: meta.width, height: meta.height, sha256: sha256Of(bytes), changed: false };
  if (meta.format !== "webp" || bytes.length <= logoByteBudget) return untouched;
  const limit = bytes.length * 0.9;
  let best: { data: Buffer; width: number; height: number } | undefined;
  for (const [quality, alphaQuality] of compactRungs) {
    const { data, info } = await sharp(bytes).webp({ quality, alphaQuality, effort: 6 }).toBuffer({ resolveWithObject: true });
    best = { data, width: info.width, height: info.height };
    if (data.length <= logoByteBudget && data.length <= limit) break;
  }
  if (!best || best.data.length > limit) return untouched;
  return { bytes: best.data, width: best.width, height: best.height, sha256: sha256Of(best.data), changed: true };
}

function sha256Of(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}
