import { setting, waitMs, type GateLoad, type LaneLoad } from "@/lib/load-gate-state";

// Admission of storefront listing documents at the proxy (#1485). The foreground gate (load-gate.ts) sheds a statement
// only after it waited up to STALE_CACHE_FOREGROUND_WAIT_MS inside the render, so a burst of distinct cold URLs still
// piled up renders (memory, event loop, 500s). Here a request whose lane is already past its queue threshold gets a cheap
// 503 + Retry-After before any render starts. Pure functions of the request and the gate state; no server-only import,
// because the proxy bundle cannot take one.

export type AdmissionLanes = { listing: true; heavy: boolean };
export type LaneName = "listing" | "heavy";

const listingPath = /^\/(?:kategori\/[^/]+(?:\/[^/]+){0,2}|yedek-parca\/[^/]+(?:\/[^/]+)?|marka\/[^/]+)\/?$/;
const defaultQueuePercent = 50;
const minRetryAfter = 5;
const maxRetryAfter = 30;

/** Whether the request renders CatalogView with work the gate caps; null for every other request. Bare /katalog is warmed (warmup.server.ts) and left out. */
export function admissionLanes(pathname: string, searchParams: URLSearchParams): AdmissionLanes | null {
  const catalog = pathname === "/katalog" || pathname === "/katalog/";
  if (!(catalog ? searchParams.size > 0 : listingPath.test(pathname))) return null;
  const sort = searchParams.get("sort");
  // A superset of pricedOrder() and the search-order entry condition in catalog.ts: price sorts, and a search with a sort or a page.
  const heavy = sort === "price-asc" || sort === "price-desc" || (searchParams.has("q") && (searchParams.has("sort") || searchParams.has("page")));
  return { listing: true, heavy };
}

/** STOREFRONT_ADMISSION=off turns admission off with a restart, no new build; read per request. */
export function admissionEnabled(): boolean {
  return process.env.STOREFRONT_ADMISSION !== "off";
}

/** Share of a lane's queue cap that may fill before requests are refused (STOREFRONT_ADMISSION_QUEUE_PERCENT, default 50). */
export function admissionQueuePercent(): number {
  return Math.min(setting("STOREFRONT_ADMISSION_QUEUE_PERCENT") ?? defaultQueuePercent, 100);
}

function saturated(lane: LaneLoad, percent: number, wait: number): boolean {
  // No limit or an unbounded queue: the gate never sheds this lane, so there is nothing to protect.
  if (lane.limit === 0 || lane.cap === 0) return false;
  if (wait === 0) return lane.running >= lane.limit;
  return lane.running + lane.queued >= lane.limit + Math.floor(lane.cap * percent / 100);
}

/** The first lane the request maps to that is saturated (heavy first), or null to admit. Unknown gate state admits. */
export function saturatedLane(lanes: AdmissionLanes, load: GateLoad | null, percent = admissionQueuePercent()): LaneName | null {
  if (!load) return null;
  const wait = waitMs();
  if (lanes.heavy && saturated(load.heavy, percent, wait)) return "heavy";
  return saturated(load.listing, percent, wait) ? "listing" : null;
}

/** The gate's queue wait in whole seconds, between 5 and 30: about when a slot has freed up. */
export function retryAfterSeconds(): number {
  return Math.min(Math.max(Math.ceil(waitMs() / 1000), minRetryAfter), maxRetryAfter);
}

/** A small static Turkish page (no script) that reloads itself; HEAD gets the headers only. */
export function refusalResponse(method: string): Response {
  const seconds = String(Math.trunc(retryAfterSeconds()));
  // Refusals are GET/HEAD only, so a reload of the same URL (href="") is safe.
  const body = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="${seconds}"><title>Site şu anda çok yoğun</title></head><body><h1>Site şu anda çok yoğun</h1><p>Sayfa yaklaşık ${seconds} saniye içinde kendiliğinden yenilenecek.</p><p><a href="">Sayfayı şimdi yenile</a></p><p><a href="/">Ana sayfaya dön</a></p></body></html>`;
  return new Response(method === "HEAD" ? null : body, {
    status: 503,
    headers: { "Cache-Control": "no-store", "Content-Type": "text/html; charset=utf-8", "Retry-After": seconds },
  });
}
