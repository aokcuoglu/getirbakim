import { after } from "next/server";
import { headers } from "next/headers";
import { cappedText } from "@/lib/capped-body";
import { clientEvidence } from "@/lib/client-address";
import { createRateLimiter } from "@/lib/rate-limit";
import { sameOriginRequest } from "@/lib/same-origin";
import { siteUrl } from "@/lib/site";
import { recordSearchClick } from "@/modules/search/analytics";
import { searchClickRequest } from "@/modules/search/click-request";

// A product opened from search results (#1866, src/components/search-click-beacon.tsx). Only an aggregate count per
// query is written: no cookies, session or identifier, and the query is never logged. The address only keys the
// per-client budget in memory; a client over its budget still gets 204, its click is just not counted.
const maxBytes = 1024;
const limiters = { address: createRateLimiter(20, 60_000), global: createRateLimiter(300, 60_000) };
const reply = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const requestHeaders = await headers();
  const site = {
    origin: request.headers.get("origin"),
    hosts: [requestHeaders.get("x-forwarded-host"), requestHeaders.get("host")].filter((host): host is string => Boolean(host)),
    siteOrigin: new URL(siteUrl).origin,
  };
  // Origin and the per-client budget are checked before the body is read; the body is read with a hard byte cap.
  if (!sameOriginRequest(site)) return reply(403);
  if (!limiters.address(clientEvidence(request.headers).ip ?? "unknown").allowed) return reply(204);
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return reply(400);
  let text: string | null;
  try { text = await cappedText(request, maxBytes); } catch { text = null; }
  if (text === null) return reply(400);
  // sendBeacon posts the JSON as text/plain, so the body is parsed by hand.
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { body = null; }
  const result = searchClickRequest({ ...site, userAgent: request.headers.get("user-agent"), body });
  if (result.status !== 204) return reply(result.status);
  const { record } = result;
  if (!record || !limiters.global("all").allowed) return reply(204);
  after(() => recordSearchClick({ query: record.q, mode: record.mode }));
  return reply(204);
}
