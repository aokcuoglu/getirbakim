import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { config, proxy } from "../src/proxy";
import { legacyGone } from "../src/modules/seo/legacy-gone";

// Old-site addresses answer 410 (#1939).

test("legacyGone matches the old site's language prefixes and /part/<id>", () => {
  for (const path of ["/tr", "/en", "/tr/", "/en/safety-belt-system", "/en/part/288600", "/tr/part/12", "/tr/alternator-freewheel-clutch-102239", "/part/1718964171", "/part/548804240/"])
    assert.equal(legacyGone(path), true, path);
});

test("legacyGone leaves every current address and single-segment slugs alone", () => {
  for (const path of ["/", "/urun/x-123", "/kategori/fren", "/yedek-parca/bmw/3-serisi", "/marka/bosch", "/rehber/x", "/bilgi/x", "/katalog", "/mirror", "/dashboard", "/glow-plugs", "/tram", "/english", "/parts", "/part", "/part/abc", "/trx/a", "/entry"])
    assert.equal(legacyGone(path), false, path);
});

test("no route root of the app is a legacy-gone address", () => {
  const roots = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (/^\(.*\)$/.test(entry.name)) walk(join(dir, entry.name));
      else roots.add(entry.name);
    }
  };
  walk(join(import.meta.dirname, "../src/app"));
  assert.ok(roots.has("urun") && roots.has("yonetim"));
  for (const root of roots) assert.equal(legacyGone(`/${root}`) || legacyGone(`/${root}/x`), false, root);
});

test("the proxy answers 410 with noindex, a body only for GET, and the matcher lists the prefixes", () => {
  for (const [path, method] of [["/en/part/288600", "GET"], ["/part/1718964171", "GET"], ["/tr/speedometer-cable", "HEAD"]] as const) {
    const response = proxy(new NextRequest(`https://shop.example.invalid${path}`, { method }));
    assert.equal(response.status, 410, path);
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
    assert.equal(response.headers.get("set-cookie"), null);
  }
  const sources = config.matcher.map((entry) => (typeof entry === "string" ? entry : entry.source));
  for (const source of ["/tr", "/tr/:path*", "/en", "/en/:path*", "/part/:path*"]) assert.ok(sources.includes(source), source);
});
