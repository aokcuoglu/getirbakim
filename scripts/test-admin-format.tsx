import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { durationSeconds, formatAgo, formatClock, formatDate, formatDateTime, formatDecimal, formatDuration, formatExact, formatInterval, formatNumber, formatTimestamp } from "../src/modules/admin/format";
import { runKindLabel, runScopeLabel, runStatusLabel, runStatusTone, scheduleLines } from "../src/modules/suppliers/run-status";
import { adminBreadcrumb, adminNav, adminSectionOf, isAdminTabActive, sectionCount, sectionTone, type AdminNavStatus } from "../src/components/admin/admin-routes";
import { supplierInitialTab } from "../src/components/admin/supplier-page";
import { SupplierPagination, pageHref, pageWindow } from "../src/components/admin/supplier-pagination";
import { summarizeFeedTones } from "../src/modules/admin/feed-summary";
import { coverageSummary, coverageTableRows, coverageTone, coverageShare } from "../src/modules/admin/fitment-coverage-view";
import { RunStatusBadge, StatusBadge } from "../src/components/admin/status-badge";
import { FeedStatusBadge } from "../src/components/admin/feed-status-badge";
import { SubmitButton } from "../src/components/admin/submit-button";

test("numbers use Turkish grouping, at most two decimals, missing reads 0", () => {
  assert.equal(formatNumber(1234567), "1.234.567");
  assert.equal(formatNumber(12.345), "12,35");
  assert.equal(formatNumber(null), "0");
  assert.equal(formatNumber(undefined), "0");
});

test("dates read in Istanbul time in the overview's short style; another year adds the year", () => {
  const now = new Date("2026-11-14T12:00:00Z");
  assert.equal(formatDate(new Date("2026-11-14T00:05:00Z"), { now }), "14 Kas 03:05");
  assert.equal(formatDate(new Date("2025-12-31T22:30:00Z"), { now }), "01 Oca 01:30");
  assert.equal(formatDate(new Date("2025-06-01T09:00:00Z"), { now }), "01 Haz 2025 12:00");
  assert.equal(formatDate(null), "—");
  assert.equal(formatDate(undefined, { fallback: "Henüz yok" }), "Henüz yok");
});

test("date-times keep the list styles: short, with year, with seconds, numeric timestamp", () => {
  const at = new Date("2025-06-01T09:00:05Z");
  assert.equal(formatDateTime(at), "01 Haz 12:00");
  assert.equal(formatDateTime(at.toISOString()), "01 Haz 12:00");
  assert.equal(formatDateTime(at, { year: true }), "01 Haz 2025 12:00");
  assert.equal(formatDateTime(at, { seconds: true }), "01 Haz 12:00:05");
  assert.equal(formatTimestamp(at), "01.06.2025 12:00:05");
});

test("time since a date reads in minutes, hours, then days; a missing date has a fallback", () => {
  const now = new Date("2026-11-14T12:00:00Z");
  const before = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  assert.equal(formatAgo(before(0), { now }), "az önce");
  assert.equal(formatAgo(before(0), { now, justNow: "Az önce" }), "Az önce");
  assert.equal(formatAgo(new Date(now.getTime() + 120_000), { now }), "az önce");
  assert.equal(formatAgo(before(5), { now }), "5 dk önce");
  assert.equal(formatAgo(before(150), { now }), "3 sa önce");
  assert.equal(formatAgo(before(2 * 1440), { now }), "2 gün önce");
  assert.equal(formatAgo(before(5).toISOString(), { now }), "5 dk önce");
  assert.equal(formatAgo(null), "Henüz yok");
  assert.equal(formatAgo(undefined, { fallback: "Hiç çekilmedi" }), "Hiç çekilmedi");
});

test("fixed and exact decimals", () => {
  assert.equal(formatDecimal(1234.5), "1.234,50");
  assert.equal(formatDecimal(38.12345, 4), "38,1235");
  assert.equal(formatExact(0.1234567), "0,123457");
  assert.equal(formatExact(12), "12");
});

test("durations are compact and an unfinished run is still running", () => {
  const start = new Date("2026-11-14T10:00:00Z");
  const after = (seconds: number) => new Date(start.getTime() + seconds * 1000);
  assert.equal(formatDuration(start, after(45)), "45 sn");
  assert.equal(formatDuration(start, after(185)), "3 dk 5 sn");
  assert.equal(formatDuration(start, after(120)), "2 dk");
  assert.equal(formatDuration(start, after(3720)), "1 sa 2 dk");
  assert.equal(formatDuration(start, after(7200)), "2 sa");
  assert.equal(formatDuration(start, null), "Devam ediyor");
  assert.equal(durationSeconds(start, after(-5)), 0);
  assert.equal(durationSeconds(start, null), null);
});

