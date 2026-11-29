import "server-only";
import { headers } from "next/headers";
import { LISTING_KEY_HEADER, markWarm } from "@/lib/listing-warm";

/**
 * Marks the document's listing key warm (src/lib/listing-warm.ts) once its data loaded without throwing: the proxy computed
 * the key and put it on the request. Call it after the loads, so a shed or failed read leaves the key cold. A request the
 * proxy skipped (RSC, prefetch) carries a client value at most; marking it only admits that key to the gate, never past it.
 */
export async function markListingWarm(): Promise<void> {
  const key = (await headers()).get(LISTING_KEY_HEADER);
  if (key) markWarm(key);
}
