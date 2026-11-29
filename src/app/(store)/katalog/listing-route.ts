import { notFound } from "next/navigation";
import type { SearchParams } from "@/lib/search-params";
import { markListingWarm } from "@/lib/listing-warm-render";
import { findListing, type LoadedListing } from "@/modules/store/listing-load";

export type { LoadedListing };
export { listingMetadata } from "./listing-metadata";

export async function loadListing(input: { category?: string; make?: string; model?: string; search: SearchParams }): Promise<LoadedListing> {
  const listing = await findListing(input);
  if (listing) return listing;
  // An empty combination: its count was read (and cached) without throwing, so a repeat is cheap too.
  await markListingWarm();
  notFound();
}