test("intervals have one wording", () => {
  assert.equal(formatInterval(30), "30 dakikada bir");
  assert.equal(formatInterval(120), "2 saatte bir");
  assert.equal(formatInterval(1440), "her gün");
  assert.equal(formatInterval(1440, "04:00:00"), "her gün 04:00");
  assert.equal(formatInterval(4320), "3 günde bir");
  assert.equal(formatInterval(null), "—");
  assert.equal(formatClock("03:00:00"), "03:00");
});

test("run status, kind and scope labels are shared by every supplier", () => {
  assert.equal(runStatusLabel("succeeded"), "Başarılı");
  assert.equal(runStatusLabel("rejected"), "İnceleme gerekli");
  assert.equal(runStatusTone("failed"), "error");
  assert.equal(runStatusTone("running"), "info");
  assert.equal(runStatusTone("unknown"), "neutral");
  assert.equal(runStatusLabel("unknown"), "unknown");
  assert.equal(runKindLabel("full", "basbug"), "Tam liste");
  assert.equal(runKindLabel("commerce", "basbug"), "Fiyat · stok · kur");
  assert.equal(runKindLabel("commerce", "seta"), "Fiyat · stok");
  assert.equal(runKindLabel(undefined, "dinamik"), "Tam liste");
  assert.equal(runScopeLabel("ALL"), "Tüm liste");
  const html = renderToStaticMarkup(<RunStatusBadge status="rejected"/>);
  assert.match(html, /data-variant="warning"|warning/);
  assert.match(html, /İnceleme gerekli/);
});

test("the plan is read from the sync scopes, the most common one named", () => {
  const scope = (interval: number, daily: string, commerce: boolean, commerceInterval = 30) =>
    ({ enabled: true, interval_minutes: interval, daily_at: daily, commerce_enabled: commerce, commerce_interval_minutes: commerceInterval });
  assert.deepEqual(scheduleLines([scope(1440, "03:00", true), scope(1440, "03:00", true), scope(1440, "04:00", true, 60)]),
    ["Ürün listesi her gün 03:00", "Fiyat · stok 30 dakikada bir"]);
  assert.deepEqual(scheduleLines([scope(1440, "04:00", false)], { catalogLabel: "Markalar" }), ["Markalar her gün 04:00"]);
  assert.deepEqual(scheduleLines([{ ...scope(1440, "03:00", true), enabled: false }], { commerceLabel: "Fiyat · stok · kur" }),
    ["Ürün listesi: otomatik çekim kapalı", "Fiyat · stok · kur 30 dakikada bir"]);
});

test("a supplier page opens on the sync tab when something needs attention or there is no data", () => {
  assert.equal(supplierInitialTab({ attention: false, hasData: true }), "products");
  assert.equal(supplierInitialTab({ attention: true, hasData: true }), "transfer");
  assert.equal(supplierInitialTab({ attention: false, hasData: false }), "transfer");
});

test("pagination keeps filters and the header sort", () => {
  assert.deepEqual(pageWindow(1, 1), [1]);
  assert.deepEqual(pageWindow(1, 20), [1, 2, 3, 4, 5, 20]);
  assert.deepEqual(pageWindow(10, 20), [1, 8, 9, 10, 11, 12, 20]);
  assert.deepEqual(pageWindow(20, 20), [1, 16, 17, 18, 19, 20]);
  assert.equal(pageHref("/yonetim/tedarikciler/seta", { q: "filtre", stock: "1", sort: "cost", dir: "desc", updated: "1" }, ["q", "stock", "sort", "dir"], 3),
    "/yonetim/tedarikciler/seta?q=filtre&stock=1&sort=cost&dir=desc&page=3");
});

test("capped pagination says only the first pages are listed and limits the page jump", () => {
  const capped = renderToStaticMarkup(<SupplierPagination base="/yonetim/tedarikciler/dinamik" params={{}} keys={[]} page={200} pages={200} capped/>);
  assert.match(capped, /Yalnız ilk 200 sayfa listelenir/);
  assert.match(capped, /filtreleri daraltın/);
  assert.match(capped, /max="200"/);
  const open = renderToStaticMarkup(<SupplierPagination base="/yonetim/tedarikciler/seta" params={{}} keys={[]} page={1} pages={3}/>);
  assert.doesNotMatch(open, /daraltın|sınırlı/);
  assert.match(open, /aria-label="Ürün sayfaları"/);
  assert.match(renderToStaticMarkup(<SupplierPagination base="/yonetim/partnerler/musteriler" params={{}} keys={[]} page={1} pages={3} label="Müşteri sayfaları"/>), /aria-label="Müşteri sayfaları"/);
});

