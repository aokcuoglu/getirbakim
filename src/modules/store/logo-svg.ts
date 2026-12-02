// Vector logo sources served as sanitized SVG instead of a rasterized WebP (#1615). Used by the logo scripts only
// (svgo is a devDependency): app code reads the finished files under public/media/logos and never imports this module.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { optimize, type CustomPlugin } from "svgo";
import type { LogoBox } from "./logo-encode";

/** Shapes, paint servers and clipping only: no script, foreignObject, image, text, a/link, style, filter or animation. */
const allowedElements = new Set([
  "svg", "g", "defs", "symbol", "use", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "switch",
]);
const allowedNamespaces = new Set(["http://www.w3.org/2000/svg", "http://www.w3.org/1999/xlink"]);
const localUrl = /^url\(\s*["']?#[\w.:-]+["']?\s*\)$/i;

export class UnsafeSvgError extends Error {}

/**
 * Throws UnsafeSvgError unless every element is on the allowlist and no attribute can run code or load anything:
 * no on* handlers, href only to a local #id, url() only to a local #id, no CSS @import/expression, no foreign namespaces.
 */
const sanitize: CustomPlugin = {
  name: "getirbakimSanitizeLogo",
  fn: () => ({
    element: {
      enter(node) {
        if (!allowedElements.has(node.name)) throw new UnsafeSvgError(`<${node.name}> is not allowed`);
        for (const [name, value] of Object.entries(node.attributes)) {
          const local = name.replace(/^xlink:/, "");
          if (/^on/i.test(local)) throw new UnsafeSvgError(`${name} handler`);
          if (name.startsWith("xmlns")) {
            if (!allowedNamespaces.has(value)) throw new UnsafeSvgError(`namespace ${value}`);
            continue;
          }
          if (name.includes(":") && !name.startsWith("xlink:") && name !== "xml:space") throw new UnsafeSvgError(`attribute ${name}`);
          if (local === "href" && !/^#[\w.:-]+$/.test(value)) throw new UnsafeSvgError(`${name}="${value}"`);
          for (const url of value.match(/url\([^)]*\)/gi) ?? []) if (!localUrl.test(url)) throw new UnsafeSvgError(`${name}: ${url}`);
          if (/@import|expression\s*\(|javascript:|data:/i.test(value)) throw new UnsafeSvgError(`${name}="${value}"`);
        }
      },
    },
  }),
};

const number = (value: string | undefined) => (value && /^\s*[\d.]+(px)?\s*$/.test(value) ? parseFloat(value) : NaN);

/**
 * Several sources draw into a square viewBox and get their real proportions from width/height with
 * preserveAspectRatio="none" (3840x2160 over 0 0 2160 2160). Removing the dimensions would squash them, so the
 * stretch moves into the drawing: a scale(sx,1) group and a viewBox sx times wider.
 */
export function unstretchSvg(source: string) {
  const root = /<svg\b[^>]*>/.exec(source);
  const end = source.lastIndexOf("</svg>");
  if (!root || end < 0 || !/\spreserveAspectRatio=["']\s*none\s*["']/.test(root[0])) return source;
  const attr = (name: string) => new RegExp(`\\s${name}=["']([^"']*)["']`).exec(root[0])?.[1];
  const [vx, vy, vw, vh] = (attr("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const sx = (number(attr("width")) / number(attr("height"))) / (vw / vh);
  if (!Number.isFinite(sx) || ![vx, vy].every(Number.isFinite) || Math.abs(sx - 1) < 0.005) return source;
  const tag = root[0]
    .replace(/\spreserveAspectRatio=["'][^"']*["']/, "")
    .replace(/\sviewBox=["'][^"']*["']/, ` viewBox="${vx * sx} ${vy} ${vw * sx} ${vh}"`);
  const body = source.slice(root.index + root[0].length, end);
  return `${source.slice(0, root.index)}${tag}<g transform="scale(${sx} 1)">${body}</g></svg>`;
}

/** svgo with 2-decimal geometry, no metadata/title/dimensions, then the sanitizer as the last pass. */
export function cleanSvg(source: string) {
  return optimize(unstretchSvg(source), {
    multipass: true,
    floatPrecision: 2,
    plugins: [{ name: "preset-default", params: { overrides: { inlineStyles: { onlyMatchedOnce: false } } } }, "removeTitle", "removeDesc", "removeScripts", "removeXlink", "removeDimensions", sanitize],
  }).data;
}

function viewBoxOf(svg: string) {
  const root = /^<svg\b[^>]*>/.exec(svg)?.[0];
  const box = root && /\sviewBox="([^"]+)"/.exec(root)?.[1]?.trim().split(/[\s,]+/).map(Number);
  if (!box || box.length !== 4 || box.some(n => !Number.isFinite(n)) || box[2] <= 0 || box[3] <= 0) throw new UnsafeSvgError("no usable viewBox");
  return box as [number, number, number, number];
}

/** The root tag with this viewBox and pixel size (svgo removed width/height, so they are appended). */
function sized(svg: string, viewBox: readonly number[], width: number, height: number) {
  return svg.replace(/^<svg\b[^>]*>/, root => root
    .replace(/\sviewBox="[^"]*"/, ` viewBox="${viewBox.map(n => +n.toFixed(2)).join(" ")}"`)
    .replace(/>$/, ` width="${width}" height="${height}">`));
}

const trimRender = 2000;

/**
 * A sanitized SVG logo cropped to its drawing (the same outer-padding trim fitImportedLogo applies to the WebP) and
 * sized to fit `box`, so it lays out exactly like the raster version. Throws UnsafeSvgError for a source it will not serve.
 */
export async function svgLogo(source: Buffer | string, box: LogoBox) {
  const clean = cleanSvg(source.toString());
  const [x, y, w, h] = viewBoxOf(clean);
  const scale = trimRender / Math.max(w, h);
  const render = sized(clean, [x, y, w, h], Math.round(w * scale), Math.round(h * scale));
  const { info } = await sharp(Buffer.from(render)).trim().toBuffer({ resolveWithObject: true });
  // Offsets are negative in sharp; widen the crop by one render pixel on each side so no antialiased edge is cut.
  const left = Math.max(0, -(info.trimOffsetLeft ?? 0) - 1), top = Math.max(0, -(info.trimOffsetTop ?? 0) - 1);
  const crop = [x + left / scale, y + top / scale, (info.width + 2) / scale, (info.height + 2) / scale];
  const fit = Math.min(box.width / crop[2], box.height / crop[3]);
  const width = Math.max(1, Math.round(crop[2] * fit)), height = Math.max(1, Math.round(crop[3] * fit));
  const bytes = Buffer.from(sized(clean, crop, width, height));
  return { bytes, width, height, sha256: createHash("sha256").update(bytes).digest("hex"), gzip: gzipSync(bytes, { level: 9 }).length };
}

export function isSvg(bytes: Buffer) {
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(bytes.subarray(0, 4096).toString());
}

/**
 * Mean absolute RGBA difference (0-255) between the SVG and a raster of the same logo, both drawn on white at the
 * raster's size: a guard that the crop and paint survived the clean-up.
 */
export async function svgRasterDiff(svg: Buffer, raster: Buffer) {
  const { width, height } = await sharp(raster).metadata();
  const pixels = (input: Buffer) => sharp(input).resize(width, height, { fit: "fill" }).flatten({ background: "#ffffff" }).raw().toBuffer();
  const [a, b] = await Promise.all([pixels(svg), pixels(raster)]);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

/** Throws UnsafeSvgError unless a finished logo file passes the sanitizer as it is (the registry test runs this). */
export function assertSafeSvg(svg: string) {
  optimize(svg, { plugins: [sanitize] });
}

/** Above this mean difference from the raster, the SVG drew something else (a lost style, a different crop): keep WebP. */
export const maxRasterDiff = 48;

/**
 * The SVG to serve instead of `raster` (the WebP made from the same source), or null with the reason: the source is not
 * SVG, fails the sanitizer, is not smaller gzipped than the raster, or draws differently.
 */
export async function vectorLogo(source: Buffer, box: LogoBox, raster: Buffer) {
  if (!isSvg(source)) return { svg: null, reason: "raster source" };
  try {
    const svg = await svgLogo(source, box);
    if (svg.gzip >= raster.length) return { svg: null, reason: `gzip ${svg.gzip} >= raster ${raster.length}` };
    const diff = await svgRasterDiff(svg.bytes, raster);
    if (diff > maxRasterDiff) return { svg: null, reason: `differs from raster (${diff.toFixed(1)})` };
    return { svg, reason: `gzip ${svg.gzip} < raster ${raster.length}, diff ${diff.toFixed(1)}` };
  } catch (error) {
    if (error instanceof UnsafeSvgError) return { svg: null, reason: `unsafe: ${error.message}` };
    throw error;
  }
}
