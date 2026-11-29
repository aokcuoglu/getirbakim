import test from "node:test";
import assert from "node:assert/strict";
import { categorySlugs, coldUrls, histogram, isLocalHost, makeSlugs, parseMemoryLine, priceUrls, searchUrls, settled, shuffle, summarizeLog } from "./burst-urls.mjs";

test("category and make slugs come from one-segment links only", () => {
  const html = '<a href="/kategori/fren">a</a><a href="/kategori/fren">dup</a><a href="/kategori/fren/bmw">deep</a><a href="/kategori/motor?page=2">q</a><a href="/kategori/filtre">b</a>';
  assert.deepEqual(categorySlugs(html), ["fren", "filtre"]);
  assert.deepEqual(makeSlugs('<a href="/yedek-parca/bmw">a</a><a href="/yedek-parca/bmw/3-serisi">m</a><a href="/yedek-parca/audi">b</a>'), ["bmw", "audi"]);
});

test("the shuffle is deterministic and a permutation", () => {
  const items = Array.from({ length: 50 }, (_, index) => index);
  assert.deepEqual(shuffle(items), shuffle(items));
  assert.notDeepEqual(shuffle(items), items);
  assert.deepEqual([...shuffle(items)].sort((a, b) => a - b), items);
});

test("cold URLs are distinct category x make paths, null when there are too few", () => {
  const urls = coldUrls(["a", "b", "c"], ["x", "y"], 5);
  assert.equal(urls.length, 5);
  assert.equal(new Set(urls).size, 5);
  assert.ok(urls.every((url) => /^\/kategori\/[abc]\/[xy]$/.test(url)));
  assert.deepEqual(coldUrls(["a", "b", "c"], ["x", "y"], 5), urls);
  assert.equal(coldUrls(["a"], ["x"], 2), null);
});

test("a Memory line is parsed into pool, background and foreground numbers", () => {
  const line = "Memory: rss=1MB hit=0% pool=15/2/9 bg=1/2/3 fg=6/4/11";
  assert.deepEqual(parseMemoryLine(line), { pool: { total: 15, idle: 2, waiting: 9 }, bg: [1, 2, 3], fg: { running: 6, queued: 4, shed: 11 }, heavy: null });
  assert.deepEqual(parseMemoryLine("Memory: rss=1MB"), { pool: null, bg: null, fg: null, heavy: null });
  assert.deepEqual(parseMemoryLine("Memory: pool=15/2/9 bg=1/2/3 fg=6/4/11 fgh=2/5/7").heavy, { running: 2, queued: 5, shed: 7 });
  assert.deepEqual(parseMemoryLine("Memory: pool=15/2/9 bg=1/2/3 fg=6/4/11 fgh=2/5/7").fg, { running: 6, queued: 4, shed: 11 });
});

test("search and price URLs are distinct, deterministic, and null when there are too few", () => {
  const search = searchUrls(["fren-balatasi", "motor"], ["bmw", "audi"], 10);
  assert.equal(search.length, 10);
  assert.equal(new Set(search).size, 10);
  assert.ok(search.every((url) => /^\/katalog\?q=(fren\+balatasi|motor)\+(bmw|audi)&sort=(price-asc|price-desc|newest)$/.test(url)), search.join());
  assert.deepEqual(searchUrls(["fren-balatasi", "motor"], ["bmw", "audi"], 10), search);
  assert.equal(searchUrls(["a"], ["x"], 4), null);
  const price = priceUrls(["a", "b"], ["x", "y"], 6);
  assert.equal(new Set(price).size, 6);
  assert.ok(price.every((url) => /^\/kategori\/[ab]\/[xy]\?sort=price-(asc|desc)$/.test(url)));
  assert.deepEqual(priceUrls(["a", "b"], ["x", "y"], 6), price);
  assert.equal(priceUrls(["a"], ["x"], 3), null);
});

test("the log summary counts connect timeouts and peaks from the offset on, and knows when things settled", () => {
  const before = "error: timeout exceeded when trying to connect\n";
  const log = `${before}Memory: pool=15/0/3 bg=0/0/0 fg=6/4/0\nError: timeout exceeded when trying to connect\nMemory: pool=15/9/0 bg=0/0/0 fg=2/0/7\n`;
  const summary = summarizeLog(log, before.length);
  assert.deepEqual([summary.connectTimeouts, summary.peakWaiting, summary.peakRunning, summary.peakQueued], [1, 3, 6, 4]);
  assert.equal(settled(summary), false);
  assert.equal(settled(summarizeLog(`${log}Memory: pool=15/9/0 bg=0/0/0 fg=0/0/7\n`, before.length)), true);
  assert.equal(settled(summarizeLog("")), false);
  const heavy = (state) => `Memory: pool=15/9/0 bg=0/0/0 fg=0/0/7 fgh=${state}\n`;
  const busy = summarizeLog(`${heavy("2/1/0")}${heavy("1/0/3")}`);
  assert.deepEqual([busy.peakHeavyRunning, busy.peakHeavyQueued], [2, 1]);
  assert.equal(settled(busy), false, "the heavy lane is still running");
  assert.equal(settled(summarizeLog(heavy("0/0/3"))), true);
});

test("the histogram counts statuses", () => {
  assert.deepEqual(histogram([200, 500, 200, "aborted", 200]), { 200: 3, 500: 1, aborted: 1 });
});

test("only the local machine may be burst without --allow-remote", () => {
  for (const host of ["localhost", "127.0.0.1", "::1", "[::1]"]) assert.ok(isLocalHost(host), host);
  for (const host of ["getirbakim.com", "192.168.1.6", "localhost.example.com"]) assert.ok(!isLocalHost(host), host);
});
