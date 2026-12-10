import "server-only";
// Callers check the admin session for reads and edits; the storefront records searches.
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { isCrawlerUserAgent } from "@/lib/crawler-user-agent";
import { normalizeSearchText, normalizeSynonym, searchTooShort } from "./query";
import type { SearchMode } from "./sql";

const retentionDays = 180;
/** The stored spelling of a query: the search_query_stats key. */
const storedQuery = (query: string) => normalizeSearchText(query.slice(0, 120)).slice(0, 120);

/** Whether the current request is a shopper's: crawlers and router prefetches are not counted as searches. */
export async function shopperSearchRequest() {
  const request = await headers();
  const prefetch = request.has("next-router-prefetch") || /prefetch/i.test(request.get("sec-purpose") ?? request.get("purpose") ?? "");
  return !isCrawlerUserAgent(request.get("user-agent")) && !prefetch;
}

/** Counts one storefront search (first result page, #822). Never throws: a failed count must not break the page. */
export async function recordSearch(input: {
  query: string; mode: SearchMode; total: number; correctedQuery?: string | null;
  /** typeNameFirstPage of the first page (#989); null when the query names no type. */
  typeNameFirstPage?: number | null;
  /**
   * The search led straight to a page (a vehicle-only redirect, #1873), so it can never get a result click: counted as
   * a clicked search (#1866), within the same cap as a click (only a search that found something).
   */
  engaged?: true;
}) {
  if (searchTooShort(input.query)) return;
  const query = storedQuery(input.query);
  const corrected = input.correctedQuery ? normalizeSearchText(input.correctedQuery).slice(0, 120) : null;
  try {
    await db.query(`INSERT INTO search_query_stats AS s (day,mode,query,searches,zero_results,last_total,corrected_query,last_type_name_first_page,clicked_searches)
      VALUES (current_date,$1,$2,1,$3,$4,$5,$6,$7)
      ON CONFLICT (day,mode,query) DO UPDATE SET searches=s.searches+1,zero_results=s.zero_results+EXCLUDED.zero_results,
       last_total=EXCLUDED.last_total,corrected_query=EXCLUDED.corrected_query,
       last_type_name_first_page=EXCLUDED.last_type_name_first_page,last_searched_at=now(),
       clicked_searches=CASE WHEN s.clicked_searches IS NULL THEN NULL
        ELSE LEAST(s.clicked_searches+EXCLUDED.clicked_searches, s.searches+1-s.zero_results-EXCLUDED.zero_results) END`,
      [input.mode, query, input.total === 0 ? 1 : 0, input.total, corrected, input.typeNameFirstPage ?? null, input.engaged && input.total > 0 ? 1 : 0]);
    // About one search in 200 trims old days; the primary key starts with the day.
    if (Math.random() < 0.005) await db.query("DELETE FROM search_query_stats WHERE day < current_date - $1::int", [retentionDays]);
  } catch (error) {
    console.error("Search stats: record failed", error instanceof Error ? error.message : error);
  }
}

/**
 * Counts a product opened from a search's results (#1866): one per search (the browser sends it once). Credits the
 * query's newest tracked row, today's else yesterday's (a search opened before midnight), and never beyond that row's
 * searches that found something: a full row is not spilled into another day. Rows recorded before the count
 * (clicked_searches NULL) stay untracked. The browser reports the click, so the figure is indicative, not verified.
 * Never throws; true when counted.
 */
export async function recordSearchClick(input: { query: string; mode: SearchMode }) {
  if (searchTooShort(input.query)) return false;
  try {
    const { rowCount } = await db.query(`UPDATE search_query_stats s SET clicked_searches = s.clicked_searches + 1
      WHERE (s.day, s.mode, s.query) = (SELECT day, mode, query FROM search_query_stats
        WHERE mode = $1 AND query = $2 AND day = ANY(ARRAY[current_date, current_date - 1])
         AND clicked_searches IS NOT NULL
        ORDER BY day DESC LIMIT 1)
       AND s.clicked_searches < s.searches - s.zero_results`, [input.mode, storedQuery(input.query)]);
    return (rowCount ?? 0) > 0;
  } catch (error) {
    console.error("Search stats: click failed", error instanceof Error ? error.message : error);
    return false;
  }
}

export type SearchStatsTab = "zero" | "top";
export const searchStatsPeriods = [7, 30, 90] as const;
export type SearchStatsPeriod = (typeof searchStatsPeriods)[number];
export type SearchStatRow = {
  query: string; mode: SearchMode; searches: number; zero_results: number; last_total: number;
  corrected_query: string | null; last_searched_at: Date;
  /** Of the latest search (#989); null when the query names no type. */
  type_name_first_page: number | null;
};
export const searchStatsLimit = 200;

