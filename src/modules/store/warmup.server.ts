import "server-only";
import { whileWarming } from "./listing-wait";
import { warmListedCategoryModels } from "./catalog";
import { listingCacheEnabled } from "./listing-cache-store";
import { loadStoreCategories } from "./categories";
import { categoryModelWarmList } from "./generation-pick";
import { buildManufacturerDirectory, manufacturerWarmSlugs } from "./manufacturers";
import { manufacturerRows } from "./manufacturers.server";
import { popularVehicleMakes, vehicleBrandSlug } from "./vehicle-catalog";
import { catalogPath, makePath, makesPath, manufacturerPath } from "@/modules/seo/paths";

/**
 * Requests the most visited storefront pages once when a server starts (#448). Make lists, category ids,
 * counts and the home picks live in per-process caches (staleCache); without this the first visitors of a
 * new container computed them: 4-5 s for a catalog or make page, up to 20 s for Volkswagen. The plain listings'
 * counts, page ids and facets now come from the shared storefront_listing_cache table when another process stored them
 * (#957), so the warm-up mostly loads what that level does not keep. A visitor who arrives during the warm-up shares the
 * pending cache entry instead of starting the same query again. The largest manufacturer pages come last (#771): each
 * scans every row of its brand, and once loaded an epoch bump serves their earlier value while they reload.
 * The pages are requested over HTTP from this same process, and the listing caches wait for every reload meanwhile
 * (whileWarming): with the 250 ms bound each request would return before its scans end, and the next ones would pile up
 * on the database pool. The health check does not wait for it: the load balancer would mark a slow-starting task unhealthy, and since #1471 it
 * has its own database connection, so a busy pool cannot fail it either.
 * The make × category pages' generation lists (#1725) are not requested over HTTP: a page renders a whole listing and
 * returns after its 1.5 s budget, before the 2-4.5 s category read ends, and a timed-out warm-up must not leave the
 * route bundle's cache with the empty fallback. warmCategoryModels loads the generation-pick and top-level categories
 * directly instead, in turn: a cold category costs one heavy-lane statement, plus the engine-oil id read first for a
 * category whose subtree holds the oil category (an unbounded cold scan whose result this load does not use). The loop is
 * sequential only for cold or non-adoptable rows: a stored row 10-60 minutes old is adopted at once and refreshes in the
 * background on the background cap. The categories load before the page workers start, still inside whileWarming:
 * beside them each statement passed its 8 s limit on the small dev DB (QA: 7 of 21 categories loaded in 92 s, a restart
 * no faster, the pages' own warm-up 1165 s with manufacturer reads timing out at 30 s) and nothing was stored. Without the shared listing cache nothing would reach visitors, so it does not run.
 * Instrumentation is bundled apart from the route handlers,
 * so this fills its own copy's memory and writes the storefront_listing_cache row, which a visitor's first read in the
 * route bundle adopts. A second task of a rolling deploy adopts the fresh row and only does primary key reads.
 */
export function warmStorefront(origin: string, options: { concurrency?: number; timeoutMs?: number } = {}) {
  return whileWarming(() => warmPages(origin, options));
}

async function warmPages(origin: string, options: { concurrency?: number; timeoutMs?: number }) {
  const { concurrency = 2, timeoutMs = 60_000 } = options;
  const started = Date.now();
  const get = (path: string) => fetch(origin + path, {
    headers: { "user-agent": "getirbakim-warmup" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store",
  });
  if (!(await serverReady(get))) {
    console.error("Storefront warm-up skipped: the server did not answer /api/health");
    return;
  }
  // The catalog page lists the main categories; a failed read leaves only the fixed pages.
  const catalog = await get(catalogPath).then(response => response.ok ? response.text() : "").catch(() => "");
  const categories = [...new Set([...catalog.matchAll(/href="(\/kategori\/[^"?/]+)"/g)].map(match => match[1]))];
  // The largest manufacturers by the directory's own rows; a failed read leaves the pages above.
  const manufacturers = await manufacturerRows()
    .then(rows => manufacturerWarmSlugs(rows, buildManufacturerDirectory(rows)).map(manufacturerPath))
    .catch(() => [] as string[]);
  const paths = ["/", makesPath, ...popularVehicleMakes.map(name => makePath(vehicleBrandSlug(name))), ...categories, ...manufacturers];
  let next = 0, failed = 0;
  const worker = async () => {
    while (next < paths.length) {
      const path = paths[next++];
      try {
        const response = await get(path);
        await response.arrayBuffer();
        if (!response.ok) failed++;
      } catch { failed++; }
    }
  };
  // The categories go first, on a quiet pool: run beside the page workers, each statement passed its 8 s limit on dev.
  await warmCategoryModels().catch(error => console.error("Storefront warm-up: category models failed", error));
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  console.log(`Storefront warm-up: ${paths.length + 1} pages in ${Math.round((Date.now() - started) / 1000)} s, ${failed} failed`);
}

/** Loads the listed model ids of the warm list's categories one after another; stops once past the deadline. Runs inside whileWarming (warmPages). */
async function warmCategoryModels(deadlineMs = 90_000) {
  if (!listingCacheEnabled()) return;
  const started = Date.now();
  const all = await loadStoreCategories();
  const list = categoryModelWarmList(all);
  let failed = 0, skipped = 0;
  const loaded: number[] = [], timedOut: number[] = [], empty: number[] = [];
  for (const category of list) {
    if (Date.now() - started > deadlineMs) { skipped++; continue; }
    try {
      const { count, ran } = await warmListedCategoryModels(category, all);
      if (count > 0) loaded.push(category.id);
      else (ran ? empty : timedOut).push(category.id);
    } catch { failed++; }
  }
  const ids = (list: number[]) => list.length ? ` (${list.join(", ")})` : "";
  console.log(`Storefront warm-up: category models ${loaded.length}/${list.length}${ids(loaded)} in ${Math.round((Date.now() - started) / 1000)} s, ${failed} failed, ${timedOut.length} not loaded here (timed out, shed or adopted empty)${ids(timedOut)}, ${empty.length} empty${ids(empty)}, ${skipped} skipped`);
}

/** Waits until the server answers its health check (register() runs before it listens). */
async function serverReady(get: (path: string) => Promise<Response>, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try { if ((await get("/api/health")).ok) return true; } catch {}
    await new Promise(resolve => setTimeout(resolve, 1_000));
  }
  return false;
}
