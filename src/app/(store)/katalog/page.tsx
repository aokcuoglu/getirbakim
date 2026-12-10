import { redirect } from "next/navigation";
import { after } from "next/server";
import { type SearchParams } from "@/lib/search-params";
import { recordSearch, shopperSearchRequest } from "@/modules/search/analytics";
import { isPlainSearch, listingTotal } from "@/modules/store/catalog";
import { listingUrl } from "@/modules/seo/paths";
import { vehicleOnlySearch } from "@/modules/store/vehicle-only-search.server";
import { CatalogView } from "./catalog-view";
import { listingMetadata, loadListing } from "./listing-route";

// All products and search. A category or a make has its own path (/kategori, /yedek-parca); the old
// ?category= form is sent there by src/proxy.ts.
export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }) {
 return listingMetadata(await loadListing({ search: await searchParams }));
}
export default async function Catalog({ searchParams }: { searchParams: Promise<SearchParams> }) {
 const { query } = await loadListing({ search: await searchParams });
 // A search naming only a vehicle (#1873): one model leads to its page, several generations show a chooser above the results.
 const vehicleMatch = isPlainSearch(query) && query.searchBy !== "code" && !(Number(query.page) > 1) ? await vehicleOnlySearch(query.q!, "all") : null;
 if (vehicleMatch?.kind === "model" && vehicleMatch.redirect) {
  const make = vehicleMatch.make.slug, model = vehicleMatch.unit.slug;
  // Counted like a search that listed the model's products; request data is read before `after`.
  const shopper = await shopperSearchRequest();
  const total = shopper ? await listingTotal({ make, model }).catch(() => null) : null;
  // `engaged`: the redirect is the visitor's click on a result. A failed count records nothing rather than a false zero.
  if (total !== null) after(() => recordSearch({ query: query.q!, mode: "all", total, engaged: true }));
  redirect(listingUrl({ make, model, sort: query.sort }));
 }
 return <CatalogView params={query} vehicleMatch={vehicleMatch}/>;
}
