// Pure helpers of burst-cold.mjs (#1479): the cold listing URL product and the server-log parsing.

/** Unique values in first-seen order. */
const unique = (values) => [...new Set(values)];

/** Category slugs from `href="/kategori/<slug>"` links (no deeper path, no query). */
export const categorySlugs = (html) => unique([...html.matchAll(/href="\/kategori\/([^"/?#]+)"/g)].map((match) => match[1]));

/** Make slugs from `href="/yedek-parca/<make>"` links (one segment, no query). */
export const makeSlugs = (html) => unique([...html.matchAll(/href="\/yedek-parca\/([^"/?#]+)"/g)].map((match) => match[1]));

/** Deterministic PRNG (mulberry32) so the same inputs always give the same burst. */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A shuffled copy (Fisher-Yates), the same for the same `seed`. */
export function shuffle(items, seed = 1479) {
  const next = random(seed), copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * The first `count` of the shuffled `/kategori/<cat>/<make>` product; null when the product has fewer distinct URLs than that
 * (the burst would repeat URLs, which warm up and stop being cold).
 */
export function coldUrls(categories, makes, count, seed = 1479) {
  const all = unique(categories.flatMap((category) => makes.map((make) => `/kategori/${category}/${make}`)));
  return all.length < count ? null : shuffle(all, seed).slice(0, count);
}

const field = (line, pattern) => {
  const match = pattern.exec(line);
  return match ? match.slice(1).map(Number) : null;
};

/** The numbers of one `Memory:` line: pool open/idle/waiting, background r/q/d, foreground r/q/s; null where absent. */
export function parseMemoryLine(line) {
  const pool = field(line, /pool=(\d+)\/(\d+)\/(\d+)/), bg = field(line, /bg=(\d+)\/(\d+)\/(\d+)/), fg = field(line, /fg=(\d+)\/(\d+)\/(\d+)/);
  return { pool: pool && { total: pool[0], idle: pool[1], waiting: pool[2] }, bg, fg: fg && { running: fg[0], queued: fg[1], shed: fg[2] } };
}

/** What the log shows from `fromOffset` on: pool connect timeouts, the peak waiting clients, the peak foreground numbers, the last line. */
export function summarizeLog(text, fromOffset = 0) {
  const slice = text.slice(fromOffset), lines = slice.split("\n");
  const connectTimeouts = lines.filter((line) => line.includes("timeout exceeded when trying to connect")).length;
  let peakWaiting = 0, peakRunning = 0, peakQueued = 0, last = null;
  for (const line of lines) {
    if (!line.startsWith("Memory:")) continue;
    last = parseMemoryLine(line);
    if (last.pool) peakWaiting = Math.max(peakWaiting, last.pool.waiting);
    if (last.fg) {
      peakRunning = Math.max(peakRunning, last.fg.running);
      peakQueued = Math.max(peakQueued, last.fg.queued);
    }
  }
  return { connectTimeouts, peakWaiting, peakRunning, peakQueued, last };
}

/** The foreground gate and the pool are idle in the last `Memory:` line. */
export const settled = (summary) => Boolean(summary.last?.fg && summary.last.fg.running === 0 && summary.last.fg.queued === 0 && summary.last.pool?.waiting === 0);

/** A status histogram, ordered by status, from a list of numbers and "aborted"/"error" strings. */
export function histogram(results) {
  const counts = new Map();
  for (const result of results) counts.set(result, (counts.get(result) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([a], [b]) => String(a).localeCompare(String(b))));
}

/** Whether a burst may target this URL hostname without `--allow-remote`: only the local machine. */
export const isLocalHost = (hostname) => ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