test("every status badge carries a variant, an icon hidden from screen readers and its words", () => {
  const html = (node: React.ReactElement) => renderToStaticMarkup(node);
  assert.match(html(<StatusBadge tone="error">Hata</StatusBadge>), /destructive/);
  for (const tone of ["success", "warning", "error", "info", "neutral"] as const) {
    const badge = html(<StatusBadge tone={tone}>Metin</StatusBadge>);
    assert.match(badge, /<svg[^>]*data-icon="inline-start"[^>]*aria-hidden="true"|<svg[^>]*aria-hidden="true"[^>]*data-icon="inline-start"/);
    assert.match(badge, /Metin/);
  }
  assert.match(html(<FeedStatusBadge status={null}/>), /Okunamadı/);
});

test("the submit button is a submit button with its icon until the form submits", () => {
  const html = renderToStaticMarkup(<SubmitButton icon={<svg data-testid="icon"/>} pendingLabel="Kaydediliyor…">Kaydet</SubmitButton>);
  assert.match(html, /type="submit"/);
  assert.match(html, /data-testid="icon"/);
  assert.match(html, />Kaydet</);
  assert.doesNotMatch(html, / disabled=""|aria-busy/);
});

test("the admin breadcrumb names the dashboard alone and trails every other page from Yönetim", () => {
  assert.deepEqual(adminBreadcrumb([]), [{ label: "Genel bakış" }]);
  assert.deepEqual(adminBreadcrumb(["siparisler"]), [{ label: "Yönetim", href: "/yonetim" }, { label: "Siparişler" }]);
  assert.deepEqual(adminBreadcrumb(["degerlendirmeler"]), [{ label: "Yönetim", href: "/yonetim" }, { label: "Değerlendirmeler" }]);
  const reviews = adminNav.flatMap(section => section.tabs).find(tab => tab.href === "/yonetim/degerlendirmeler");
  assert.ok(reviews && isAdminTabActive(reviews, "/yonetim/degerlendirmeler"), "the reviews tab is active on its page");
  assert.deepEqual(adminBreadcrumb(["tedarikciler"]), [{ label: "Yönetim", href: "/yonetim" }, { label: "Tedarikçiler" }]);
  assert.deepEqual(adminBreadcrumb(["tedarikciler", "basbug"]), [
    { label: "Yönetim", href: "/yonetim" }, { label: "Tedarikçiler", href: "/yonetim/tedarikciler" }, { label: "Başbuğ" },
  ]);
  assert.deepEqual(adminBreadcrumb(["tedarikciler", "basbug", "urun", "123"]), [
    { label: "Yönetim", href: "/yonetim" }, { label: "Tedarikçiler", href: "/yonetim/tedarikciler" },
    { label: "Başbuğ", href: "/yonetim/tedarikciler/basbug" }, { label: "Ürün ayrıntısı" },
  ]);
  assert.deepEqual(adminBreadcrumb(["urunler", "abc"]), [
    { label: "Yönetim", href: "/yonetim" }, { label: "Ürünler", href: "/yonetim/urunler" }, { label: "Ürün ayrıntısı" },
  ]);
});

test("the partner customer list trails Partnerler and ends in Partner müşterileri", () => {
  assert.deepEqual(adminBreadcrumb(["partnerler", "musteriler"]), [
    { label: "Yönetim", href: "/yonetim" }, { label: "Partnerler", href: "/yonetim/partnerler" }, { label: "Partner müşterileri" },
  ]);
});

test("the last breadcrumb is never a link, and every sidebar page produces a crumb with its label", () => {
  const routes = adminNav.flatMap(section => section.tabs);
  for (const route of routes) {
    const trail = adminBreadcrumb(route.href.split("/").slice(2));
    assert.equal(trail.at(-1)?.label, route.href === "/yonetim/tedarikciler" ? "Tedarikçiler" : route.label);
    assert.equal(trail.at(-1)?.href, undefined);
  }
  assert.equal(adminBreadcrumb(["urunler", "abc"]).at(-1)?.href, undefined);
});

test("an unknown deep admin path gets no generic leaf", () => {
  assert.deepEqual(adminBreadcrumb(["siparisler", "x"]), [{ label: "Yönetim", href: "/yonetim" }, { label: "Siparişler" }]);
  assert.deepEqual(adminBreadcrumb(["bilinmeyen"]), [{ label: "Yönetim" }]);
  assert.deepEqual(adminBreadcrumb(["tedarikciler", "basbug", "x"]).at(-1), { label: "Başbuğ" });
});

