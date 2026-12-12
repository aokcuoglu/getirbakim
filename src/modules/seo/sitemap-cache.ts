import "server-only";
import { unstable_cache } from "next/cache";
import { sitemapRevalidateSeconds } from "./sitemap";
import { loadCategorySlugs, loadMakeSlugs, loadProductChunk } from "./sitemap.server";
import { loadManufacturerSlugs } from "./manufacturer-sitemap.server";
import { loadModelPaths, loadVehicleCategoryPaths } from "./sitemap-models.server";

// The product key carries a version: v2 rows had no tier split (#1938), v1 rows lacked the address (path); the args are the file index and tier.
// Sitemap data goes through Next's data cache, which cache-handler.mjs keeps in Valkey: one copy shared by every app
// task. unstable_cache stores `revalidate` on the entry value and the handler turns it into the Valkey TTL
// (twice the revalidate, 12 hours); after 6 hours the first request still gets the old data and Next refreshes it in the background
// (stale-while-revalidate). The project does not use Cache Components, where unstable_cache is the documented way to
// cache data. Kept apart from sitemap.server.ts so tests load the queries without the Next runtime.
// The model files take tens of seconds to build, so sitemap-warmup.ts refreshes them before the TTL (#778).
const options = { revalidate: sitemapRevalidateSeconds, tags: ["sitemap"] };

export const cachedProductChunk = unstable_cache(loadProductChunk, ["sitemap-products-v3"], options);
export const cachedCategorySlugs = unstable_cache(loadCategorySlugs, ["sitemap-categories-v2"], options);
export const cachedMakeSlugs = unstable_cache(loadMakeSlugs, ["sitemap-makes"], options);
export const cachedManufacturerSlugs = unstable_cache(loadManufacturerSlugs, ["sitemap-manufacturers"], options);
export const cachedModelPaths = unstable_cache(loadModelPaths, ["sitemap-models"], options);
// One statement builds the model × category and make × category addresses (#1857), so they share one cache entry: the five
// category files read it, and the warm-up's make-categories request is a cache hit after the model-categories ones.
const cachedVehicleCategoryPaths = unstable_cache(loadVehicleCategoryPaths, ["sitemap-vehicle-categories-v2"], options);
export const cachedModelCategoryPaths = async () => (await cachedVehicleCategoryPaths()).model;
export const cachedMakeCategoryPaths = async () => (await cachedVehicleCategoryPaths()).make;
