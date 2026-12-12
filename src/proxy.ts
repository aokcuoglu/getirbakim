import { NextResponse, type NextRequest } from "next/server";
import { CSP_REPORT_ONLY_HEADER, REPORTING_ENDPOINTS, cspReportOnly, cspReportOnlyEnabled, newNonce } from "@/lib/csp";
import { HOME_CACHE_CONTROL, PERSONAL_COOKIES, anonymousHome } from "@/lib/edge-cache";
import { admissionEnabled, admissionLanes, refusalResponse, saturatedLane, type AdmissionLanes } from "@/lib/load-admission";
import { LISTING_KEY_HEADER, isWarm, listingKey, listingKeyHeaderValue } from "@/lib/listing-warm";
import { countRefusal, gateLoad, noteProxyRequest } from "@/lib/load-gate-state";
import { RETURN_TO_HEADER } from "@/modules/auth/return-to";
import { SESSION_COOKIE, SESSION_SEEN_COOKIE, sessionCookieDue, sessionCookieOptions } from "@/modules/auth/session-cookie";
import { legacyGone, legacyGoneBody } from "@/modules/seo/legacy-gone";
import { legacyRedirect } from "@/modules/seo/legacy-redirects";

// /yonetim: lets requireService() send an expired session back to the page it was on after login.
// Signed in: the session cookie slides with requests (server actions are POSTs to the page and pass here too), but at most
// every SESSION_REFRESH_SECONDS: a Set-Cookie on an action response marks the page revalidated and re-renders it (#716).
// The cookie outlives the database expiry that currentAccount() extends; a dead token kept alive here stays rejected there.
// Old listing addresses (/automakers, /car-parts/<make>, /katalog?category=, /kategori/<c>/<make>/<model> #1936) move with one 301 (#638). Next needs an
// absolute URL here and sends it on relative (same host), so a CDN or load balancer in front keeps its own host.
// Publicly cached GETs (category tree, category and product images, a product's fitment list #966 and reference list
// #1211, the product feed) never carry a session cookie: a shared cache would keep the Set-Cookie with the body and hand
// one visitor's session to the next (#642). The matcher skips them; the check here keeps it that way if the matcher
// changes.
// The cookie-less home page is publicly cacheable too (#1349, src/lib/edge-cache.ts): Next keeps a Cache-Control the
// proxy set on a dynamic page (it adds its own private, no-store only when there is none), and the branch returns before
// the session slide, so it never carries a Set-Cookie. No Vary: Cookie: the app-page runtime replaces Vary with its own
// list (next/dist/build/templates/app-page-runtime.js:482-483), so the cookies split the edge cache only through the
// CloudFront key, and the header has no stale-while-revalidate a browser could reuse an anonymous copy with.
// No nonce can be shared, so it gets the Report-Only policy without script-src. Next hands the proxy's response headers
// to the render as request headers too, so StoreTags reads this nonce-free policy and the Plausible tag (#1290) renders
// without a nonce, the same for every visitor.
// The render gets the request without its cookie header, so it cannot depend on a cookie or answer one with a
// Set-Cookie (Next clears an invalid __prerender_bypass / __next_preview_data that way), and without a client's own CSP
// header: Next takes its script nonce from one (app-render), and that nonce would be cached for everyone.
// RSC requests and prefetches for "/" without gb_session never run the proxy (matcher), so they keep private, no-store.
// Admission (#1485, src/lib/load-admission.ts): a listing document (category, make, model, manufacturer pages, /katalog
// with a query) whose gate lane already holds limit + a share of its queue cap (STOREFRONT_ADMISSION_QUEUE_PERCENT) of
// statements gets a 503 + Retry-After here, before a render starts. Only GET/HEAD documents of visitors without a
// personal cookie are refused: a signed-in, garage, cart or consenting visitor is always admitted. RSC requests and
// prefetches never get here (the document matcher skips them), so client navigation and prefetch keep their path.
// STOREFRONT_ADMISSION=off disables it (restart, no new build). The proxy shares the gate state through globalThis.
const publicCachedPath = /^\/(?:api\/(?:categories|category-media|product-media|product-fitments|product-references)|feeds|stats)(?:\/|$)/;
const strippedHomeHeaders = ["cookie", "content-security-policy", "content-security-policy-report-only"];
function cachedHome(request: NextRequest) {
 const headers = new Headers(request.headers);
 for (const name of strippedHomeHeaders) headers.delete(name);
 const response = NextResponse.next({ request: { headers } });
 response.headers.set("Cache-Control", HOME_CACHE_CONTROL);
 if (cspReportOnlyEnabled()) {
  response.headers.set(CSP_REPORT_ONLY_HEADER, cspReportOnly({ nonce: null, dev: process.env.NODE_ENV === "development" }));
  response.headers.set("Reporting-Endpoints", REPORTING_ENDPOINTS);
 }
 return response;
}
// The Report-Only CSP (#1291, src/lib/csp.ts) goes on document requests only: server actions and API routes render no
// HTML, so they need no nonce. RSC requests are left out by the matcher: Next strips the rsc header (and _rsc) before
// the proxy sees the request. A signed-in RSC request still runs the proxy for the cookie and gets the (ignored)
// header. CSP_REPORT_ONLY=off turns it off with a restart, no new build.
// Admission skips a listing whose data a render loaded within the last 10 minutes (src/lib/listing-warm.ts): the key is
// computed here from the URL (only the parameters a listing reads) and handed to the render in LISTING_KEY_HEADER with a
// per-process token; the header is always overwritten or deleted here, and the render ignores a value without the token
// (requests this proxy skips, RSC and prefetch, carry the client's own). The render marks the key once its data loaded.
function refused(request: NextRequest, lanes: AdmissionLanes | null, key: string | null) {
 if (!admissionEnabled() || (request.method !== "GET" && request.method !== "HEAD") || request.headers.has("next-action")) return null;
 if (PERSONAL_COOKIES.some((name) => request.cookies.has(name))) return null;
 const lane = lanes && saturatedLane(lanes, gateLoad());
 if (!lane || (key && isWarm(key))) return null;
 countRefusal(lane);
 return refusalResponse(request.method);
}
function cspNonceWanted(request: NextRequest) {
 return cspReportOnlyEnabled() && !request.nextUrl.pathname.startsWith("/api/") && !request.headers.has("next-action");
}
export function proxy(request: NextRequest) {
 noteProxyRequest(request.signal); // #1486 step 0: does a viewer disconnect reach the proxy as an abort? Counted only, nothing is cancelled.
 if (publicCachedPath.test(request.nextUrl.pathname)) return NextResponse.next();
 // Old-site addresses (/tr/..., /en/..., /part/<id>, #1939) are gone for good: 410, never indexed.
 if (legacyGone(request.nextUrl.pathname)) {
  return new NextResponse(request.method === "HEAD" ? null : legacyGoneBody, {
   status: 410,
   headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600", "X-Robots-Tag": "noindex" },
  });
 }
 const target = legacyRedirect(request.nextUrl.pathname, request.nextUrl.searchParams);
 if (target) return NextResponse.redirect(new URL(target, request.url), 301);
 if (anonymousHome(request)) return cachedHome(request);
 const { pathname, searchParams } = request.nextUrl;
 const lanes = admissionLanes(pathname, searchParams);
 const key = lanes ? listingKey(pathname, searchParams) : null;
 const refusal = refused(request, lanes, key);
 if (refusal) return refusal;
 const path = request.nextUrl.pathname;
 const workspace = path === "/yonetim" || path.startsWith("/yonetim/");
 const nonce = cspNonceWanted(request) ? newNonce() : null;
 const policy = nonce ? cspReportOnly({ nonce, dev: process.env.NODE_ENV === "development" }) : null;
 let response: NextResponse;
 if (workspace || policy || key || request.headers.has(LISTING_KEY_HEADER)) {
  const headers = new Headers(request.headers);
  if (key) headers.set(LISTING_KEY_HEADER, listingKeyHeaderValue(key)); else headers.delete(LISTING_KEY_HEADER);
  if (workspace) {
   const url = request.nextUrl.clone();
   url.searchParams.delete("_rsc");
   headers.set(RETURN_TO_HEADER, url.pathname + url.search);
  }
  // Next reads the nonce for its own scripts from this request header (app-render getScriptNonceFromHeader).
  if (policy) headers.set(CSP_REPORT_ONLY_HEADER, policy);
  response = NextResponse.next({ request: { headers } });
  if (policy) {
   response.headers.set(CSP_REPORT_ONLY_HEADER, policy);
   response.headers.set("Reporting-Endpoints", REPORTING_ENDPOINTS);
  }
 } else response = NextResponse.next();
 const token = request.cookies.get(SESSION_COOKIE)?.value;
 const now = Math.floor(Date.now() / 1000);
 if (token && sessionCookieDue(request.cookies.get(SESSION_SEEN_COOKIE)?.value, now)) {
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  response.cookies.set(SESSION_SEEN_COOKIE, String(now), sessionCookieOptions());
 }
 return response;
}