test("seven sections; a page belongs to the section of its longest tab, with summed counts and the worst supplier dot (#1826)", () => {
  assert.equal(adminNav.length, 7);
  assert.equal(adminSectionOf("/yonetim")?.label, "Genel bakış");
  assert.equal(adminSectionOf("/yonetim/degerlendirmeler")?.label, "Siparişler");
  assert.equal(adminSectionOf("/yonetim/sepetler")?.label, "Siparişler");
  assert.equal(adminSectionOf("/yonetim/partnerler/musteriler")?.label, "Müşteriler");
  assert.equal(adminSectionOf("/yonetim/urunler/abc")?.label, "Ürünler");
  assert.equal(adminSectionOf("/yonetim/tedarikciler/basbug/urun/1")?.label, "Tedarikçiler");
  const suppliers = adminSectionOf("/yonetim/tedarikciler")!;
  assert.equal(isAdminTabActive(suppliers.tabs[0], "/yonetim/tedarikciler/basbug"), false);
  assert.equal(isAdminTabActive(suppliers.tabs[1], "/yonetim/tedarikciler/basbug/urun/1"), true);
  const partners = adminSectionOf("/yonetim/partnerler")!;
  assert.equal(isAdminTabActive(partners.tabs[1], "/yonetim/partnerler/musteriler"), false);
  const status: AdminNavStatus = { orders: 2, services: 1, enrichment: 0, brands: 0, restock: 3, reviews: 4, basbug: "success", dinamik: "danger", seta: "warning" };
  assert.equal(sectionCount(adminSectionOf("/yonetim/siparisler")!, status), 9);
  assert.equal(sectionTone(suppliers, status), "danger");
  assert.equal(sectionTone(partners, status), null);
});

test("feed summary counters add up to the feed count and drive the card badge", () => {
  assert.deepEqual(summarizeFeedTones(["success", "success", "success"]), { current: 3, attention: 0, error: 0, idle: 0, badge: "success" });
  assert.deepEqual(summarizeFeedTones(["success", "success", "neutral"]), { current: 2, attention: 0, error: 0, idle: 1, badge: "warning" });
  assert.deepEqual(summarizeFeedTones(["success", "warning", "danger"]), { current: 1, attention: 1, error: 1, idle: 0, badge: "error" });
  assert.equal(summarizeFeedTones(null), null);
});

test("the fitment coverage page sits in Katalog verisi after Yağ verileri", () => {
  const section = adminNav.find(entry => entry.label === "Katalog verisi")!;
  const labels = section.tabs.map(tab => tab.label);
  assert.equal(labels[labels.indexOf("Yağ verileri") + 1], "Uyumluluk kapsamı");
  assert.equal(adminSectionOf("/yonetim/uyumluluk-kapsami")?.label, "Katalog verisi");
});

test("coverage tones switch at 80 and 50 percent and an empty category has none", () => {
  assert.equal(coverageTone(80, 10), "success");
  assert.equal(coverageTone(79.9, 10), "warning");
  assert.equal(coverageTone(50, 10), "warning");
  assert.equal(coverageTone(49.9, 10), "error");
  assert.equal(coverageTone(0, 0), "neutral");
});

test("coverage counts engine and description fits over the listed products", () => {
  assert.equal(coverageShare({ products: 0, engine: 0, descriptionOnly: 0 }), 0);
  assert.equal(coverageShare({ products: 8, engine: 4, descriptionOnly: 2 }), 75);
});

test("the coverage table lists Kategorisiz first, then the tree in order, and drops unknown ids", () => {
  const node = (id: number, parentId: number | null, position: number, name: string) => ({ id, parentId, name, slug: `s${id}`, path: [], position });
  const categories = [node(3, null, 0, "Kök"), node(20, 3, 2, "İkinci"), node(10, 3, 1, "Birinci"), node(11, 10, 0, "Alt")];
  const rows = [3, 20, 10, 11, 99, -1, 0].map(categoryId => ({ categoryId, products: 10, engine: 5, descriptionOnly: 1 }));
  const table = coverageTableRows(rows, categories);
  assert.deepEqual(table.map(row => row.name), ["Kategorisiz", "Kök", "Birinci", "Alt", "İkinci"]);
  assert.deepEqual(table.map(row => row.depth), [0, 0, 1, 2, 1]);
  assert.equal(table.find(row => row.name === "Alt")?.parent, "Birinci");
  assert.deepEqual(coverageSummary([{ categoryId: -1, products: 6, engine: 1, descriptionOnly: 2 }, { categoryId: 0, products: 4, engine: 3, descriptionOnly: 0 }]),
    { listed: 10, engine: 4, descriptionOnly: 2, uncategorised: 6 });
});
