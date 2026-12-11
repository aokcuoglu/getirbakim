import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ArrowRight, BookOpen, CalendarCheck, CarFront, Check, ChevronDown, ChevronRight, CircleAlert, CircleCheck, ClipboardCheck, Clock, CreditCard, Factory, Headphones, Images, Info, Layers, LockKeyhole, MapPin, Package, PackageCheck, RotateCcw, Search, ShieldCheck, ShoppingCart, Trash2, Truck, Undo2, UserRound, Wrench, X } from "lucide-react";
import { CatalogCategoryChips } from "../src/components/catalog-category-chips";
import { CategoryCards } from "../src/components/category-cards";
import { SocialLinks } from "../src/components/social-links";
import { VehicleModelListView } from "../src/components/vehicle-model-list-view";
import { HomeProductCardView } from "../src/components/home-product-card-view";
import { StoreIcon } from "../src/components/site/store-icon";
import type { StoreCategory } from "../src/modules/store/category-tree";

// #642: the listing markup repeated per category carries named classes, not utility lists. A card or chip that grows
// back to its old size (~600 / ~330 bytes) fails here before the HTML does on a real page.
// next/image does not load under tsx, so the cards render with their icon; the image has its own class (checked below).
const css = readFileSync(new URL("../src/app/storefront.css", import.meta.url), "utf8");
const categories = Array.from({ length: 8 }, (_, index) => ({
  id: index + 1, slug: `kategori-${index + 1}`, name: `Kategori ${index + 1}`, imagePath: null,
})) as unknown as StoreCategory[];

