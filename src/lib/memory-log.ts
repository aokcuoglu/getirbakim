import { getHeapStatistics, writeHeapSnapshot } from "node:v8";
import { join } from "node:path";
import { totalmem } from "node:os";
import { backgroundLoadStats, clearStaleCaches, staleCacheStats } from "@/lib/stale-cache";
import { foregroundLoadStats } from "@/lib/load-gate";
import { admissionRefusals, proxyAborts } from "@/lib/load-gate-state";
import { poolStats } from "@/lib/db";

type Load = { pool: ReturnType<typeof poolStats>; background: ReturnType<typeof backgroundLoadStats>; foreground: ReturnType<typeof foregroundLoadStats>; admission: ReturnType<typeof admissionRefusals>; aborts: ReturnType<typeof proxyAborts> };
const mb = (bytes: number) => `${Math.round(bytes / 1048576)}MB`;

type Stats = ReturnType<typeof staleCacheStats>;
const served = (stats: Stats) => stats.hits + stats.stale;
const lookups = (stats: Stats) => served(stats) + stats.misses + stats.reloads;

/**
 * One log line with the process memory split (RSS vs V8 heap vs external buffers), the stale-cache footprint (approximate bytes) and, since
 * #1461, what the caches did since `previous` (the last line): `hit` is the share of reads served from memory, `evicted`
 * the entries pushed out. `top` lists the `topN` caches by weight and `topEntries` by entry count, so the log shows
 * which cache grows. The line ends with `pool=<open>/<idle>/<waiting>` clients of the main pool and `bg=<running>/<queued>/<dropped>` background cache loads (#1471) and `fg=<running>/<queued>/<shed>` gated foreground listing statements (#1479), then ` fgh=<running>/<queued>/<shed>` for the heavy lane of the same gate (#1481; a separate token, `fg=` stays byte-identical), then ` adm=<listing>/<heavy>` requests the proxy refused with 503 (#1485, src/lib/load-admission.ts), then ` abt=<aborted>/<watched>` proxied requests whose client closed the connection before the response finished, out of all proxied requests (#1486 step 0, src/lib/load-gate-state.ts; a separate token). scripts/harness/measure-memory.mjs filters on the `Memory:` prefix only and prints the line.
 */
export function formatMemoryLine(usage: NodeJS.MemoryUsage, stats: Stats, previous: Stats | null = null, topN = 6, load?: Load) {
  const reads = lookups(stats) - (previous ? lookups(previous) : 0);
  const hit = reads > 0 ? Math.round(100 * (served(stats) - (previous ? served(previous) : 0)) / reads) : 0;
  const evicted = stats.evicted - (previous?.evicted ?? 0);
  const top = (key: "weight" | "entries") => [...stats.caches].filter(cache => cache[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, topN);
  const byWeight = top("weight").map(cache => `${cache.name}:${cache.entries}:${(cache.weight / 1048576).toFixed(1)}MB`).join(",");
  const byEntries = top("entries").map(cache => `${cache.name}:${cache.entries}`).join(",");
  return `Memory: rss=${mb(usage.rss)} heapUsed=${mb(usage.heapUsed)} heapTotal=${mb(usage.heapTotal)} external=${mb(usage.external)} arrayBuffers=${mb(usage.arrayBuffers)} caches=${stats.entries}/${mb(stats.weight)} hit=${hit}% evicted=${evicted} top=${byWeight} topEntries=${byEntries}${load ? ` pool=${load.pool.total}/${load.pool.idle}/${load.pool.waiting} bg=${load.background.running}/${load.background.queued}/${load.background.dropped} fg=${load.foreground.running}/${load.foreground.queued}/${load.foreground.shed} fgh=${load.foreground.heavy.running}/${load.foreground.heavy.queued}/${load.foreground.heavy.shed} adm=${load.admission.listing}/${load.admission.heavy} abt=${load.aborts.aborted}/${load.aborts.watched}` : ""}`;
}

export function memoryLimits() {
  return { heapLimit: getHeapStatistics().heap_size_limit, total: totalmem(), constrained: process.constrainedMemory() };
}

/**
 * Logs the memory limits once and then the memory line every `intervalMs` (#1262), so a container that is killed for
 * memory leaves a trail. The timer is unref'd and does not keep the process alive. `intervalMs <= 0` disables it.
 * Returns a function that stops the timer.
 */
export function startMemoryLog({ intervalMs, log = console.log }: { intervalMs: number; log?: (line: string) => void }) {
  if (!(intervalMs > 0)) return () => {};
  const { heapLimit, total, constrained } = memoryLimits();
  log(`Memory limits: heapLimit=${mb(heapLimit)} total=${mb(total)} constrained=${constrained ? mb(constrained) : "none"}`);
  let previous: Stats | null = null;
  const timer = setInterval(() => {
    const stats = staleCacheStats();
    log(formatMemoryLine(process.memoryUsage(), stats, previous, undefined, { pool: poolStats(), background: backgroundLoadStats(), foreground: foregroundLoadStats(), admission: admissionRefusals(), aborts: proxyAborts() }));
    previous = stats;
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

type Collect = () => void;

/**
 * What emptying each cache frees (#1461): after a full GC, every cache is cleared in turn and the heap measured again.
 * Whatever the caches share (a request context that several values keep alive) is credited to the cache cleared first.
 */
export function probeCaches(collect: Collect, log: (line: string) => void) {
  collect();
  clearStaleCaches((name, entries, weight, clear) => {
    const before = process.memoryUsage().heapUsed;
    clear();
    collect();
    log(`Cache probe: ${name} entries=${entries} weighed=${weight} freed=${((before - process.memoryUsage().heapUsed) / 1048576).toFixed(1)}MB`);
  });
  log(`Cache probe: done heapUsed=${mb(process.memoryUsage().heapUsed)} (freed values are credited to the first cache cleared that held them)`);
}

/**
 * Local measurement only (MEMORY_PROBE=1, never set in production): SIGUSR2 writes a heap snapshot into
 * MEMORY_PROBE_DIR when that is set, and, when the process runs with --expose-gc, empties the caches one by one.
 */
export function startMemoryProbe(log: (line: string) => void = console.log) {
  const collect: Collect = () => (globalThis as { gc?: Collect }).gc?.();
  const hasGc = typeof (globalThis as { gc?: Collect }).gc === "function";
  process.on("SIGUSR2", () => {
    const dir = process.env.MEMORY_PROBE_DIR;
    if (dir) log(`Heap snapshot: ${writeHeapSnapshot(join(dir, `heap-${Date.now()}.heapsnapshot`))}`);
    if (hasGc) probeCaches(collect, log);
    else log("Cache probe: skipped, start node with --expose-gc");
  });
  // The harness sends SIGUSR2 only after it has seen this line: a process without the handler would be killed by it.
  log(`Memory probe: armed pid=${process.pid}`);
}
