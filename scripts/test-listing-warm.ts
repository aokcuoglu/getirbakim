import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LISTING_KEY_HEADER, isWarm, listingKey, listingKeyFromHeader, listingKeyHeaderValue, listingQueryParams, markWarm, warmMaxKeyLength, warmMaxKeys, warmTtlMs } from "../src/lib/listing-warm";

const key = (path: string, query = "") => listingKey(path, new URLSearchParams(query));

test("the key keeps only the parameters a listing reads, in name order, first value of a repeat", () => {
  assert.equal(key("/kategori/fren/bmw"), "/kategori/fren/bmw");
  assert.equal(key("/kategori/fren/bmw/"), "/kategori/fren/bmw");
  assert.equal(key("/kategori/fren", "sort=price-asc&page=2"), "/kategori/fren?page=2&sort=price-asc");
  assert.equal(key("/kategori/fren", "page=2&sort=price-asc"), key("/kategori/fren", "sort=price-asc&page=2"));
  assert.equal(key("/kategori/fren", "brand=b&brand=a"), "/kategori/fren?brand=b");
  assert.equal(key("/marka/mann", "utm_source=x&gclid=1&fbclid=4&_ga=7&srsltid=8&anything=1&x=%00"), "/marka/mann");
  assert.equal(key("/katalog", "q=filtre&gclid=1&UTM_medium=x"), "/katalog?q=filtre");
  assert.notEqual(key("/kategori/fren", "page=2"), key("/kategori/fren"));
});

test("the allow-list is exactly what parseCatalogQuery reads, apart from the path-only keys", () => {
  const source = readFileSync("src/modules/store/catalog-query.ts", "utf8");
  const schema = source.slice(source.indexOf("z.object({"), source.indexOf("});", source.indexOf("z.object({")));
  const read = [...schema.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]).filter((name) => !["category", "make", "model"].includes(name));
  assert.deepEqual([...listingQueryParams].sort(), read.sort());
});

test("the render trusts only a header value carrying this process's token", () => {
  const value = listingKeyHeaderValue("/kategori/fren/bmw");
  assert.equal(LISTING_KEY_HEADER, "x-gb-listing-key");
  assert.equal(listingKeyFromHeader(value), "/kategori/fren/bmw");
  assert.equal(listingKeyFromHeader("/kategori/fren/bmw"), null);
  assert.equal(listingKeyFromHeader("wrong-token:/kategori/fren/bmw"), null);
  assert.equal(listingKeyFromHeader(null), null);
  assert.equal(listingKeyFromHeader(value.replace(/^[^:]+/, "")), null);
});

test("a key over the length cap is neither marked nor warm", () => {
  const long = `/katalog?q=${"a".repeat(warmMaxKeyLength)}`;
  markWarm(long);
  assert.equal(isWarm(long), false);
  const edge = `/${"b".repeat(warmMaxKeyLength - 1)}`;
  markWarm(edge);
  assert.equal(isWarm(edge), true);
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
  assert.match(readFileSync("src/app/(store)/katalog/listing-route.ts", "utf8"), /findListing\(input, markListingWarm\)/);
  assert.match(readFileSync("src/modules/store/listing-load.ts", "utf8"), /if \(!plainTotal\) \{\s*await onEmptyCount\?\.\(\);\s*return null;/);
  assert.match(readFileSync("src/app/(store)/marka/[manufacturer]/page.tsx", "utf8"), /if \(!total\) \{\s*await markListingWarm\(\);\s*notFound\(\)/);
});
