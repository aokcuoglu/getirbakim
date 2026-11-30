import { normalizeSearchText } from "../search/query";

export type PassPace = {
  finished_24h: number; active_windows_24h: number; linked_products: number; fallback_pending_found_24h: number;
  interval_ms: number | null; challenge_since: Date | null; blocked: boolean | null;
};
/** Trodo's products per active hour, and the calendar days the pending queue needs at the last 24 hours' pace. Products
 *  spareto found in the pending queue left it too; the ones it could not find stay pending for Trodo, so only finds count. */
export function passForecast(pace: PassPace, pending: number) {
  const activeHours = pace.active_windows_24h / 6, cleared = pace.finished_24h + pace.fallback_pending_found_24h;
  return {
    activeHours, uptime: Math.min(1, activeHours / 24),
    perActiveHour: activeHours ? pace.finished_24h / activeHours : 0,
    daysLeft: cleared ? pending / cleared : null,
    daysLeftAlwaysOn: activeHours && pace.finished_24h ? pending / (pace.finished_24h / activeHours * 24 + pace.fallback_pending_found_24h) : null,
  };
}

export type SourceKey = "trodo" | "otoparcasan" | "spareto" | "parts2world";
export type SourceActivity = { source: SourceKey; searched: number; found: number; errors: number; last_hour: number; last: Date | null; last_outcome: string | null };
type SourceSummary = SourceActivity & { hitRate: number | null; state: "running" | "idle" | "empty" | "blocked" };
export const sourceHosts: Record<SourceKey, string> = { trodo: "www.trodo.com", otoparcasan: "otoparcasan.com", spareto: "spareto.com", parts2world: "www.parts2world.com" };
/** One row per source in a fixed order. A source runs when it finished a search in the last 15 minutes; Trodo is
 *  blocked when its host circuit is open, a fallback source when its last run stopped on a block answer. A source in
 *  `emptyQueue` (its latest run finished with no work, #1484) is "empty" instead of idle; running and blocked win. */
export function summarizeSources(activity: SourceActivity[], trodoBlocked: boolean, emptyQueue: ReadonlySet<SourceKey> = new Set(), now = Date.now()): SourceSummary[] {
  return (Object.keys(sourceHosts) as SourceKey[]).map(source => {
    const row = activity.find(a => a.source === source) ?? { source, searched: 0, found: 0, errors: 0, last_hour: 0, last: null, last_outcome: null };
    const blocked = source === "trodo" ? trodoBlocked : row.last_outcome === "blocked";
    const state = blocked ? "blocked" : row.last && now - row.last.getTime() < 15 * 60_000 ? "running" : emptyQueue.has(source) ? "empty" : "idle";
    return { ...row, hitRate: row.searched ? row.found / row.searched : null, state };
  });
}

/** Where a product's enrichment came from: a collecting source's host, an admin xlsx upload, or an unknown host. */
export type OriginKey = SourceKey | "upload" | "other";
export type OriginRow = { origin: OriginKey; products: number; images: number; oems: number; specs: number; vehicles: number };
const originOrder: OriginKey[] = ["parts2world", "spareto", "trodo", "otoparcasan", "upload", "other"];
/** One row per origin in a fixed order, zero-filled; "other" only shows when some product has it. */
export function summarizeOrigins(rows: OriginRow[]): OriginRow[] {
  return originOrder
    .map(origin => rows.find(row => row.origin === origin) ?? { origin, products: 0, images: 0, oems: 0, specs: 0, vehicles: 0 })
    .filter(row => row.origin !== "other" || row.products > 0);
}
export type BrandCoverage = { label: string; total: number; enriched: number };
export const coverageRatio = (row: BrandCoverage) => row.total ? row.enriched / row.total : 0;

export const brandSortKeys = ["label", "total", "enriched", "ratio"] as const;
type BrandSortKey = typeof brandSortKeys[number];

/** Search, sort and page the cached brand rows (#1505). Never mutates `rows`: staleCache holds that array. */
export function pickBrandCoverage(rows: BrandCoverage[], options: { q?: string; sort?: string; dir?: string; page?: string; pageSize: number }) {
  const needle = normalizeSearchText(options.q?.trim().slice(0, 80) || "");
  const q = needle ? options.q!.trim().slice(0, 80) : "";
  const sort: BrandSortKey | "" = (brandSortKeys as readonly string[]).includes(options.sort ?? "") ? options.sort as BrandSortKey : "";
  const dir = sort && options.dir === "desc" ? "desc" : "";
  const filtered = needle ? rows.filter(row => normalizeSearchText(row.label || "Markasız").includes(needle)) : rows;
  let ordered = filtered;
  if (sort) {
    const sign = dir === "desc" ? -1 : 1;
    const value = (row: BrandCoverage) => sort === "ratio" ? coverageRatio(row) : sort === "label" ? row.label || "Markasız" : row[sort];
    ordered = filtered.map((row, index) => ({ row, index })).sort((a, b) => {
      const x = value(a.row), y = value(b.row);
      const diff = typeof x === "string" && typeof y === "string" ? x.localeCompare(y, "tr") : Number(x) - Number(y);
      return diff * sign || a.index - b.index;
    }).map(item => item.row);
  }
  const total = ordered.length;
  const pages = Math.max(1, Math.ceil(total / options.pageSize));
  const requested = Number(options.page);
  const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(pages, requested)) : 1;
  const listed = ordered.slice((page - 1) * options.pageSize, page * options.pageSize);
  return { all: rows.length, total, page, pages, pageSize: options.pageSize, q, sort, dir, listed };
}

export type SourceRun = { queue: string; total: number; processed: number; errors: number; started_at: Date; finished_at: Date | null;
  outcome: "complete" | "blocked" | "stopped" | "failed" | null; last: Date | null };
/** Progress of a source's latest queue run (#403): a run is going while open and its last search is under 15 minutes
 *  old; the remaining products take hoursLeft at the last hour's pace. */
export function runProgress(run: SourceRun, perHour: number, now = Date.now()) {
  const processed = Math.min(run.processed, run.total), remaining = run.total - processed;
  const state = run.finished_at ? run.outcome ?? "stopped" : run.last && now - run.last.getTime() < 15 * 60_000 ? "running" : "quiet";
  return { processed, remaining, percent: run.total ? processed / run.total * 100 : 100, state,
    hoursLeft: state === "running" && perHour ? remaining / perHour : null };
}

export { partialGaps, completeWithImage, type PartialGap } from "../enrichment/partial-gaps";
