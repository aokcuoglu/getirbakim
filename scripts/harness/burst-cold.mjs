// Usage: node scripts/harness/burst-cold.mjs <base-url> --log <server-log> [--count 1000] [--over-ms 60000]
//   [--abort-ms 2000] [--health-ms 1000] [--mode listing|search|price] [--page 1] [--allow-remote]
//   --mode (#1481): listing (default) bursts /kategori/<cat>/<make>; search bursts /katalog?q=<category> <make>&sort=price-asc|price-desc|newest;
//   price bursts /kategori/<cat>/<make>?sort=price-asc|price-desc. --page <n> appends &page=<n> (a deep page reaches the stored price order).
// Cold-burst repro (#1479): fires `--count` distinct /kategori/<category>/<make> URLs evenly over `--over-ms`, each client
// giving up after `--abort-ms` (a scraper that disconnects, as CloudFront status 000 did on 28 Nov), while /api/health is
// polled every `--health-ms`. Afterwards it waits up to 90 s for the `Memory:` line to show `fg=0/0/` and no pool waiters,
// then prints the status histogram, health results, pool connect timeouts in the log slice and the peak pool waiting and
// foreground numbers. Exit 1: a failed health check or a connect timeout; exit 2: bad usage, port 3000 (the dev server) or a host
// other than localhost, 127.0.0.1 and ::1 without --allow-remote (a burst must not hit a real site by accident).
// Start the server with `next start` on its own port, STOREFRONT_WARMUP=0 and MEMORY_LOG_INTERVAL_MS=5000, its output in
// --log; the URLs must be cold, so start a fresh process for each run. Dependency-free.
import { readFileSync } from "node:fs";
import { defaultUserAgent } from "./memory-urls.mjs";
import { categorySlugs, coldUrls, histogram, isLocalHost, makeSlugs, priceUrls, searchUrls, settled, summarizeLog } from "./burst-urls.mjs";

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = argv.indexOf(name);
  return index === -1 ? fallback : (argv.splice(index, 2)[1] ?? fallback);
};
const usage = "Usage: node scripts/harness/burst-cold.mjs <base-url> --log <server-log> [--count 1000] [--over-ms 60000] [--abort-ms 2000] [--health-ms 1000] [--mode listing|search|price] [--page 1] [--allow-remote]";
const fail = (message) => (console.error(message), process.exit(2));
const logFile = flag("--log"), count = Number(flag("--count", 1000)), overMs = Number(flag("--over-ms", 60000));
const abortMs = Number(flag("--abort-ms", 2000)), healthMs = Number(flag("--health-ms", 1000));
const mode = flag("--mode", "listing"), page = flag("--page");
const allowRemote = argv.includes("--allow-remote") && argv.splice(argv.indexOf("--allow-remote"), 1).length > 0;
const [base] = argv;
if (!base || !logFile || argv.length !== 1) fail(usage);
const builders = { listing: coldUrls, search: searchUrls, price: priceUrls };
if (!builders[mode]) fail(`Unknown --mode ${mode}.\n${usage}`);
if (page !== undefined && !/^[1-9]\d*$/.test(page)) fail(`Invalid --page ${page}.\n${usage}`);
if (![count, overMs, abortMs, healthMs].every((value) => Number.isFinite(value) && value > 0)) fail(`Invalid number option.\n${usage}`);
let origin;
try {
  const url = new URL(base);
  origin = url.origin;
  if (!allowRemote && !isLocalHost(url.hostname)) fail(`Refusing ${url.hostname}: pass --allow-remote to burst a host other than localhost.`);
  if (Number(url.port || (url.protocol === "https:" ? 443 : 80)) === 3000) fail("Port 3000 is the dev server: pick another port.");
} catch {
  fail(`Malformed base URL: ${base}`);
}
const headers = { "user-agent": defaultUserAgent };
const text = async (path) => {
  const response = await fetch(origin + path, { headers });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
};

const categories = [...new Set([...categorySlugs(await text("/katalog")), ...categorySlugs(await text("/kategori/yedek-parca"))])];
const makes = makeSlugs(await text("/arac-markalari"));
const urls = builders[mode](categories, makes, count)?.map((path) => (page ? `${path}${path.includes("?") ? "&" : "?"}page=${page}` : path));
if (!urls) fail(`Only ${categories.length} categories x ${makes.length} makes distinct ${mode} URLs, fewer than --count ${count}.`);
console.log(`Burst: mode ${mode}${page ? ` page ${page}` : ""}, ${count} distinct cold URLs (${categories.length} categories x ${makes.length} makes) over ${overMs} ms, clients abort after ${abortMs} ms`);

const readLog = () => readFileSync(logFile);
const logOffset = readLog().length;
const logSlice = () => summarizeLog(readLog().subarray(logOffset).toString());
const health = { ok: 0, fail: 0 };
let polling = true;
const poll = (async () => {
  while (polling) {
    const result = await fetch(`${origin}/api/health`, { headers, signal: AbortSignal.timeout(5000) }).then((response) => response.status, () => "error");
    if (result === 200) health.ok++; else { health.fail++; console.error(`health check: ${result}`); }
    await new Promise((resolve) => setTimeout(resolve, healthMs));
  }
})();

const results = [];
const requests = urls.map((path, index) => new Promise((resolve) => setTimeout(resolve, (index * overMs) / count)).then(async () => {
  try {
    const response = await fetch(origin + path, { headers, signal: AbortSignal.timeout(abortMs) });
    await response.arrayBuffer();
    results.push(response.status);
  } catch (error) {
    results.push(error?.name === "TimeoutError" || error?.name === "AbortError" ? "aborted" : "error");
  }
}));
await Promise.all(requests);

let summary = logSlice();
for (let waited = 0; waited < 90_000 && !settled(summary); waited += 1000) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  summary = logSlice();
}
polling = false;
await poll;

const quiet = settled(summary);
console.log(`Statuses: ${JSON.stringify(histogram(results))}`);
console.log(`Health: ${health.ok} ok, ${health.fail} failed`);
console.log(`Pool connect timeouts in the log: ${summary.connectTimeouts}`);
console.log(`Peak pool waiting: ${summary.peakWaiting}`);
console.log(`Peak fg: running ${summary.peakRunning}, queued ${summary.peakQueued}; last line fg=${summary.last?.fg ? `${summary.last.fg.running}/${summary.last.fg.queued}/${summary.last.fg.shed}` : "none"}`);
console.log(`Peak fgh: running ${summary.peakHeavyRunning}, queued ${summary.peakHeavyQueued}; last line fgh=${summary.last?.heavy ? `${summary.last.heavy.running}/${summary.last.heavy.queued}/${summary.last.heavy.shed}` : "none"}`);
if (!quiet) console.log("Warning: the gate and pool had not settled 90 s after the burst (or no Memory: line with fg= was logged: start with MEMORY_LOG_INTERVAL_MS=5000).");
process.exit(health.fail > 0 || summary.connectTimeouts > 0 ? 1 : 0);
