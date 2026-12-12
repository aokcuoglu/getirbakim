import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement as stubElement } from "react";

// next/image does not load under tsx (its default import is a module object): swap it for a plain <img> before any
// component imports it, so the slide-image guards below can render the images. Components must therefore stay
// dynamically imported inside the tests of this file: a static import would load the real next/image first.
const nodeRequire = createRequire(import.meta.url);
const imageId = realpathSync(nodeRequire.resolve("next/image"));
const StubImage = ({ src, alt, className }: { src: string; alt: string; className?: string }) => stubElement("img", { src, alt, className });
nodeRequire.cache[imageId] = { id: imageId, filename: imageId, loaded: true, exports: Object.assign(StubImage, { __esModule: true, default: StubImage, getImageProps: (props: Record<string, unknown>) => ({ props }) }) } as unknown as NodeJS.Module;

import test from "node:test";
import { childCategories, homeCategoryTabs, homeCollectionSize, homeRailSize, spreadByBrand } from "@/modules/store/home-rail";
import { popularVehicleMakes, splitPopularBrands, turkeyPopularMakes } from "@/modules/store/vehicle-catalog";

test("splitPopularBrands orders popular makes by Türkiye rank and keeps the rest as received", () => {
  const brands = ["AUDI", "Citroën", "FORD", "BMW", "FIAT", "SKODA"].map(name => ({ name }));
  const { popular, others } = splitPopularBrands(brands);
  assert.deepEqual(popular.map(brand => brand.name), ["FIAT", "FORD", "Citroën"]);
  assert.deepEqual(others.map(brand => brand.name), ["AUDI", "BMW", "SKODA"]);
});

test("splitPopularBrands skips makes the list does not have", () => {
  assert.deepEqual(splitPopularBrands([{ name: "RENAULT" }]), { popular: [{ name: "RENAULT" }], others: [] });
  assert.deepEqual(splitPopularBrands([]), { popular: [], others: [] });
});

test("popularVehicleMakes leads with the Türkiye makes and has no duplicates", () => {
  assert.deepEqual(popularVehicleMakes.slice(0, 10), turkeyPopularMakes);
  assert.equal(new Set(popularVehicleMakes).size, popularVehicleMakes.length);
});

test("home first-screen copy is policy-backed and makes no unsupported claims", async () => {
  const { readFileSync, existsSync, statSync } = await import("node:fs");
  const { homeFeatured, homeHero, homeOilGuide, homeTrust } = await import("@/content/home");
  assert.equal(homeTrust.length, 3);
  assert.equal(homeFeatured.length, 2);
  const copy = JSON.stringify({ homeHero, homeTrust, homeFeatured, homeOilGuide });
  for (const { alt, label, title } of homeFeatured) assert.ok(alt.trim() && alt !== label && alt !== title, alt);
  assert.doesNotMatch(copy, /ücretsiz|bedava/i);
  assert.doesNotMatch(copy, /uyumlu|uyar|garanti|uygun/i);
  assert.ok(existsSync("src/app/(store)/motor-yagi-rehberi/page.tsx"));
  assert.doesNotMatch(readFileSync("src/modules/seo/llms.ts", "utf8").split("\n").filter(line => line.includes("/motor-yagi-rehberi")).join("\n"), /uygun/i);
  const policy = JSON.stringify((JSON.parse(readFileSync("src/content/legal-pages.json", "utf8")) as Record<string, unknown>)["teslimat-ve-iade"]);
  assert.ok(policy.includes("14 gün içinde gerekçe göstermeden"));
  assert.match(homeTrust.map(item => item.title).join(" "), /cayma/i);
  const trustCopy = homeTrust.map(item => `${item.title} ${item.text}`).join(" ");
  const days: string[] = trustCopy.match(/\d+ gün/g) ?? [];
  assert.ok(days.includes("14 gün"));
  for (const day of days) assert.ok(policy.includes(day), `${day} is not in teslimat-ve-iade`);
  for (const { image } of homeFeatured) assert.ok(existsSync(`public/media/site/images/${image}`), image);
  const webpWidth = (file: string) => { const head = readFileSync(file); return head.subarray(12, 16).toString() === "VP8 " ? head.readUInt16LE(26) & 0x3fff : 0; };
  for (const { image, mobileImage } of homeFeatured) {
    const [desktop, mobile] = [image, mobileImage].map(name => `public/media/site/images/${name}`);
    assert.ok(existsSync(mobile), mobileImage);
    assert.ok(statSync(mobile).size < statSync(desktop).size, `${mobileImage} must be smaller than ${image}`);
    assert.ok(webpWidth(mobile) > 0 && webpWidth(mobile) < webpWidth(desktop), `${mobileImage} must be narrower than ${image}`);
  }
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeFeaturedCards } = await import("@/components/home-highlights");
  const markup = renderToStaticMarkup(createElement(HomeFeaturedCards, { categories: [] }));
  for (const { image, mobileImage } of homeFeatured) {
    assert.ok(markup.includes(`<source media="(max-width: 767.98px)" srcSet="/media/site/images/${mobileImage}"`), mobileImage);
    assert.ok(markup.includes(`src="/media/site/images/${image}"`), image);
  }
  assert.doesNotMatch(readFileSync("src/app/(store)/page.tsx", "utf8"), /promotions/);
  assert.doesNotMatch(readFileSync("src/components/home-controls.tsx", "utf8"), /promotions/);
});

