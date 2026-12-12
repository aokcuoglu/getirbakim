import { legalDocument, legalLinks } from "@/content/legal";
import { guidePath, guides, guidesPath } from "@/content/guides";
import { listingIndexable } from "./indexing";
import { catalogPath, makesPath } from "./paths";

// The sitemap is an index (/sitemap.xml) of fixed files (/sitemaps/<file>, #634). Products are split by the first
// byte of their id: ids are random uuids (gen_random_uuid), so every file holds about the same share without a count.
// 64 files keep each well under the 50,000-URL limit (~12,000 URLs today; 45,000 is reached at ~2.9M products).
// Only the "priority" tier is listed (#1938): products a supplier has in stock that also carry enrichment. The "rest" tier
// (every other indexable product) stays indexable and reachable by links; it is just not offered to crawlers here, so
// their budget goes to pages that can sell. The rest files exist as a name scheme (products-rest-NN.xml) but are unlisted.
export const sitemapUrlLimit = 45_000;
// The sitemap data cache goes stale after `sitemapRevalidateSeconds` and is evicted at twice that (cache-handler.mjs TTL).
// A warm request on a fresh entry refreshes nothing; a read of a stale entry returns the old data and revalidates in
// the background. So the warm-up (sitemap-warmup.ts, #778) must come at least once between "stale" and "evicted":
// interval < TTL - revalidate. With the 3 h default the data is at most about 9 h old when a crawler asks.
export const sitemapRevalidateSeconds = 21_600;
export const sitemapTtlSeconds = 2 * sitemapRevalidateSeconds;
export const sitemapMaxWarmIntervalMs = (sitemapTtlSeconds - sitemapRevalidateSeconds) * 1000;
export const sitemapWarmIntervalMs = sitemapRevalidateSeconds * 1000 / 2;
export const productChunks = 64;
// model-categories is split into fixed parts by a hash of each path (#1774): one file held 28,000 URLs and grows with the catalog.
export const modelCategoryChunks = 4;

/** The part (0 … chunks-1) a path belongs to: FNV-1a 32-bit over its UTF-16 code units, stable across runs and deploys. */
export function pathChunk(path: string, chunks: number) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < path.length; index++) hash = Math.imul(hash ^ path.charCodeAt(index), 0x01000193) >>> 0;
  return hash % chunks;
}

const bytesPerChunk = 256 / productChunks;
const hexByte = (value: number) => value.toString(16).padStart(2, "0");

/** Inclusive uuid range of product file `index` (0 … productChunks-1). */
export function productChunkRange(index: number) {
  const first = hexByte(index * bytesPerChunk), last = hexByte(index * bytesPerChunk + bytesPerChunk - 1);
  return { from: `${first}000000-0000-0000-0000-000000000000`, to: `${last}ffffff-ffff-ffff-ffff-ffffffffffff` };
}

const modelCategoryFile = (index: number) => `model-categories-${index}.xml`;
export type ProductTier = "priority" | "rest";
/** The product tiers the sitemap index lists; the other tiers' files answer 404. */
export const listedProductTiers: readonly ProductTier[] = ["priority"];
const productFile = (tier: ProductTier, index: number) => `products-${tier === "rest" ? "rest-" : ""}${String(index).padStart(2, "0")}.xml`;

export function sitemapFiles() {
  return ["pages.xml", "categories.xml", "makes.xml", "manufacturers.xml", "models.xml", ...Array.from({ length: modelCategoryChunks }, (_, index) => modelCategoryFile(index)), "make-categories.xml",
    ...listedProductTiers.flatMap(tier => Array.from({ length: productChunks }, (_, index) => productFile(tier, index)))];
}

export type SitemapFile = { kind: "pages" | "categories" | "makes" | "manufacturers" | "models" | "makeCategories" } | { kind: "modelCategories"; index: number } | { kind: "products"; tier: ProductTier; index: number };

export function parseSitemapFile(file: string): SitemapFile | null {
  if (file === "pages.xml") return { kind: "pages" };
  if (file === "categories.xml") return { kind: "categories" };
  if (file === "makes.xml") return { kind: "makes" };
  if (file === "manufacturers.xml") return { kind: "manufacturers" };
  // Vehicle model pages and model × category pages with enough products to be indexed (#673).
  if (file === "models.xml") return { kind: "models" };
  const category = /^model-categories-(\d)\.xml$/.exec(file);
  if (category && Number(category[1]) < modelCategoryChunks) return { kind: "modelCategories", index: Number(category[1]) };
  if (file === "make-categories.xml") return { kind: "makeCategories" };
  const match = /^products-(rest-)?(\d{2})\.xml$/.exec(file);
  if (!match) return null;
  const tier: ProductTier = match[1] ? "rest" : "priority", index = Number(match[2]);
  return index < productChunks && listedProductTiers.includes(tier) ? { kind: "products", tier, index } : null;
}

/** Staging is never indexed (robots.txt disallows it too); its sitemap files stay empty. */
export const sitemapEnabled = () => process.env.APP_ENV !== "staging";

/** The categories holding products (`direct`) and every ancestor of those, in the order of `nodes`. */
export function withAncestors<T extends { id: number; path: number[] }>(nodes: T[], direct: Iterable<number>): T[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const listed = new Set<number>();
  for (const id of direct) for (const ancestor of byId.get(id)?.path ?? []) listed.add(ancestor);
  return nodes.filter(node => listed.has(node.id));
}

export type SitemapEntry = { url: string; lastModified?: string };

export const escapeXml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char] ?? char);

/** `file` only names the file in the log: an overfull file is cut to the limit (crawlers reject more than 50,000 URLs) and logged. */
export function renderUrlset(entries: SitemapEntry[], file = "sitemap file") {
  if (entries.length > sitemapUrlLimit) console.error(`${file} holds ${entries.length} URLs; only the first ${sitemapUrlLimit} are listed.`);
  const urls = entries.slice(0, sitemapUrlLimit).map(entry =>
    `<url><loc>${escapeXml(entry.url)}</loc>${entry.lastModified ? `<lastmod>${escapeXml(entry.lastModified)}</lastmod>` : ""}</url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

export function renderSitemapIndex(urls: string[]) {
  const files = urls.map(url => `<sitemap><loc>${escapeXml(url)}</loc></sitemap>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.join("\n")}\n</sitemapindex>\n`;
}

/** Fixed store pages; legal pages carry the date their text last changed. */
export const staticPaths: { path: string; lastModified?: string }[] = [
  ...["", catalogPath, "/bakim-robotu", "/motor-yagi-rehberi", makesPath, "/servisler", "/bilgi/hakkimizda", "/bilgi/uyumluluk", "/bilgi/yardim", guidesPath].map(path => ({ path })),
  ...guides.map(guide => ({ path: guidePath(guide.slug), lastModified: guide.updated })),
  ...legalLinks.map(page => ({ path: `/${page.slug}`, lastModified: legalDocument(page.slug)?.updatedAt })),
];

export const xmlHeaders = { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" };

/** Category slugs that belong in categories.xml: the root "Yedek parçalar" is noindex and stays out (#1222). */
export const sitemapCategorySlugs = (slugs: string[]) => slugs.filter(slug => listingIndexable({ category: slug }, 0));
