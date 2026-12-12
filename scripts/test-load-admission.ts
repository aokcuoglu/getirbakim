import test from "node:test";
import assert from "node:assert/strict";
import { admissionEnabled, admissionLanes, admissionQueuePercent, refusalResponse, retryAfterSeconds, saturatedLane } from "../src/lib/load-admission";
import { admissionRefusals, countRefusal, gateLoad, noteProxyRequest, proxyAborts } from "../src/lib/load-gate-state";
import { foregroundLoad } from "../src/lib/load-gate";

const lanes = (path: string, query = "") => admissionLanes(path, new URLSearchParams(query));
const withEnv = async (values: Record<string, string | undefined>, run: () => void | Promise<void>) => {
  const previous = Object.keys(values).map(name => [name, process.env[name]] as const);
  for (const [name, value] of Object.entries(values)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  try { await run(); } finally { for (const [name, value] of previous) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } }
};
const load = (listing: Partial<{ running: number; queued: number; limit: number; cap: number }>, heavy: Partial<{ running: number; queued: number; limit: number; cap: number }> = {}) => ({
  listing: { running: 0, queued: 0, limit: 18, cap: 72, ...listing },
  heavy: { running: 0, queued: 0, limit: 9, cap: 36, ...heavy },
});

test("listing routes map to the listing lane, others to none", () => {
  for (const path of ["/kategori/fren", "/kategori/fren/bmw", "/yedek-parca/bmw", "/yedek-parca/bmw/3-serisi", "/yedek-parca/bmw/3-serisi/fren", "/yedek-parca/bmw/3-serisi/fren/", "/marka/mann", "/kategori/fren/"]) {
    assert.deepEqual(lanes(path), { listing: true, heavy: false }, path);
  }
  assert.deepEqual(lanes("/katalog", "category=fren"), { listing: true, heavy: false });
  for (const path of ["/", "/katalog", "/urun/x", "/arac-markalari", "/bakim-robotu", "/garaj", "/sepet", "/siparis", "/hesap", "/giris", "/rehber/x", "/bilgi/x", "/yonetim", "/api/health", "/feeds/x.xml", "/kategori", "/kategori/a/b/c/d", "/kategori/fren/bmw/3-serisi", "/yedek-parca/a/b/c/d", "/yedek-parca", "/marka"]) {
    assert.equal(lanes(path), null, path);
  }
  assert.equal(lanes("/katalog", ""), null, "bare /katalog is warmed");
});

test("price sorts and searches with a sort or page are heavy too", () => {
  for (const [path, query] of [["/kategori/fren", "sort=price-asc"], ["/marka/mann", "sort=price-desc"], ["/katalog", "q=filtre&sort=name"], ["/katalog", "q=filtre&page=2"], ["/katalog", "sort=price-asc"]]) {
    assert.deepEqual(lanes(path, query), { listing: true, heavy: true }, `${path}?${query}`);
  }
  for (const [path, query] of [["/kategori/fren", "sort=name"], ["/katalog", "q=filtre"], ["/katalog", "page=2"], ["/kategori/fren", "page=3"]]) {
    assert.equal(lanes(path, query)?.heavy, false, `${path}?${query}`);
  }
});

test("a lane is refused at limit plus the queue percentage of its cap", () => {
  const both = { listing: true, heavy: true } as const;
  const plain = { listing: true, heavy: false } as const;
  assert.equal(saturatedLane(plain, load({ running: 18, queued: 35 }), 50), null);
  assert.equal(saturatedLane(plain, load({ running: 18, queued: 36 }), 50), "listing");
  assert.equal(saturatedLane(plain, load({ running: 18, queued: 18 }), 25), "listing");
  assert.equal(saturatedLane(plain, load({ running: 18, queued: 17 }), 25), null);
  assert.equal(saturatedLane(plain, load({ running: 18, queued: 72 }, { running: 9, queued: 36 }), 50), "listing", "a plain listing ignores the heavy lane");
  assert.equal(saturatedLane(both, load({}, { running: 9, queued: 18 }), 50), "heavy");
  assert.equal(saturatedLane(plain, load({}, { running: 9, queued: 36 }), 50), null, "heavy saturation spares the plain listing");
  assert.equal(saturatedLane(both, load({ running: 18, queued: 36 }, { running: 9, queued: 18 }), 50), "heavy");
});

test("edges: no limit, no queue cap, no queueing and unknown state", async () => {
  const plain = { listing: true, heavy: false } as const;
  assert.equal(saturatedLane(plain, load({ limit: 0, running: 99, queued: 99 }), 50), null);
  assert.equal(saturatedLane(plain, load({ cap: 0, running: 99, queued: 99 }), 50), null);
  assert.equal(saturatedLane(plain, null, 50), null);
  await withEnv({ STALE_CACHE_FOREGROUND_WAIT_MS: "0" }, () => {
    assert.equal(saturatedLane(plain, load({ running: 18 }), 50), "listing");
    assert.equal(saturatedLane(plain, load({ running: 17 }), 50), null);
  });
});