/**
 * The most searched queries of the last `days` days. `zero`: only queries whose latest search still found nothing
 * (a query fixed meanwhile, by a synonym or new stock, drops out).
 */
export async function loadSearchStats(tab: SearchStatsTab, days: SearchStatsPeriod) {
  const { rows } = await db.query<SearchStatRow>(`
    SELECT query, mode, sum(searches)::int AS searches, sum(zero_results)::int AS zero_results,
      (array_agg(last_total ORDER BY last_searched_at DESC))[1] AS last_total,
      (array_agg(corrected_query ORDER BY last_searched_at DESC))[1] AS corrected_query,
      (array_agg(last_type_name_first_page ORDER BY last_searched_at DESC))[1] AS type_name_first_page,
      max(last_searched_at) AS last_searched_at
    FROM search_query_stats WHERE day > current_date - $1::int
    GROUP BY query, mode
    ${tab === "zero" ? "HAVING (array_agg(last_total ORDER BY last_searched_at DESC))[1] = 0" : ""}
    ORDER BY searches DESC, last_searched_at DESC LIMIT ${searchStatsLimit}`, [days]);
  return rows;
}

export type NoClickSearchRow = {
  query: string; mode: SearchMode;
  /** Tracked searches that found something, of which `clicked` opened a product and `unclicked` did not. */
  result_searches: number; clicked: number; unclicked: number; last_total: number; last_searched_at: Date;
};

/**
 * Queries of the last `days` days whose searches found products but opened none (#1866), most unclicked first. Only
 * rows counted since clicks are tracked; a query whose latest search finds nothing belongs to the zero-result list.
 */
export async function loadNoClickSearches(days: SearchStatsPeriod) {
  const { rows } = await db.query<NoClickSearchRow>(`
    SELECT query, mode, sum(searches - zero_results)::int AS result_searches, sum(clicked_searches)::int AS clicked,
      (sum(searches - zero_results) - sum(clicked_searches))::int AS unclicked,
      (array_agg(last_total ORDER BY last_searched_at DESC))[1] AS last_total, max(last_searched_at) AS last_searched_at
    FROM search_query_stats WHERE day > current_date - $1::int AND clicked_searches IS NOT NULL
    GROUP BY query, mode
    HAVING sum(searches - zero_results) - sum(clicked_searches) > 0 AND (array_agg(last_total ORDER BY last_searched_at DESC))[1] > 0
    ORDER BY unclicked DESC, result_searches DESC, last_searched_at DESC LIMIT ${searchStatsLimit}`, [days]);
  return rows;
}

/**
 * Totals of the period for the page header. `result_searches` and `clicked` cover only rows counted since clicks are
 * tracked (#1866), so their ratio is not diluted by older rows.
 */
export async function loadSearchTotals(days: SearchStatsPeriod) {
  const { rows } = await db.query<{ searches: number; zero_results: number; queries: number; result_searches: number; clicked: number }>(`
    SELECT COALESCE(sum(searches),0)::int AS searches, COALESCE(sum(zero_results),0)::int AS zero_results,
      count(DISTINCT (mode, query))::int AS queries,
      COALESCE(sum(searches - zero_results) FILTER (WHERE clicked_searches IS NOT NULL),0)::int AS result_searches,
      COALESCE(sum(clicked_searches),0)::int AS clicked
    FROM search_query_stats WHERE day > current_date - $1::int`, [days]);
  return rows[0];
}

export type CustomSynonymGroup = { id: string; words: string[]; created_at: Date; created_by_name: string | null };
export async function loadCustomSynonyms() {
  return (await db.query<CustomSynonymGroup>(`SELECT s.id::text, s.words, s.created_at, a.name AS created_by_name
    FROM search_synonyms s LEFT JOIN accounts a ON a.id = s.created_by ORDER BY s.created_at DESC`)).rows;
}

/** "Soğutma sıvısı, antifriz" → ["sogutma sivisi", "antifriz"]: distinct normalized spellings, at most four words each. */
export function parseSynonymInput(value: string) {
  return [...new Set(value.split(/[,;\n]+/).map(normalizeSynonym).filter(word => word.length >= 2))].slice(0, 12);
}

export async function addCustomSynonymGroup(words: string[], accountId: string) {
  await db.query("INSERT INTO search_synonyms (words, created_by) VALUES ($1::text[], $2)", [words, accountId]);
}
export async function deleteCustomSynonymGroup(id: string) {
  return ((await db.query("DELETE FROM search_synonyms WHERE id = $1::bigint", [id])).rowCount ?? 0) > 0;
}