test("oil guide linked from featured band and hero (#1930)", async () => {
  const { readFileSync } = await import("node:fs");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeFeaturedCards } = await import("@/components/home-highlights");
  const { OilGuideBanner } = await import("@/components/oil-guide-banner");
  const { homeOilGuide } = await import("@/content/home");
  const markup = renderToStaticMarkup(createElement(HomeFeaturedCards, { categories: [] }));
  assert.equal(markup.split(`href="${homeOilGuide.href}"`).length - 1, 1);
  assert.ok(markup.includes(homeOilGuide.title) && markup.includes(homeOilGuide.cta));
  const banner = renderToStaticMarkup(OilGuideBanner());
  assert.doesNotMatch(banner, /aria-label/);
  assert.ok(Buffer.byteLength(banner) <= 1900, `${Buffer.byteLength(banner)} bytes`);
  const page = readFileSync("src/app/(store)/page.tsx", "utf8");
  assert.ok(page.includes("homeOilGuide.href") && page.includes("homeOilGuide.heroLabel"));
});

test("home and card images carry the alt text the SEO audit asked for (#1596)", async () => {
  const { readFileSync } = await import("node:fs");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { MaintenanceRobotBanner } = await import("@/components/maintenance-robot-banner");
  const banner = renderToStaticMarkup(MaintenanceRobotBanner());
  assert.match(banner, /<img [^>]*alt="[^"]+"/);
  assert.doesNotMatch(banner, /alt=""/);
  assert.ok(banner.includes("Bakım setini aracına göre kur"));
  assert.match(readFileSync("src/components/catalog-product-card.tsx", "utf8"), /aria-hidden="true" tabIndex=\{-1\}>\{m\.image\?<Image [^>]*alt=\{m\.title\}/);
  for (const path of ["src/components/category-cards.tsx", "src/components/home-controls.tsx"]) {
    assert.match(readFileSync(path, "utf8"), /<Image [^>]*category\.imagePath[^>]*alt=""/, path);
  }
});

test("heroes are gradients, not photos; the remaining static images are content-hashed imports (#1217, #1804)", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const read = (path: string) => readFileSync(path, "utf8");
  for (const path of ["src/app/(store)/page.tsx", "src/app/(store)/katalog/catalog-view.tsx", "src/components/catalog-sticky-finder.tsx"]) {
    assert.match(read(path), /hero-gradient/, path);
    assert.doesNotMatch(read(path), /\/media\/site\/images\/(Hero_image|brake-system-banner|mobile-catalog)|assets\/hero\//, path);
  }
  assert.ok(!existsSync("src/components/hero-backdrop.tsx"), "the photo hero component is gone");
  assert.doesNotMatch(read("src/components/navigation/category-sheet.tsx"), /\/media\/site\/images\//);
});

type Callback = (entries: { isIntersecting: boolean }[]) => void;

function fakeObserver() {
  const state = { options: undefined as IntersectionObserverInit | undefined, observed: 0, disconnected: 0, callback: undefined as Callback | undefined };
  class Fake {
    constructor(callback: Callback, options?: IntersectionObserverInit) { state.callback = callback; state.options = options; }
    observe() { state.observed++; }
    disconnect() { state.disconnected++; }
  }
  return { state, Observer: Fake as unknown as typeof IntersectionObserver };
}

test("armOnApproach arms once when the node nears the viewport and then disconnects", async () => {
  const { armOnApproach } = await import("@/components/home-arming");
  const { state, Observer } = fakeObserver();
  let armed = 0;
  armOnApproach({} as Element, () => { armed++; }, Observer);
  assert.deepEqual(state.options, { rootMargin: "200px 0px" });
  assert.equal(state.observed, 1);
  state.callback?.([{ isIntersecting: false }]);
  assert.equal(armed, 0);
  assert.equal(state.disconnected, 0);
  state.callback?.([{ isIntersecting: true }]);
  assert.equal(armed, 1);
  assert.equal(state.disconnected, 1);
});

test("armOnApproach cleanup disconnects the observer", async () => {
  const { armOnApproach } = await import("@/components/home-arming");
  const { state, Observer } = fakeObserver();
  armOnApproach({} as Element, () => undefined, Observer)();
  assert.equal(state.disconnected, 1);
});

test("armOnApproach without IntersectionObserver arms asynchronously and can be cancelled", async () => {
  const { armOnApproach } = await import("@/components/home-arming");
  let armed = 0;
  armOnApproach({} as Element, () => { armed++; }, undefined);
  assert.equal(armed, 0);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(armed, 1);
  armOnApproach({} as Element, () => { armed++; }, undefined)();
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(armed, 1);
});

test("HomeCarousel keeps every slide in the HTML with the deferral classes; HomeGridPager defers pages after the first", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeCarousel, HomeGridPager } = await import("@/components/home-controls");
  const slides = Array.from({ length: 7 }, (_, index) => createElement("a", { key: index, href: `/s${index}` }, `slide ${index}`));
  const carousel = renderToStaticMarkup(createElement(HomeCarousel, { label: "Ürünler", columns: 5, children: slides }));
  for (let index = 0; index < 7; index++) assert.ok(carousel.includes(`href="/s${index}"`));
  assert.match(carousel, /min-\[48\.0625rem\]:\*:nth-\[n\+6\]:\[content-visibility:hidden\]/);
  const item = carousel.match(/<div[^>]*data-slot="carousel-item"[^>]*>/)?.[0] ?? "";
  assert.doesNotMatch(item, /content-visibility/);
  const entries = Array.from({ length: 20 }, (_, index) => createElement("span", { key: index }, `m${index}`));
  const pager = renderToStaticMarkup(createElement(HomeGridPager, { label: "Markalar", kind: "makes", children: entries }));
  const items = pager.match(/<div[^>]*data-slot="carousel-item"[^>]*>/g) ?? [];
  assert.equal(items.length, 2);
  assert.doesNotMatch(items[0], /content-visibility/);
  assert.match(items[1], /content-visibility:hidden/);
});

