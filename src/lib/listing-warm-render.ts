import "server-only";
import { headers } from "next/headers";
import { LISTING_KEY_HEADER, listingKeyFromHeader, markWarm } from "@/lib/listing-warm";

/**
 * Marks the document's listing key warm (src/lib/listing-warm.ts) once its data loaded without throwing: the proxy computed
 * the key and put it on the request with a per-process token. Call it after the loads, so a shed or failed read leaves the
 * key cold. A request the proxy skipped (RSC, prefetch) can carry a client's header, but without the token it marks nothing.
 */
export async function markListingWarm(): Promise<void> {
  const key = listingKeyFromHeader((await headers()).get(LISTING_KEY_HEADER));
  if (key) markWarm(key);
}
