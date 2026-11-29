import { notFound, permanentRedirect } from "next/navigation";
import type { SearchParams } from "@/lib/search-params";
import { markListingWarm } from "@/lib/listing-warm-render";
import { movedModelPath } from "@/modules/store/vehicle-model-redirects";
import { findListing, type LoadedListing } from "@/modules/store/listing-load";

export type { LoadedListing };
export { listingMetadata } from "./listing-metadata";

export async function loadListing(input: { category?: string; make?: string; model?: string; search: SearchParams }): Promise<LoadedListing> {
  // An empty combination's count was read (and cached) without throwing, so a repeat is cheap too; an unknown slug read nothing.
  const listing = await findListing(input, markListingWarm);
  if (listing) return listing;
  // A model address a catalog import moved answers 308 to its successor (the query string is dropped; #1519).
  const moved = movedModelPath(input);
  if (moved) permanentRedirect(moved);
  notFound();
}