const classesOf = (html: string) => new Set([...html.matchAll(/\sclass="([^"]*)"/g)].flatMap((match) => match[1].split(/\s+/)));
const defined = (name: string) => new RegExp(`\\.${name}\\s*[{,]`).test(css);

test("CategoryCards use named classes and stay small", () => {
  for (const variant of ["default", "related"] as const) {
    // The placeholder icon is lucide's svg, not the markup this guards.
    const html = renderToStaticMarkup(<CategoryCards categories={categories} variant={variant} />).replace(/<svg[\s\S]*?<\/svg>/g, "");
    const cards = html.split("<a ").slice(1);
    assert.equal(cards.length, 8);
    for (const card of cards) assert.ok(Buffer.byteLength(card) <= 420, `${variant} card ${Buffer.byteLength(card)} bytes`);
    for (const name of ["category-card", "category-card-image"]) assert.ok(classesOf(html).has(name), name);
    assert.equal(classesOf(html).has("category-card-related"), variant === "related");
  }
});

test("CatalogCategoryChips use the named chip class and stay small", () => {
  const html = renderToStaticMarkup(<CatalogCategoryChips categories={categories} />);
  const chips = html.split("<li ").slice(1);
  assert.equal(chips.length, 8);
  for (const chip of chips) assert.ok(Buffer.byteLength(chip) <= 190, `chip ${Buffer.byteLength(chip)} bytes`);
  assert.ok(classesOf(html).has("category-chip"));
});

test("every named listing class exists in storefront.css", () => {
  for (const name of ["facet-tree-link", "facet-trigger", "facet-search", "facet-search-input", "facet-options", "facet-options-open", "facet-options-folded",
    "category-card", "category-card-related", "category-card-image", "category-chip", "make-list-item", "model-family", "model-family-title", "model-family-list"]) {
    assert.ok(defined(name), `.${name} is missing from storefront.css`);
  }
});

test("the changed components keep no long utility list in a class literal", () => {
  for (const file of ["category-cards", "vehicle-model-list", "vehicle-model-list-view"]) {
    const source = readFileSync(new URL(`../src/components/${file}.tsx`, import.meta.url), "utf8");
    for (const match of source.matchAll(/className="([^"]*)"/g)) assert.ok(match[1].length <= 120, `${file}: ${match[1].slice(0, 60)}…`);
  }
});

test("the components use the named classes", () => {
  const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
  const controls = source("../src/components/catalog-controls.tsx");
  for (const name of ["facet-tree-link", "facet-trigger", "facet-options"]) assert.ok(controls.includes(name), `catalog-controls.tsx: ${name}`);
  assert.ok(source("../src/components/catalog-category-chips.tsx").includes("category-chip"));
  assert.ok(source("../src/app/(store)/katalog/catalog-view.tsx").includes("make-list-item"));
});

// #1133: the per-page shell (header, footer, 404) is named classes too; the checkout footer and the locale selects are gone from other pages.
const source = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

test("every named shell class exists in storefront.css", () => {
  for (const name of ["site-topbar-locale", "site-logo", "site-nav-robot", "site-nav-help", "site-nav-all", "site-nav-catalog", "site-nav-item", "site-nav-trigger", "tap-44",
    "sheet-account-row", "site-footer", "site-footer-grid", "site-footer-bar", "site-footer-bar-end", "footer-links", "footer-links-accent", "footer-group-title",
    "social-list", "social-link", "cookie-preferences", "store-not-found", "store-not-found-title", "store-not-found-text", "store-cta"]) {
    assert.ok(defined(name), `.${name} is missing from storefront.css`);
  }
});

test("SocialLinks use the named classes and stay small", () => {
  const html = renderToStaticMarkup(<SocialLinks />);
  assert.ok(classesOf(html).has("social-list") && classesOf(html).has("social-link"));
  assert.ok(Buffer.byteLength(html) <= 1300, `social links ${Buffer.byteLength(html)} bytes`);
});

test("the shell stays free of the heavy per-page parts", () => {
  assert.ok(!source("../src/components/layout/site-header.tsx").includes("@/components/site/select"), "site-header.tsx imports the Select");
  assert.ok(!source("../src/components/layout/store-route.tsx").includes("FooterVariants"), "store-route.tsx still has FooterVariants");
  assert.ok(!source("../src/app/(store)/not-found.tsx").includes("@/components/ui/button"), "not-found.tsx imports ui/button");
  assert.match(source("../src/components/site-footer.tsx"), /export async function CheckoutFooter/);
  assert.ok(source("../src/components/site-footer.tsx").includes('<RouteFrame except="checkout">'), "SiteFooter must keep except=\"checkout\" (double footer otherwise)");
  assert.ok(source("../src/app/(store)/siparis-olustur/layout.tsx").includes("<CheckoutFooter"), "siparis-olustur/layout.tsx must render CheckoutFooter");
});

// #1212: repeated lists and cards are client views fed finished props, so their markup goes out once (HTML) instead of
// twice (HTML and the RSC payload). The server components only build the props.
test("VehicleModelListView renders the families and links to the model pages", () => {
  const html = renderToStaticMarkup(<VehicleModelListView makeSlug="volkswagen" sections={[{ id: "vehicle-models", title: "Volkswagen modelleri", families: [
    ["Golf", [["golf-8", "Golf VIII", "2019–günümüz"], ["golf-7", "Golf VII", "2012–2020"]]],
    ["Passat", [["passat-b8", "Passat B8", ""]]],
    ["Polo", [["polo-6", "Polo VI", "2017–günümüz"]]],
  ] }]} />);
  assert.equal(html.split('class="model-family"').length - 1, 3);
  assert.equal(html.split('class="model-link"').length - 1, 4);
  assert.deepEqual([...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]),
    ["/yedek-parca/volkswagen/golf-8", "/yedek-parca/volkswagen/golf-7", "/yedek-parca/volkswagen/passat-b8", "/yedek-parca/volkswagen/polo-6"]);
  assert.ok(html.includes('<h2 id="vehicle-models"') && html.includes('<h3 class="model-family-title">Golf</h3>'));
  // No years, no empty span.
  assert.ok(html.includes(">Passat B8</a>"));
});

test("VehicleModelListView with a category links to the model x category pages and carries the className (#1706)", () => {
  const html = renderToStaticMarkup(<VehicleModelListView makeSlug="volkswagen" categorySlug="silecek" className="max-[768px]:order-2" sections={[{ id: "vehicle-models", title: "Volkswagen modeline göre Silecek", families: [
    ["Golf", [["golf-8", "Golf VIII", "2019–günümüz"], ["golf-7", "Golf VII", "2012–2020"]]],
  ] }]} />);
  assert.deepEqual([...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]),
    ["/kategori/silecek/volkswagen/golf-8", "/kategori/silecek/volkswagen/golf-7"]);
  assert.ok(html.includes("max-[768px]:order-2") && html.includes("mb-8"));
});

