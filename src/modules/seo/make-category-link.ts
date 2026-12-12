import { listingPath, makePath } from "./paths";

/**
 * Where a "Popüler araç markaları" chip on a category page points (#1938): the make × category page (/kategori/<category>/<make>)
 * when that page is indexed (its address is in the make-categories sitemap, `indexable`), otherwise the make page as before.
 * `indexable` is null when the sitemap's address list could not be read in time: every chip then keeps the make page.
 */
export function popularMakeHref(makeSlug: string, categorySlug: string | undefined, indexable: ReadonlySet<string> | null) {
  if (!categorySlug || !indexable) return makePath(makeSlug);
  const path = listingPath({ makeSlug, categorySlug });
  return indexable.has(path) ? path : makePath(makeSlug);
}