test("home request-budget source guards (#1226)", async () => {
  const { readFileSync } = await import("node:fs");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const controls = readFileSync("src/components/home-controls.tsx", "utf8");
  assert.doesNotMatch(controls, /requestIdleCallback|addEventListener\("load"/);
  const newsletter = readFileSync("src/components/newsletter-signup.tsx", "utf8");
  assert.doesNotMatch(newsletter, /backgroundImage|style=/);
  assert.match(newsletter, /loading="lazy"/);
  const { statSync } = await import("node:fs");
  const [bgDesktop, bgMobile] = ["home-footer-bg", "home-footer-bg-mobile"].map(name => `public/media/site/images/${name}.webp`);
  const bgWidth = (file: string) => readFileSync(file).readUInt16LE(26) & 0x3fff;
  assert.ok(statSync(bgMobile).size < statSync(bgDesktop).size, "footer mobile crop must be smaller");
  assert.ok(bgWidth(bgMobile) < bgWidth(bgDesktop), "footer mobile crop must be narrower");
  assert.match(newsletter, /<source media="\(max-width: 767\.98px\)" srcSet=\{footerBgMobile\.src\}/);
  assert.match(readFileSync("src/components/home-highlights.tsx", "utf8"), /prefetch=\{false\}/);
  const { HomeTrustLine } = await import("@/components/home-highlights");
  assert.equal((renderToStaticMarkup(createElement(HomeTrustLine)).match(/<a /g) ?? []).length, 3);
});

test("spreadByBrand moves the first N of each brand up front, keeps order and never drops items", () => {
  const items = ["DEPO", "DEPO", "DEPO", "BOSCH", "DEPO", "FEBI", "BOSCH", "BOSCH"].map((display_brand, id) => ({ display_brand, id }));
  const spread = spreadByBrand(items, 2);
  assert.deepEqual(spread.map(item => item.id), [0, 1, 3, 5, 6, 2, 4, 7]);
  assert.equal(spread.length, items.length);
  assert.deepEqual(spreadByBrand(items.filter(item => item.display_brand === "DEPO"), 2).map(item => item.id), [0, 1, 2, 4]);
  assert.deepEqual(spreadByBrand([], 2), []);
  assert.ok(homeRailSize > 0 && homeCollectionSize > 0);
});

test("HomeCarousel renders <img> only in the first slides until armed; every link stays (#1289)", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeCarousel } = await import("@/components/home-controls");
  const { HomeProductCardView } = await import("@/components/home-product-card-view");
  const cards = Array.from({ length: 8 }, (_, index) => createElement(HomeProductCardView, { key: index, model: { href: `/urun/p-${index}`, name: `Ürün ${index}`, title: `Ürün ${index}`, brand: "BOSCH", logo: { src: "/logo/bosch.svg", width: 80, height: 24 }, image: `/img/${index}.jpg`, categoryHref: "/katalog", categoryName: "Parça", amount: "1,00 ₺" } }));
  const html = renderToStaticMarkup(createElement(HomeCarousel, { label: "Ürünler", columns: 5, children: cards }));
  assert.equal((html.match(/<img /g) ?? []).length, 10);
  assert.equal((html.match(/product-card-brand-logo/g) ?? []).length, 5);
  assert.equal((html.match(/<span class="product-card-brand">BOSCH<\/span>/g) ?? []).length, 3);
  for (let index = 0; index < 8; index++) assert.ok(html.includes(`href="/urun/p-${index}"`));
  assert.equal((html.match(/<span class="home-card-img rounded-md bg-muted"><\/span>/g) ?? []).length, 3);
  assert.equal((html.match(/<div class="home-card-image"><span class="home-card-img rounded-md bg-muted"><\/span><\/div>/g) ?? []).length, 3);
  assert.equal((html.match(/<a class="home-card-image"/g) ?? []).length, 5);
  assert.doesNotMatch(html, /<a [^>]*>(<span[^>]*><\/span>)?<\/a>/);
  assert.doesNotMatch(html, /aria-hidden="true"/);
});