test("a collapsed VehicleModelListView wraps the families in a closed <details> with the links in the HTML; the pick variant has none (#1709)", () => {
  const sections = [{ id: "vehicle-models", title: "Filtre için Volkswagen modelini seç", families: [
    ["Golf", [["golf-8", "Golf VIII", "2019–günümüz"], ["golf-7", "Golf VII", "2012–2020"]]],
    ["Polo", [["polo-6", "Polo VI", ""]]],
  ] }] satisfies Parameters<typeof VehicleModelListView>[0]["sections"];
  const collapsed = renderToStaticMarkup(<VehicleModelListView collapsed makeSlug="volkswagen" categorySlug="filtre" sections={sections} />);
  assert.ok(collapsed.includes("<details") && !collapsed.includes("<details open"), "closed by default");
  assert.ok(collapsed.includes("<summary") && collapsed.includes("3 nesil"), "the summary carries the number of generations");
  assert.equal(collapsed.split("<h2").length - 1, 1, "one h2 per section");
  assert.deepEqual([...collapsed.matchAll(/href="([^"]*)"/g)].map((match) => match[1]),
    ["/kategori/filtre/volkswagen/golf-8", "/kategori/filtre/volkswagen/golf-7", "/kategori/filtre/volkswagen/polo-6"]);
  const pick = renderToStaticMarkup(<VehicleModelListView makeSlug="volkswagen" categorySlug="silecek" sections={sections} />);
  assert.ok(!pick.includes("<details") && !pick.includes("<summary"));
});

test("the listing views are client components and their server adapters render no markup of their own", () => {
  for (const file of ["vehicle-model-list-view", "catalog-product-card", "home-product-card-view"]) {
    assert.ok(source(`../src/components/${file}.tsx`).startsWith('"use client";'), `${file}.tsx must start with "use client"`);
  }
  for (const file of ["catalog-product", "home-product-card", "vehicle-model-list"]) {
    const text = source(`../src/components/${file}.tsx`);
    assert.ok(!text.includes("<article") && !text.includes("<section"), `${file}.tsx renders markup on the server`);
    assert.ok(!text.startsWith('"use client"'), `${file}.tsx must stay a server component`);
  }
});

// #1295: the home category tabs are Base UI's Tabs.List / Tabs.Tab with named classes, not the TabsTrigger class list.
test("the home tab classes exist in storefront.css", () => {
  for (const name of ["home-tabs", "home-tab"]) assert.ok(defined(name), `.${name} is missing from storefront.css`);
  // The list's overflow-x clips everything outside a tab, so the focus outline must be drawn inside it.
  assert.match(css, /\.home-tab \{[^}]*focus-visible:-outline-offset-2/, ".home-tab focus outline must be inset");
  assert.ok(source("../src/components/home-controls.tsx").includes('className="home-tab"'), "home-controls.tsx: home-tab");
});

