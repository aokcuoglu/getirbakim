// The warm set of the proxy's admission (#1485): listing URLs whose data a render already loaded, so the stale caches
// (catalog.ts, 10-minute TTL) hold it and the request is cheap. src/proxy.ts admits them while the gate is saturated: refusing
// a cached page would turn away a first-time visitor for nothing. Free of server-only and node imports (the proxy bundle
// takes it); state is on globalThis like the gate's. A key that expired or was evicted simply falls back to the render-side gate.

/** The request header the proxy hands the render: `<process token>:<listing key>`. */
export const LISTING_KEY_HEADER = "x-gb-listing-key";

export const warmTtlMs = 10 * 60 * 1000;
export const warmMaxKeys = 10_000;
export const warmMaxKeyLength = 512;

/**
 * The query parameters a listing reads (parseCatalogQuery's schema in src/modules/store/catalog-query.ts, minus the path-only
 * category, make and model; scripts/test-listing-warm.ts ties the two together). Everything else (tracking parameters, a
 * client's own) never changes the listing, so it is left out of the key: an ad click and the plain URL share it.
 */
export const listingQueryParams = ["attributes", "availability", "brand", "brands", "fits", "oil", "page", "q", "searchBy", "sort", "year"] as const;

/** Pathname (no trailing slash) plus the listing's own parameters in name order; a repeated one counts once, first value (as parseCatalogQuery). */
export function listingKey(pathname: string, searchParams: URLSearchParams): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const entries = listingQueryParams.flatMap((name): [string, string][] => {
    const value = searchParams.get(name);
    return value === null ? [] : [[name, value]];
  });
  return entries.length ? `${path}?${new URLSearchParams(entries)}` : path;
}

// The proxy skips RSC requests and prefetches (matcher), so those reach the render with whatever header a client sent. The
// render therefore trusts only a value carrying this per-process token, which the client never sees.
const tokenHolder = globalThis as typeof globalThis & { __listingKeyToken?: string };
const token = () => (tokenHolder.__listingKeyToken ??= crypto.randomUUID());

/** The header value the proxy sends the render for `key`. */
export const listingKeyHeaderValue = (key: string) => `${token()}:${key}`;

/** The key inside a header value, or null when it does not carry this process's token. */
export function listingKeyFromHeader(value: string | null): string | null {
  const prefix = `${token()}:`;
  return value?.startsWith(prefix) ? value.slice(prefix.length) : null;
}

// What a mark means: the data caches held the listing's first reads when the render finished. A deep page that a live read
// served, or a visitor whose garage vehicle adds fit reads of its own, can still be slower than a mark suggests; that only
// admits the request to the render-side gate, as before admission existed.
// A Map keeps insertion order: the first key is the oldest mark (a re-mark moves a key to the end).
const holder = globalThis as typeof globalThis & { __warmListings?: Map<string, number> };
const warm = () => (holder.__warmListings ??= new Map());

/** Remembers that this listing's data was just loaded. Beyond `warmMaxKeys` the oldest mark goes. */
export function markWarm(key: string, now = Date.now()): void {
  if (key.length > warmMaxKeyLength) return;
  const marks = warm();
  marks.delete(key);
  marks.set(key, now);
  while (marks.size > warmMaxKeys) marks.delete(marks.keys().next().value as string);
}

/** Whether the key was marked within `warmTtlMs`. An expired mark is dropped. */
export function isWarm(key: string, now = Date.now()): boolean {
  if (key.length > warmMaxKeyLength) return false;
  const marks = warm();
  const at = marks.get(key);
  if (at === undefined) return false;
  if (now - at >= warmTtlMs) { marks.delete(key); return false; }
  return true;
}
