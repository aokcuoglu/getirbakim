import { z } from "zod";
import { isCrawlerUserAgent } from "@/lib/crawler-user-agent";
import { sameOriginRequest } from "@/lib/same-origin";

const body = z.object({ q: z.string().trim().min(1).max(120), mode: z.enum(["all", "code"]) });
export type SearchClickRecord = z.infer<typeof body>;

/**
 * Decides POST /api/search/click (#1866): 403 for a foreign or missing origin, 400 for a bad body, else 204 with the
 * click to count, or null when a crawler sent it.
 */
export function searchClickRequest(
  input: { origin: string | null; hosts: string[]; siteOrigin: string; userAgent: string | null; body: unknown },
): { status: 204; record: SearchClickRecord | null } | { status: 400 | 403 } {
  if (!sameOriginRequest(input)) return { status: 403 };
  const parsed = body.safeParse(input.body);
  if (!parsed.success) return { status: 400 };
  return { status: 204, record: isCrawlerUserAgent(input.userAgent) ? null : parsed.data };
}