export const config = {
 matcher: [
  "/yonetim", "/yonetim/:path*",
  // Constants only (Next reads them at build time); scripts/test-listing-paths.ts ties them to legacyListingPaths.
  { source: "/katalog", has: [{ type: "query", key: "category" }] }, "/automakers", "/car-parts/:path*", "/tr", "/tr/:path*", "/en", "/en/:path*", "/part/:path*", "/kategori/:category/:make/:model",
  // /katalog?brand=<label> moves to its manufacturer page /marka/<slug> (#660).
  { source: "/katalog", has: [{ type: "query", key: "brand" }] },
  // Every document without a session gets the Report-Only CSP (#1291; the cookie-less home without a nonce, #1349).
  // RSC requests, prefetches and assets skip the proxy; the edge-cached home relies on that for "/". So does a document
  // request with a non-empty _rsc: Next strips _rsc before the proxy, which would take "/?_rsc=x" for the bare "/" and mark
  // it public while the page embeds the visitor's value (#1349). A `missing` query condition only counts a non-empty
  // value, so "/?_rsc=" and "/?_rsc" still run the proxy and are public: accepted, their page embeds only the fixed
  // "?_rsc=" and the all-query-strings CloudFront key gives them their own entry.
  {
   source: "/((?!api/|_next/static|_next/image|feeds/|sitemaps/|stats/|favicon\\.ico|.*\\.(?:png|jpe?g|webp|avif|svg|ico|css|js|txt|xml|webmanifest|woff2?)$).*)",
   missing: [{ type: "header", key: "rsc" }, { type: "header", key: "next-router-prefetch" }, { type: "header", key: "purpose", value: "prefetch" }, { type: "query", key: "_rsc" }],
  },
  { source: "/((?!_next/static|_next/image|api/(?:categories|category-media|product-media|product-fitments|product-references)(?:/|$)|feeds/|stats/|favicon\\.ico|.*\\.(?:png|jpe?g|webp|avif|svg|ico|css|js|txt|xml|woff2?)$).*)", has: [{ type: "cookie", key: "gb_session" }] },
 ],
};