test("a home card without an image renders no empty image link (#1313)", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeProductCardView } = await import("@/components/home-product-card-view");
  const model = { href: "/urun/p-1", name: "Ürün 1", title: "Ürün 1", categoryHref: "/katalog", categoryName: "Parça", amount: "1,00 ₺" };
  const noImage = renderToStaticMarkup(createElement(HomeProductCardView, { model }));
  assert.doesNotMatch(noImage, /<a [^>]*class="home-card-image"/);
  assert.match(noImage, /<div class="home-card-image"><\/div>/);
  assert.doesNotMatch(noImage, /<a [^>]*>(<span[^>]*><\/span>)?<\/a>/);
  const withImage = renderToStaticMarkup(createElement(HomeProductCardView, { model: { ...model, image: "/img/1.jpg" } }));
  assert.match(withImage, /<a class="home-card-image" href="\/urun\/p-1"><img [^>]*alt="Ürün 1"/);
});

test("HomeGridPager renders tile logos on page 0 only; every tile link stays (#1289)", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeGridPager } = await import("@/components/home-controls");
  const { HomeMakeTile } = await import("@/components/home-tiles");
  const tiles = Array.from({ length: 20 }, (_, index) => createElement(HomeMakeTile, { key: index, href: `/yedek-parca/m${index}`, label: `M${index}`, logo: [`/logo/${index}.svg`, 40, 40] }));
  const html = renderToStaticMarkup(createElement(HomeGridPager, { label: "Markalar", kind: "makes", children: tiles }));
  assert.equal((html.match(/<img /g) ?? []).length, 18);
  for (let index = 0; index < 20; index++) assert.ok(html.includes(`href="/yedek-parca/m${index}"`));
  assert.ok(html.includes('aria-label="M19"') && html.includes("make-tile-name"));
});

test("the e-mail address is not in the footer markup or the Organization JSON-LD (#1289)", async () => {
  const { readFileSync } = await import("node:fs");
  assert.doesNotMatch(readFileSync("src/components/site-footer.tsx", "utf8"), /mailto:|contactEmail/);
  const { siteJsonLd } = await import("@/lib/site");
  assert.doesNotMatch(JSON.stringify(siteJsonLd), /"email"/);
});

