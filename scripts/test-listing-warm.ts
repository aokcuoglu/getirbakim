import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isWarm, listingKey, markWarm, warmMaxKeys, warmTtlMs } from "../src/lib/listing-warm";

const key = (path: string, query = "") => listingKey(path, new URLSearchParams(query));

test("the key sorts parameters, drops tracking ones and a trailing slash", () => {
  assert.equal(key("/kategori/fren/bmw"), "/kategori/fren/bmw");
  assert.equal(key("/kategori/fren/bmw/"), "/kategori/fren/bmw");
  assert.equal(key("/kategori/fren", "sort=price-asc&page=2"), "/kategori/fren?page=2&sort=price-asc");
  assert.equal(key("/kategori/fren", "page=2&sort=price-asc"), key("/kategori/fren", "sort=price-asc&page=2"));
  assert.equal(key("/kategori/fren", "brand=b&brand=a"), "/kategori/fren?brand=a&brand=b");
  assert.equal(key("/marka/mann", "utm_source=x&utm_campaign=y&gclid=1&gbraid=2&wbraid=3&fbclid=4&msclkid=5&yclid=6&_ga=7&srsltid=8"), "/marka/mann");
  assert.equal(key("/katalog", "q=filtre&gclid=1&UTM_medium=x"), "/katalog?q=filtre");
  assert.notEqual(key("/kategori/fren", "page=2"), key("/kategori/fren"));
});

test("a mark lives for the TTL and then falls back to cold", () => {
  markWarm("/ttl", 1000);
  assert.equal(isWarm("/ttl", 1000 + warmTtlMs - 1), true);
  assert.equal(isWarm("/ttl", 1000 + warmTtlMs), false);
  assert.equal(isWarm("/ttl", 1000 + 1), false, "an expired mark is dropped");
  assert.equal(isWarm("/never"), false);
});

test("the set is bounded: the oldest mark goes first and a re-mark refreshes", () => {
  const base = 5_000_000;
  markWarm("/first", base);
  for (let i = 0; i < warmMaxKeys - 1; i++) markWarm(`/fill/${i}`, base);
  assert.equal(isWarm("/first", base), true);
  markWarm("/first", base);
  markWarm("/overflow", base);
  assert.equal(isWarm("/first", base), true, "refreshed, so not the oldest");
  assert.equal(isWarm("/fill/0", base), false, "the oldest was evicted");
  assert.equal(isWarm("/overflow", base), true);
});

test("the render marks after its data loaded, never before", () => {
  const view = readFileSync("src/app/(store)/katalog/catalog-view.tsx", "utf8");
  const loaded = view.indexOf("const [result,facetData");
  const marked = view.indexOf("await markListingWarm()");
  assert.ok(loaded > 0 && marked > loaded, "markListingWarm follows the listing reads in CatalogView");
  assert.match(readFileSync("src/app/(store)/katalog/listing-route.ts", "utf8"), /if \(listing\) return listing;[\s\S]*await markListingWarm\(\);\s*notFound\(\)/);
  assert.match(readFileSync("src/app/(store)/marka/[manufacturer]/page.tsx", "utf8"), /if \(!total\) \{\s*await markListingWarm\(\);\s*notFound\(\)/);
});
