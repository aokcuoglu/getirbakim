import test from "node:test";
import assert from "node:assert/strict";
import { coverageRatio, partialGaps, passForecast, runProgress, summarizeOrigins, summarizeSources, type OriginRow, type PassPace, type SourceKey, type SourceRun } from "../src/modules/admin/enrichment-pace";
import { dashboardTab, gapText } from "../src/modules/admin/enrichment-labels";
import { completeWithImage, imageNote, keepsRicherPartial } from "../src/modules/enrichment/partial-gaps";

const pace = (finished: number, windows: number, fallback = 0): PassPace => ({ finished_24h: finished, active_windows_24h: windows, linked_products: 0, fallback_pending_found_24h: fallback, interval_ms: 10000, challenge_since: null, blocked: false });

test("pace counts only hours the source answered", () => {
  const forecast = passForecast(pace(840, 72), 8400);
  assert.equal(forecast.activeHours, 12);
  assert.equal(forecast.uptime, 0.5);
  assert.equal(forecast.perActiveHour, 70);
  assert.equal(forecast.daysLeft, 10);
  assert.equal(forecast.daysLeftAlwaysOn, 5);
});
test("an idle day gives no forecast instead of infinity", () => {
  const forecast = passForecast(pace(0, 0), 1000);
  assert.equal(forecast.perActiveHour, 0);
  assert.equal(forecast.daysLeft, null);
  assert.equal(forecast.daysLeftAlwaysOn, null);
});
test("products spareto found in the pending queue shorten the forecast; Trodo's hourly pace stays its own", () => {
  const forecast = passForecast(pace(840, 72, 160), 10000);
  assert.equal(forecast.perActiveHour, 70);
  assert.equal(forecast.daysLeft, 10);
  assert.equal(forecast.daysLeftAlwaysOn, 10000 / (70 * 24 + 160));
});
test("each source gets its own row, state and hit rate", () => {
  const now = Date.parse("2026-10-18T12:00:00Z"), ago = (minutes: number) => new Date(now - minutes * 60_000);
  const rows = summarizeSources([
    { source: "spareto", searched: 300, found: 84, errors: 1, last_hour: 0, last: ago(1), last_outcome: "not_found" },
    { source: "trodo", searched: 527, found: 480, errors: 2, last_hour: 0, last: ago(3), last_outcome: null },
    { source: "otoparcasan", searched: 12, found: 3, errors: 0, last_hour: 0, last: ago(50), last_outcome: "found" },
  ], { "www.trodo.com": 8655, "otoparcasan.com": 4381, "spareto.com": 212, "": 3 }, false, new Set(), now);
  assert.deepEqual(rows.map(r => [r.source, r.state, r.written]), [["trodo", "running", 8655], ["otoparcasan", "idle", 4381], ["spareto", "running", 212], ["parts2world", "idle", 0]]);
  assert.equal(rows[2].hitRate, 0.28);
  const blocked = summarizeSources([{ source: "spareto", searched: 0, found: 0, errors: 0, last_hour: 0, last: ago(1), last_outcome: "blocked" }], {}, true, new Set(), now);
  assert.deepEqual(blocked.map(r => [r.state, r.hitRate, r.written]), [["blocked", null, 0], ["idle", null, 0], ["blocked", null, 0], ["idle", null, 0]]);
});

test("a source whose latest run found an empty queue shows empty unless it runs or is blocked (#1484)", () => {
  const now = Date.parse("2026-10-18T12:00:00Z"), ago = (minutes: number) => new Date(now - minutes * 60_000);
  const idle = { searched: 0, found: 0, errors: 0, last_hour: 0, last: ago(60), last_outcome: "not_found" };
  const empty = new Set<SourceKey>(["parts2world", "spareto"]);
  const rows = summarizeSources([{ source: "parts2world", ...idle }, { source: "spareto", ...idle, last: ago(1) }, { source: "otoparcasan", ...idle }], {}, false, empty, now);
  assert.deepEqual(rows.map(r => [r.source, r.state]), [["trodo", "idle"], ["otoparcasan", "idle"], ["spareto", "running"], ["parts2world", "empty"]]);
  const blocked = summarizeSources([{ source: "parts2world", ...idle, last_outcome: "blocked" }], {}, false, empty, now);
  assert.equal(blocked[3].state, "blocked");
});

test("a source run shows its progress, state and time left at the last hour's pace (#403)", () => {
  const now = Date.parse("2026-11-07T12:00:00Z"), ago = (minutes: number) => new Date(now - minutes * 60_000);
  const run: SourceRun = { queue: "pending", total: 63794, processed: 1794, errors: 3, started_at: ago(200), finished_at: null, outcome: null, last: ago(1) };
  const going = runProgress(run, 560, now);
  assert.deepEqual([going.state, going.processed, going.remaining], ["running", 1794, 62000]);
  assert.equal(Math.round(going.hoursLeft!), 111);
  assert.deepEqual([runProgress({ ...run, last: ago(40) }, 0, now).state, runProgress({ ...run, last: ago(40) }, 0, now).hoursLeft], ["quiet", null]);
  assert.equal(runProgress({ ...run, finished_at: ago(5), outcome: "blocked" }, 560, now).state, "blocked");
  const done = runProgress({ ...run, processed: 63800, finished_at: ago(5), outcome: "complete" }, 0, now);
  assert.deepEqual([done.state, done.remaining, done.percent], ["complete", 0, 100]);
});