test("IntentLink renders a plain anchor and the four eager-prefetch call sites use it (#1283)", async () => {
  const { readFileSync } = await import("node:fs");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { IntentLink } = await import("@/components/intent-link");
  const html = renderToStaticMarkup(createElement(IntentLink, { href: "/sepet", className: "cart-x", "aria-label": "Sepetim" }, "Sepet"));
  assert.equal(html, '<a class="cart-x" aria-label="Sepetim" href="/sepet">Sepet</a>');
  const intentSource = readFileSync("src/components/intent-link.tsx", "utf8");
  assert.ok(intentSource.includes("prefetch={armed ? null : false}"));
  for (const handler of ["onPointerEnter", "onTouchStart", "onFocus"]) assert.match(intentSource, new RegExp(`${handler}=\\{event => \\{ setArmed\\(true\\)`), handler);
  for (const [file, href] of [["home-highlights.tsx", "categoryPath"], ["maintenance-robot-banner.tsx", "/bakim-robotu"], ["oil-guide-banner.tsx", "homeOilGuide.href"], ["navigation/cart-badge.tsx", "/sepet"], ["navigation/header-tools.tsx", "/sepet"]]) {
    const source = readFileSync(`src/components/${file}`, "utf8");
    assert.match(source, /<IntentLink /, file);
    assert.ok(source.includes(href), file);
    assert.doesNotMatch(source, /<Link[^>]*href=\{?"?\/?(sepet|bakim-robotu)/, file);
  }
  assert.doesNotMatch(readFileSync("src/components/home-highlights.tsx", "utf8").split("HomeFeaturedCards")[1], /<Link /);
});

// #1295: the tabs carry only the first root's tiles; the others come from /api/categories (useCategoryTree).
const tree = [
  { id: 3, parentId: null, name: "Yedek Parça", slug: "yedek-parca", imagePath: null, path: [3], position: 0 },
  { id: 10, parentId: 3, name: "Fren", slug: "fren-10", imagePath: "/api/category-media/a", path: [3, 10], position: 1 },
  { id: 956, parentId: null, name: "Madeni Yağlar", slug: "yag", imagePath: null, path: [956], position: 2 },
  { id: 11, parentId: 3, name: "Filtre", slug: "filtre-11", imagePath: null, path: [3, 11], position: 3 },
  { id: 12, parentId: 956, name: "Motor Yağı", slug: "motor-yagi-12", imagePath: "/api/category-media/b", path: [956, 12], position: 4 },
  { id: 967, parentId: null, name: "Aksesuar", slug: "aksesuar", imagePath: null, path: [967], position: 5 },
];

test("homeCategoryTabs sends every root but only the first root's children, in store order and with four fields", () => {
  const { roots, initial } = homeCategoryTabs(tree);
  assert.deepEqual(roots, [{ id: 3, name: "Yedek Parça" }, { id: 956, name: "Madeni Yağlar" }, { id: 967, name: "Aksesuar" }]);
  assert.deepEqual(initial, [{ id: 10, name: "Fren", slug: "fren-10", imagePath: "/api/category-media/a" }, { id: 11, name: "Filtre", slug: "filtre-11", imagePath: null }]);
  assert.deepEqual(childCategories(tree, 956), [{ id: 12, name: "Motor Yağı", slug: "motor-yagi-12", imagePath: "/api/category-media/b" }]);
  assert.deepEqual(childCategories(tree, 967), []);
  assert.deepEqual(homeCategoryTabs([]), { roots: [], initial: [] });
});

test("HomeCategoryTabs renders small named-class tabs and the first root's tiles only (#1295)", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeCategoryTabs } = await import("@/components/home-controls");
  const roots = ["Yedek Parça", "Bakım", "Madeni Yağlar", "Aksesuar", "Lastik"].map((name, index) => ({ id: index + 1, name }));
  const initial = [1, 2, 3].map(id => ({ id: 100 + id, name: `Alt ${id}`, slug: `alt-${id}`, imagePath: id === 1 ? "/api/category-media/x" : null }));
  const html = renderToStaticMarkup(createElement(HomeCategoryTabs, { roots, initial }));
  const tabs = html.match(/<button [^>]*>/g) ?? [];
  assert.equal(tabs.length, 5);
  assert.equal((html.match(/role="tab"/g) ?? []).length, 5);
  assert.match(tabs[0], /aria-selected="true"/);
  for (const tab of tabs) {
    assert.match(tab, /class="home-tab"/);
    assert.ok(Buffer.byteLength(tab) <= 450, `tab tag ${Buffer.byteLength(tab)} bytes`);
  }
  assert.match(html, /role="tablist"[^>]*class="home-tabs"|class="home-tabs"[^>]*role="tablist"/);
  assert.doesNotMatch(html, /group-data-/);
  assert.equal((html.match(/role="tabpanel"/g) ?? []).length, 1);
  assert.deepEqual([...html.matchAll(/href="(\/kategori\/[^"]*)"/g)].map(match => match[1]), ["/kategori/alt-1", "/kategori/alt-2", "/kategori/alt-3"]);
});

test("HomeStatic keeps the home SEO text, links and tax note in the HTML (#1295)", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { HomeStatic } = await import("@/components/home-static");
  const about = renderToStaticMarkup(createElement(HomeStatic, { part: "about" }));
  assert.ok(about.includes("Yedek parça ve bakım ürünleri için online mağazan"));
  assert.ok(about.includes("Neden Getirbakim?"));
  assert.equal((about.match(/<article /g) ?? []).length, 9);
  assert.match(about, /href="\/katalog"/);
  // #1627: phones get the pre-sized 2.5 crop, wider screens the optimized banner.
  const { existsSync } = await import("node:fs");
  const { hasLocalMatch } = await import("next/dist/shared/lib/match-local-pattern");
  const { default: nextConfig } = await import("../next.config");
  const source = /<source media="\(max-width:767px\)" srcSet="([^"]+)" sizes="calc\(100vw - 30px\)" width="720" height="288"\/>/.exec(about);
  assert.ok(source, "the about image has a mobile <source>");
  const files = [...source[1].matchAll(/(\/media\/[^\s?]+\.webp)(?:\?\S*)? (\d+)w/g)];
  assert.deepEqual(files.map(match => match[2]), ["720", "1080"]);
  for (const [, file] of files) assert.ok(existsSync(`public${file}`), file);
  assert.match(about, /<img src="\/media\/site\/images\/Artboard_1-4\.jpg" [^>]*alt="Fren balataları[^"]*"/);
  assert.ok(hasLocalMatch(nextConfig.images!.localPatterns, "/media/site/images/Artboard_1-4.jpg"));
  assert.equal((renderToStaticMarkup(createElement(HomeStatic, { part: "help" })).match(/<a /g) ?? []).length, 4);
  const nav = renderToStaticMarkup(createElement(HomeStatic, { part: "nav", name: "Aksesuar", links: [["Paspas", "paspas-1"], ["Bagaj", "bagaj-2"]] }));
  assert.match(nav, /<nav aria-label="Aksesuar alt kategorileri"/);
  assert.deepEqual([...nav.matchAll(/href="([^"]*)"/g)].map(match => match[1]), ["/kategori/paspas-1", "/kategori/bagaj-2"]);
  const card = renderToStaticMarkup(createElement(HomeStatic, { part: "category", parent: "Aksesuar", name: "Paspas", slug: "paspas-1", image: null }));
  assert.match(card, /^<a [^>]*href="\/kategori\/paspas-1"/);
  assert.ok(card.includes("Paspas") && card.includes("Aksesuar"));
  const title = renderToStaticMarkup(createElement(HomeStatic, { part: "title", title: "Ürünleri keşfet", note: true, link: ["/katalog", "Tüm ürünler"] }));
  assert.equal(title.split("Fiyatlar KDV dahil · Kargo hariç").length - 1, 1);
  assert.match(title, /<h2 [^>]*>Ürünleri keşfet<\/h2>/);
  assert.match(title, /href="\/katalog">Tüm ürünler <svg/);
  const plain = renderToStaticMarkup(createElement(HomeStatic, { part: "title", title: "Popüler üreticiler", centered: true }));
  assert.doesNotMatch(plain, /KDV|<a /);
});