test("HomeProductCardView keeps the home card markup", () => {
  const priced = renderToStaticMarkup(<HomeProductCardView model={{ href: "/urun/a-1", name: "Yağ Filtresi 123", title: "Yağ Filtresi BOSCH 123", brand: "BOSCH", categoryHref: "/kategori/filtre",
    categoryName: "Filtreler", amount: "900,00 ₺", regular: "1.350,00 ₺", campaignWindow: "10 Aralık 2026 – 20 Aralık 2026 23:59" }} />);
  assert.ok(priced.startsWith('<article class="home-card">'));
  for (const name of ["home-card-image", "home-card-text", "home-card-category", "home-card-title", "home-card-price", "home-card-amount", "home-card-regular", "home-card-note"]) {
    assert.ok(classesOf(priced).has(name), name);
  }
  for (const text of ['href="/kategori/filtre">Filtreler</a>', '<span class="product-card-brand">BOSCH</span>', 'title="Yağ Filtresi BOSCH 123" href="/urun/a-1">Yağ Filtresi 123</a>', "900,00 ₺", "Önceki fiyat: </span>1.350,00 ₺", "Kampanya 10 Aralık 2026 – 20 Aralık 2026 23:59"]) {
    assert.ok(priced.includes(text), text);
  }
  const plain = renderToStaticMarkup(<HomeProductCardView model={{ href: "/urun/a-1", name: "T", title: "T", categoryHref: "/katalog", categoryName: "Yedek parçalar", amount: "900,00 ₺" }} />);
  assert.ok(!plain.includes("<s ") && !plain.includes("Önceki fiyat"), "no struck-through price without a lawful reference (#1872)");
  assert.ok(!source("../src/components/catalog-product-card.tsx").includes("product-card-maker"), "the brand row replaced the image chip (#1865)");
  assert.ok(!priced.includes("KDV") && !classesOf(priced).has("home-card-tax"), "the tax note is once per section, not per card");
  const unavailable = renderToStaticMarkup(<HomeProductCardView model={{ href: "/urun/a-1", name: "T", title: "T", categoryHref: "/katalog", categoryName: "Yedek parçalar",
    note: { text: "Şu an tedarik edilemiyor · Gelince haber ver", href: "/urun/a-1#haber-ver" } }} />);
  assert.ok(unavailable.includes('<a class="home-card-note home-card-note-link" href="/urun/a-1#haber-ver">Şu an tedarik edilemiyor · Gelince haber ver</a>'));
  assert.ok(!classesOf(unavailable).has("home-card-amount") && !classesOf(unavailable).has("home-card-tax"));
  const noPrice = renderToStaticMarkup(<HomeProductCardView model={{ href: "/urun/a-1", name: "T", title: "T", categoryHref: "/katalog", categoryName: "Yedek parçalar",
    note: { text: "Fiyat bilgisi güncelleniyor" } }} />);
  assert.ok(noPrice.includes('<span class="home-card-note">Fiyat bilgisi güncelleniyor</span>'));
});

// #1213: the wrapper only moves the client boundary; the server HTML must stay lucide's own.
test("StoreIcon renders lucide's own markup", () => {
  const direct = {
    "arrow-right": ArrowRight, "car-front": CarFront, "chevron-right": ChevronRight, "circle-alert": CircleAlert, "circle-check": CircleCheck,
    "clipboard-check": ClipboardCheck, "credit-card": CreditCard, headphones: Headphones, info: Info, package: Package, "package-check": PackageCheck,
    "rotate-ccw": RotateCcw, search: Search, "shield-check": ShieldCheck, truck: Truck, "user-round": UserRound, wrench: Wrench, x: X,
    "calendar-check": CalendarCheck, check: Check, "chevron-down": ChevronDown, clock: Clock, images: Images, layers: Layers, "lock-keyhole": LockKeyhole,
    "map-pin": MapPin, "shopping-cart": ShoppingCart, "trash-2": Trash2, "undo-2": Undo2, "book-open": BookOpen, factory: Factory,
  };
  for (const [name, Icon] of Object.entries(direct) as [keyof typeof direct, typeof Search][]) {
    assert.equal(renderToStaticMarkup(<StoreIcon name={name} size={22} className="shrink-0 text-primary" />), renderToStaticMarkup(<Icon size={22} className="shrink-0 text-primary" />), name);
  }
  assert.equal(renderToStaticMarkup(<StoreIcon name="truck" size={25} strokeWidth={1.25} className="shrink-0" />), renderToStaticMarkup(<Truck size={25} strokeWidth={1.25} className="shrink-0" />));
  assert.equal(renderToStaticMarkup(<StoreIcon name="circle-alert" size={22} className="fill-[#f0a020] text-white" />), renderToStaticMarkup(<CircleAlert size={22} className="fill-[#f0a020] text-white" />));
  assert.ok(renderToStaticMarkup(<StoreIcon name="x" />).includes('aria-hidden="true"'), "decorative by default");
  const source = readFileSync(new URL("../src/components/site/store-icon.tsx", import.meta.url), "utf8");
  assert.ok(source.startsWith('"use client"'));
  const mapped = source.match(/const icons = \{([\s\S]*?)\} as const/)?.[1].split("\n").filter((line) => /^\s+\S+: \w+,$/.test(line)).length;
  assert.equal(mapped, Object.keys(direct).length, "every icon in store-icon.tsx is covered by the markup comparison");
  assert.equal(source.match(/^export\s/gm)?.length, 1, "one client export: each extra one is another module row in the flight");
});
