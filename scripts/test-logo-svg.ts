import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { logoBoxes } from "../src/modules/store/logo-encode";
import { UnsafeSvgError, assertSafeSvg, cleanSvg, isSvg, svgLogo, unstretchSvg, vectorLogo } from "../src/modules/store/logo-svg";

// SVG logos (#1615): sanitized, cropped and sized like the WebP they replace.

const ns = 'xmlns="http://www.w3.org/2000/svg"';
const square = `<svg ${ns} viewBox="0 0 100 100"><rect x="25" y="40" width="50" height="20" fill="#c00"/></svg>`;

test("unsafe content is rejected or stripped, never served", () => {
  for (const svg of [
    `<svg ${ns} viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>`,
    `<svg ${ns} viewBox="0 0 10 10" onload="alert(1)"><rect width="10" height="10"/></svg>`,
    `<svg ${ns} viewBox="0 0 10 10"><rect width="10" height="10" onclick="alert(1)"/></svg>`,
    `<svg ${ns} xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><image xlink:href="https://evil.example/x.png" width="10" height="10"/></svg>`,
    `<svg ${ns} viewBox="0 0 10 10"><use href="https://evil.example/a.svg#x"/></svg>`,
    `<svg ${ns} viewBox="0 0 10 10"><rect width="10" height="10" fill="url(https://evil.example/p.svg#g)"/></svg>`,
    `<svg ${ns} viewBox="0 0 10 10"><rect width="10" height="10" style="fill:url('https://evil.example/x')"/></svg>`,
    `<svg ${ns} viewBox="0 0 10 10"><foreignObject width="10" height="10"><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject></svg>`,
    `<svg ${ns} viewBox="0 0 10 10"><a href="javascript:alert(1)"><rect width="10" height="10"/></a></svg>`,
    `<svg ${ns} viewBox="0 0 10 10"><text x="0" y="8">Logo</text></svg>`,
    `<svg ${ns} viewBox="0 0 10 10"><rect width="10" height="10"><animate attributeName="fill" to="red"/></rect></svg>`,
  ]) {
    // The sanitizer alone refuses every one of them.
    assert.throws(() => assertSafeSvg(svg), UnsafeSvgError, svg);
    // The full clean-up either refuses it too or (svgo removeScripts) strips the active part first.
    let out: string;
    try { out = cleanSvg(svg); } catch (error) { assert.ok(error instanceof UnsafeSvgError, String(error)); continue; }
    assert.doesNotMatch(out, /<script|\son\w+=|javascript:|https?:\/\/(?!www\.w3\.org)/i, `${svg} -> ${out}`);
  }
});

test("local references survive the clean-up", () => {
  const svg = cleanSvg(`<svg ${ns} viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/></svg>`);
  assert.match(svg, /fill="url\(#[\w-]+\)"/);
  assert.doesNotThrow(() => assertSafeSvg(svg));
  assert.throws(() => assertSafeSvg(`<svg ${ns}><script>alert(1)</script></svg>`), UnsafeSvgError);
});

test("a preserveAspectRatio=none stretch moves into the drawing", async () => {
  // A circle drawn squashed into a square viewBox, stretched back to round by 3840x2160 (as the VehicleSpecs files do).
  const source = `<svg ${ns} width="3840" height="2160" preserveAspectRatio="none" viewBox="0 0 2160 2160"><ellipse cx="1080" cy="1080" rx="540" ry="960" fill="#000"/></svg>`;
  assert.doesNotMatch(unstretchSvg(source), /preserveAspectRatio/);
  const logo = await svgLogo(source, logoBoxes.vehicle);
  assert.deepEqual([logo.width, logo.height], [84, 84]);
  // Without the stretch the ellipse would be 47 wide: what a squashed logo looks like.
  const squashed = await svgLogo(source.replace(' preserveAspectRatio="none"', ""), logoBoxes.vehicle);
  assert.deepEqual([squashed.width, squashed.height], [47, 84]);
});

test("the viewBox is cropped to the drawing and the size fits the box", async () => {
  const logo = await svgLogo(square, logoBoxes.vehicle);
  // 50x20 drawing (plus a one-pixel safety margin at 2000 px render) fits 184x84 as 184 wide.
  assert.equal(logo.width, 184);
  assert.ok(Math.abs(logo.height - 75) <= 1, `${logo.height}`);
  const meta = await sharp(logo.bytes).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ["svg", logo.width, logo.height]);
  const viewBox = /viewBox="([^"]+)"/.exec(logo.bytes.toString())![1].split(" ").map(Number);
  assert.ok(Math.abs(viewBox[0] - 25) < 0.2 && Math.abs(viewBox[1] - 40) < 0.2 && Math.abs(viewBox[2] - 50) < 0.3, viewBox.join(" "));
  // Idempotent: a finished logo passes the sanitizer as it is.
  assert.doesNotThrow(() => assertSafeSvg(logo.bytes.toString()));
});

test("vectorLogo picks SVG only when smaller than the raster and drawing the same", async () => {
  const raster = await sharp(Buffer.from(square)).trim().resize({ ...logoBoxes.vehicle, fit: "inside" }).webp({ quality: 90 }).toBuffer();
  const big = Buffer.concat([raster, Buffer.alloc(4000)]);
  const picked = await vectorLogo(Buffer.from(square), logoBoxes.vehicle, big);
  assert.ok(picked.svg, picked.reason);
  const tiny = await vectorLogo(Buffer.from(square), logoBoxes.vehicle, raster.subarray(0, 50));
  assert.equal(tiny.svg, null);
  assert.match(tiny.reason, /gzip/);
  const other = await sharp({ create: { width: 184, height: 75, channels: 4, background: "#00f" } }).webp().toBuffer();
  const different = await vectorLogo(Buffer.from(square), logoBoxes.vehicle, Buffer.concat([other, Buffer.alloc(4000)]));
  assert.equal(different.svg, null);
  assert.match(different.reason, /differs/);
  assert.equal((await vectorLogo(raster, logoBoxes.vehicle, big)).reason, "raster source");
  assert.match((await vectorLogo(Buffer.from(`<svg ${ns} viewBox="0 0 9 9"><script>x</script><image href="https://x/y.png"/></svg>`), logoBoxes.vehicle, big)).reason, /unsafe/);
});

test("isSvg sniffs SVG with an XML declaration, comment or doctype", () => {
  assert.ok(isSvg(Buffer.from(square)));
  assert.ok(isSvg(Buffer.from(`<?xml version="1.0"?>\n<!-- Generator -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n${square}`)));
  assert.ok(!isSvg(Buffer.from("\x89PNG\r\n")));
});