test("the percentage setting defaults to 50, is read per call and capped at 100", async () => {
  assert.equal(admissionQueuePercent(), 50);
  await withEnv({ STOREFRONT_ADMISSION_QUEUE_PERCENT: "20" }, () => assert.equal(admissionQueuePercent(), 20));
  await withEnv({ STOREFRONT_ADMISSION_QUEUE_PERCENT: "250" }, () => assert.equal(admissionQueuePercent(), 100));
  await withEnv({ STOREFRONT_ADMISSION_QUEUE_PERCENT: "x" }, () => assert.equal(admissionQueuePercent(), 50));
  await withEnv({ STOREFRONT_ADMISSION_QUEUE_PERCENT: "0" }, () => assert.equal(saturatedLane({ listing: true, heavy: false }, load({ running: 18 })), "listing"));
});

test("STOREFRONT_ADMISSION=off is the only switch", async () => {
  await withEnv({ STOREFRONT_ADMISSION: undefined }, () => assert.equal(admissionEnabled(), true));
  await withEnv({ STOREFRONT_ADMISSION: "off" }, () => assert.equal(admissionEnabled(), false));
});

test("Retry-After follows the gate wait, clamped to 5..30 seconds", async () => {
  await withEnv({ STALE_CACHE_FOREGROUND_WAIT_MS: undefined }, () => assert.equal(retryAfterSeconds(), 10));
  await withEnv({ STALE_CACHE_FOREGROUND_WAIT_MS: "0" }, () => assert.equal(retryAfterSeconds(), 5));
  await withEnv({ STALE_CACHE_FOREGROUND_WAIT_MS: "3000" }, () => assert.equal(retryAfterSeconds(), 5));
  await withEnv({ STALE_CACHE_FOREGROUND_WAIT_MS: "12001" }, () => assert.equal(retryAfterSeconds(), 13));
  await withEnv({ STALE_CACHE_FOREGROUND_WAIT_MS: "120000" }, () => assert.equal(retryAfterSeconds(), 30));
});

test("the refusal is a no-store Turkish 503 page; HEAD has no body", async () => {
  const get = refusalResponse("GET");
  assert.equal(get.status, 503);
  assert.equal(get.headers.get("cache-control"), "no-store");
  assert.equal(get.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(get.headers.get("retry-after"), "10");
  assert.equal(get.headers.get("set-cookie"), null);
  const html = await get.text();
  assert.match(html, /<title>Site şu anda çok yoğun<\/title>/);
  assert.match(html, /http-equiv="refresh" content="10"/);
  assert.match(html, /<h1>Site şu anda çok yoğun<\/h1>/);
  assert.match(html, /<p>Sayfa yaklaşık 10 saniye içinde kendiliğinden yenilenecek\.<\/p>/);
  assert.match(html, /<a href="">Sayfayı şimdi yenile<\/a>/);
  assert.match(html, /<a href="\/">Ana sayfaya dön<\/a>/);
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /style=/, "CSP-clean: no inline style");
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  const head = refusalResponse("HEAD");
  assert.equal(head.status, 503);
  assert.equal(await head.text(), "");
});

test("gateLoad reflects a real queued foreground load and refusals are counted per lane", async () => {
  await withEnv({ STALE_CACHE_FOREGROUND_LOADS: "1", STALE_CACHE_FOREGROUND_QUEUE: "4", STALE_CACHE_FOREGROUND_WAIT_MS: "5000" }, async () => {
    let release: () => void = () => {};
    const blocker = new Promise<void>(done => { release = done; });
    const first = foregroundLoad(() => blocker);
    const second = foregroundLoad(async () => {});
    await new Promise(done => setTimeout(done, 10));
    const state = gateLoad();
    assert.ok(state);
    assert.deepEqual(state.listing, { running: 1, queued: 1, limit: 1, cap: 4 });
    assert.equal(saturatedLane({ listing: true, heavy: false }, state, 50), null);
    assert.equal(saturatedLane({ listing: true, heavy: false }, state, 25), "listing");
    release();
    await Promise.all([first, second]);
    assert.deepEqual(gateLoad()?.listing, { running: 0, queued: 0, limit: 1, cap: 4 });
  });
  const before = admissionRefusals();
  countRefusal("listing");
  countRefusal("heavy");
  countRefusal("heavy");
  assert.deepEqual(admissionRefusals(), { listing: before.listing + 1, heavy: before.heavy + 2 });
});

test("proxy aborts: every request is watched, an abort counts once, a finished request never counts (#1486)", () => {
  const before = proxyAborts();
  const live = new AbortController();
  noteProxyRequest(live.signal);
  noteProxyRequest(new AbortController().signal);
  noteProxyRequest(undefined);
  assert.deepEqual(proxyAborts(), { watched: before.watched + 3, aborted: before.aborted });
  live.abort();
  live.abort();
  assert.deepEqual(proxyAborts(), { watched: before.watched + 3, aborted: before.aborted + 1 });
  noteProxyRequest(AbortSignal.abort());
  assert.deepEqual(proxyAborts(), { watched: before.watched + 4, aborted: before.aborted + 2 });
});
