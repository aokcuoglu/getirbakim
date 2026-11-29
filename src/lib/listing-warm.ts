// The warm set of the proxy's admission (#1485): listing URLs whose data a render already loaded, so the stale caches
// (catalog.ts, 10-minute TTL) hold it and the request is cheap. src/proxy.ts admits them while the gate is saturated: refusing
// a cached page would turn away a first-time visitor for nothing. Free of server-only and node imports (the proxy bundle
// takes it); state is on globalThis like the gate's. A key that expired or was evicted simply falls back to the render-side gate.

/** The request header the proxy hands the render: the listing key of the document. The proxy always overwrites or deletes it. */
export const LISTING_KEY_HEADER = "x-gb-listing-key";

export const warmTtlMs = 10 * 60 * 1000;
export const warmMaxKeys = 10_000;

// Ad and search-click parameters: they change the URL, never the listing, so a campaign click hits the same key.
const trackingParam = /^(?:utm_.*|gclid|gbraid|wbraid|fbclid|msclkid|yclid|dclid|gad_source|gad_campaignid|gclsrc|_ga|_gl|mc_cid|mc_eid|igshid|ttclid|twclid|li_fat_id|srsltid)$/i;

/** Pathname (no trailing slash) plus the query without tracking parameters, sorted by name and value. */
export function listingKey(pathname: string, searchParams: URLSearchParams): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const entries = [...searchParams].filter(([name]) => !trackingParam.test(name)).sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0));
  return entries.length ? `${path}?${new URLSearchParams(entries)}` : path;
}

// A Map keeps insertion order: the first key is the oldest mark (a re-mark moves a key to the end).
const holder = globalThis as typeof globalThis & { __warmListings?: Map<string, number> };
const warm = () => (holder.__warmListings ??= new Map());

/** Remembers that this listing's data was just loaded. Beyond `warmMaxKeys` the oldest mark goes. */
export function markWarm(key: string, now = Date.now()): void {
  const marks = warm();
  marks.delete(key);
  marks.set(key, now);
  while (marks.size > warmMaxKeys) marks.delete(marks.keys().next().value as string);
}

/** Whether the key was marked within `warmTtlMs`. An expired mark is dropped. */
export function isWarm(key: string, now = Date.now()): boolean {
  const marks = warm();
  const at = marks.get(key);
  if (at === undefined) return false;
  if (now - at >= warmTtlMs) { marks.delete(key); return false; }
  return true;
}
