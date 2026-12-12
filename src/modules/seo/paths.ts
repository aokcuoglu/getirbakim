// The storefront's one source of public listing addresses (#638). Pure: client components import it too.
//   /katalog                         all products and search
//   /arac-markalari                  vehicle makes
//   /yedek-parca/<make>              a make's parts
//   /yedek-parca/<make>/<model>      a vehicle model's parts (#639; model slugs: vehicle-model-groups.ts)
//   /yedek-parca/<make>/<model>/<category>  a vehicle model's parts in a category (#673, moved here by #1936)
//   /kategori/<category>             a category
//   /kategori/<category>/<make>      a category for a make
//   (the old /kategori/<category>/<make>/<model> answers a 301, see legacy-redirects.ts)
//   /marka/<manufacturer>            a manufacturer's (master brand's) products (#660; slugs: manufacturer-path.ts)
// The crawler rule `/yedek-parca/*?*<param>=` (crawlers.ts) already covers the model pages' query strings.

/** Public listing routes whose query strings the crawler policy narrows (see crawlers.ts). */
export const listingPaths = ["/katalog", "/yedek-parca/", "/kategori/", "/marka/"] as const;

/** The pre-#638 addresses that src/proxy.ts sends to the new ones (see legacy-redirects.ts). */
export const legacyListingPaths = ["/automakers", "/car-parts/"] as const;

/** Category, make and model slugs: the pattern parseCatalogQuery accepts. */
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const catalogPath = "/katalog";
export const makesPath = "/arac-markalari";

export const makePath = (slug: string) => `/yedek-parca/${slug}`;
export const modelPath = (makeSlug: string, modelSlug: string) => `${makePath(makeSlug)}/${modelSlug}`;
export const categoryPath = (slug: string) => `/kategori/${slug}`;
export const manufacturerPath = (slug: string) => `/marka/${slug}`;

export function absoluteUrl(site: string, path: string) {
  return `${site}${path}`;
}

/**
 * A listing: the catalog, a vehicle make's or model's page, optionally narrowed to a category. A model counts only
 * with its make. A manufacturer page has no category or vehicle in its path: it ignores them.
 */
export function listingPath({ makeSlug, modelSlug, categorySlug, manufacturerSlug }: { makeSlug?: string; modelSlug?: string; categorySlug?: string; manufacturerSlug?: string } = {}) {
  if (manufacturerSlug) return manufacturerPath(manufacturerSlug);
  if (makeSlug && modelSlug && categorySlug) return `${modelPath(makeSlug, modelSlug)}/${categorySlug}`;
  if (categorySlug) return makeSlug ? `${categoryPath(categorySlug)}/${makeSlug}` : categoryPath(categorySlug);
  if (makeSlug) return modelSlug ? modelPath(makeSlug, modelSlug) : makePath(makeSlug);
  return catalogPath;
}

/** The slugs a listing pathname carries (trailing slash allowed), or null when it is not a category or vehicle listing. */
export function listingPathParts(pathname: string): { category?: string; make?: string; model?: string } | null {
  const segments = pathname.split("/").filter(Boolean);
  const [root, ...rest] = segments;
  if (!rest.every((segment) => slugPattern.test(segment))) return null;
  if (root === "kategori" && rest.length >= 1 && rest.length <= 2) return { category: rest[0], make: rest[1] };
  if (root === "yedek-parca" && rest.length >= 1 && rest.length <= 3) return { make: rest[0], model: rest[1], category: rest[2] };
  return null;
}

type ListingQuery = { make?: string; model?: string; category?: string; manufacturer?: string } & Record<string, string | undefined>;

/**
 * A listing's address with its filters: the make, model, category and manufacturer go into the path, every other value
 * into the query string. A page number is dropped unless `updates` sets one, so a changed filter starts on page 1; page "1"
 * is dropped too, as page 1 is the canonical address without a page parameter.
 */
export function listingUrl(query: ListingQuery, updates: ListingQuery = {}) {
  const { make, model, category, manufacturer, ...rest } = { ...query, page: undefined, ...updates };
  if (rest.page === "1") delete rest.page;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(rest)) if (value) search.set(key, value);
  const path = listingPath({ makeSlug: make, modelSlug: model, categorySlug: category, manufacturerSlug: manufacturer });
  return search.size ? `${path}?${search}` : path;
}

/** The catalog search; `searchBy: "code"` limits it to product and OEM numbers. */
export function searchPath({ q, searchBy }: { q: string; searchBy?: "code" }) {
  return `${catalogPath}?${new URLSearchParams(searchBy ? { q, searchBy } : { q })}`;
}