test("home static blocks and tabs source guards (#1295)", async () => {
  const { readFileSync } = await import("node:fs");
  const staticSource = readFileSync("src/components/home-static.tsx", "utf8");
  assert.ok(staticSource.startsWith('"use client";'));
  assert.equal((staticSource.match(/^export function /gm) ?? []).length, 1, "one client export: each one is its own module row in the payload");
  const page = readFileSync("src/app/(store)/page.tsx", "utf8");
  for (const text of ["Neden Getirbakim", "<nav", "<article", "TabsTrigger"]) assert.ok(!page.includes(text), `page.tsx still has ${text}`);
  const controls = readFileSync("src/components/home-controls.tsx", "utf8");
  assert.ok(controls.includes("useCategoryTree") && !controls.includes("<TabsTrigger") && !controls.includes("<TabsList"));
});

test("degradedRead falls back, stays silent for a shed read and logs once a minute per label (#1487)", async t => {
  const { degradedRead } = await import("@/modules/store/degraded-read");
  const { LoadShedError } = await import("@/lib/db-errors");
  const logged = t.mock.method(console, "error", () => {});
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  assert.deepEqual(await degradedRead("one", async () => { throw new Error("down"); }, ["fallback"]), ["fallback"]);
  assert.deepEqual(await degradedRead("one", () => { throw new Error("sync"); }, ["fallback"]), ["fallback"], "a synchronous throw degrades too");
  assert.equal(logged.mock.calls.length, 1, "the second failure of a label inside a minute is not logged again");
  assert.deepEqual(await degradedRead("two", async () => { throw new Error("down"); }, 0), 0);
  assert.equal(logged.mock.calls.length, 2, "another label logs");
  t.mock.timers.tick(60_001);
  await degradedRead("one", async () => { throw new Error("down"); }, 0);
  assert.equal(logged.mock.calls.length, 3, "after a minute the label logs again");
  assert.equal(await degradedRead("shed", async () => { throw new LoadShedError(); }, "shed fallback"), "shed fallback");
  assert.equal(logged.mock.calls.length, 3, "a shed read is silent");
  assert.equal(await degradedRead("ok", async () => "value", "fallback"), "value");
});