test("partial gaps name what each adapter could not collect", () => {
  assert.deepEqual(partialGaps("Durable public browser adapter v2; run x; exact brand/part verified; source IDs covered 12/14; invalid rows 3", false), ["image", "unresolved_vehicles", "invalid_rows"]);
  assert.deepEqual(partialGaps("spareto.com public HTTP adapter v1; exact brand/part verified; vehicles not collected", true), ["vehicles_not_collected"]);
  assert.deepEqual(partialGaps("spareto.com public HTTP adapter v2; x; vehicle models 3/5; catalog-resolved 40/52; invalid rows 0", true), ["unresolved_vehicles"]);
  assert.deepEqual(partialGaps("otoparcasan.com public HTTP adapter v1; x; commercial vehicles dropped 0; invalid rows 2; failed makes 1", true), ["invalid_rows", "failed_makes"]);
  assert.deepEqual(partialGaps("spareto.com public HTTP adapter v2; x; vehicle models 0/0; catalog-resolved 0/0; invalid rows 0; no image; no vehicles listed", false), ["image", "no_vehicles"]);
  assert.deepEqual(partialGaps(null, true), []);
});

test("the partial gap list counts the image the store shows (#596)", () => {
  const note = "spareto.com public HTTP adapter v2; x; vehicle models 0/0; catalog-resolved 0/0; invalid rows 0; no vehicles listed";
  // An admin upload closes the image gap; a hidden automatic image without an upload leaves it open.
  const row = { status: "partial", source_method: note, image_id: null, image_shown: false, image_uploaded: false };
  assert.equal(gapText({ ...row, image_shown: true, image_uploaded: true }), "Araç listesi yok · Görseli yönetici yükledi");
  assert.equal(gapText(row), "Görsel yok · Araç listesi yok");
  assert.equal(gapText({ ...row, image_id: "a" }), "Görsel yok · Araç listesi yok", "automatic image hidden, no upload");
  assert.equal(gapText({ ...row, image_id: "a", image_shown: true }), "Araç listesi yok");
  // The image was the only gap: the upload is named instead of an empty list.
  const imageOnly = "Durable public browser adapter v2; run x; exact brand/part verified; source IDs covered 14/14; invalid rows 0";
  assert.equal(gapText({ ...row, source_method: imageOnly, image_shown: true, image_uploaded: true }), "Görseli yönetici yükledi");
  assert.equal(gapText({ ...row, status: "complete" }), "");
});

test("an image completes a partial product only when it was the last gap", () => {
  const trodo = "Durable public browser adapter v2; run x; exact brand/part verified; source IDs covered 14/14; invalid rows 0";
  assert.equal(completeWithImage(imageNote(trodo, "https://otoparcasan.com/img/1.jpg")), true);
  assert.equal(completeWithImage(imageNote(trodo.replace("14/14", "12/14"), "https://otoparcasan.com/img/1.jpg")), false);
  const spareto = "spareto.com public HTTP adapter v2; x; vehicle models 0/0; catalog-resolved 0/0; invalid rows 0; no image; no vehicles listed";
  const note = imageNote(spareto, "https://cdn.spareto.com/variants/1.jpg");
  assert.equal(note, "spareto.com public HTTP adapter v2; x; vehicle models 0/0; catalog-resolved 0/0; invalid rows 0; no vehicles listed; image from cdn.spareto.com");
  assert.equal(completeWithImage(note), false);
  assert.deepEqual(partialGaps(note, true), ["no_vehicles"]);
});

test("a partial from another source is refused only when it lists fewer vehicles", () => {
  const spareto = { source: "https://spareto.com/products/x/y", vehicles: 40 };
  assert.equal(keepsRicherPartial(spareto, { source: "https://www.trodo.com/x", vehicles: 12 }), true);
  assert.equal(keepsRicherPartial(spareto, { source: "https://www.trodo.com/x", vehicles: 40 }), false);
  assert.equal(keepsRicherPartial(spareto, { source: "https://www.trodo.com/x", vehicles: 90 }), false);
  assert.equal(keepsRicherPartial(spareto, { source: "https://spareto.com/products/x/z", vehicles: 0 }), false);
});

test("dashboard tab defaults to the records list", () => {
  for (const value of [undefined, "", "x", "records"]) assert.equal(dashboardTab(value), "records");
  assert.equal(dashboardTab("sources"), "sources");
});

const origin = (key: OriginRow["origin"], products: number): OriginRow => ({ origin: key, products, images: products, oems: 0, specs: 0, vehicles: 0 });
test("origins come in a fixed order, zero-filled, with other hidden while empty", () => {
  const rows = summarizeOrigins([origin("upload", 3), origin("spareto", 5)]);
  assert.deepEqual(rows.map(row => row.origin), ["parts2world", "spareto", "trodo", "otoparcasan", "upload"]);
  assert.equal(rows[0].products, 0);
  assert.equal(rows[1].products, 5);
  assert.equal(rows[4].products, 3);
  assert.equal(summarizeOrigins([origin("other", 0)]).some(row => row.origin === "other"), false);
  assert.equal(summarizeOrigins([origin("other", 2)]).at(-1)?.products, 2);
});
test("brand coverage is the enriched share, zero for an empty brand", () => {
  assert.equal(coverageRatio({ label: "A", total: 0, enriched: 0 }), 0);
  assert.equal(coverageRatio({ label: "A", total: 10, enriched: 5 }), 0.5);
});