test("degradedRead hears rethrow first and lets it propagate (#1487)", async t => {
  t.mock.method(console, "error", () => {});
  const { degradedRead } = await import("@/modules/store/degraded-read");
  const seen: unknown[] = [];
  const bailout = new Error("bailout");
  await assert.rejects(degradedRead("rethrow", async () => { throw bailout; }, 1, error => { seen.push(error); throw error; }), bailout);
  assert.equal(seen.length === 1 && seen[0], bailout);
  const quiet = await degradedRead<number>("quiet", async () => { throw new Error("x"); }, 2, (error: unknown) => { seen.push(error); });
  assert.equal(quiet, 2);
  assert.equal(seen.length, 2);
});

test("the home page and chrome degrade through homeRead and getStoreCategoriesOrEmpty (#1487)", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync("src/app/(store)/page.tsx", "utf8");
  assert.ok(!page.includes("shedAsEmpty"));
  const wrapped = page.slice(page.indexOf("export default async function Home"));
  for (const read of ["getVehicleBrands", "catalogBrands", "getHomeProducts", "manufacturerDirectory", "getManufacturerLogos", "getCatalogProductImages", "getCatalogProductDetails", "getHomeProductCategories"]) {
    const calls = [...wrapped.matchAll(new RegExp(`${read}\\b`, "g"))].map(match => wrapped.slice(Math.max(0, match.index - 60), match.index));
    const uses = calls.length, inside = calls.filter(before => /^homeRead\(("[^"]*"|`[^`]*`),(\(\)=>)?$/.test(before.slice(before.lastIndexOf("homeRead(")))).length;
    assert.ok(uses > 0 && inside === uses, `${read} is read ${uses} times, ${inside} inside homeRead`);
  }
  assert.ok(wrapped.includes("getStoreCategoriesOrEmpty()") && !wrapped.includes("getStoreCategories()"));
  for (const file of ["src/components/layout/site-header.tsx", "src/components/site-footer.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.ok(source.includes("getStoreCategoriesOrEmpty()") && !/getStoreCategories\(\)/.test(source), `${file} degrades without categories`);
  }
});

test("CLI-reachable store reads do not import next/navigation (#1487)", async () => {
  const { readFileSync } = await import("node:fs");
  for (const file of ["categories.ts", "catalog.ts", "home.ts", "degraded-read.ts", "listing-load.ts", "search-suggestions.ts"]) {
    assert.ok(!readFileSync(`src/modules/store/${file}`, "utf8").includes("next/navigation"), `${file} must stay loadable outside the Next bundler`);
  }
  assert.ok(readFileSync("src/modules/store/categories-degraded.ts", "utf8").includes("next/navigation"));
});
