import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { kitBrandClassNote, kitContentLine, kitCountLabel, kitDefaultCandidateId, kitImageHref, kitImageLayout, kitImageSize, kitKindLabel, filterKitCandidates, initialKitSlots, kitBuilderSlotKeys, kitName, kitPackages, kitPageState, kitSlots, kitTierPicks, nextKitSlot, resolveKitBrandClass,
  maxKitImageItems, oilPackLitres, oilPackLitresOf, oilPackQuantity, orderSlotKeys, type KitSlotKey } from "../src/modules/store/maintenance-kit";
import type { SpecOverride } from "../src/modules/store/product-spec-display";

test("count labels follow vowel harmony and upper-case for the headline", () => {
  assert.equal(kitCountLabel(2), "2'li");
  assert.equal(kitCountLabel(3), "3'lü");
  assert.equal(kitCountLabel(4), "4'lü");
  assert.equal(kitCountLabel(5), "5'li");
  assert.equal(kitCountLabel(6), "6'lı");
  assert.equal(kitCountLabel(3, true), "3'LÜ");
  assert.equal(kitCountLabel(5, true), "5'Lİ");
});

test("packages grow from the 3-piece filter set and slots keep kit order", () => {
  assert.deepEqual(kitPackages.map(pack => pack.size), [3, 4, 5]);
  assert.deepEqual(orderSlotKeys(["engineOil", "airFilter", "oilFilter"]), ["oilFilter", "airFilter", "engineOil"]);
  // A one-shot iterator (the builder passes a Map's keys) must keep every key, not only the first (#1957).
  assert.deepEqual(orderSlotKeys(new Map<KitSlotKey, number>([["engineOil", 1], ["airFilter", 2], ["oilFilter", 3]]).keys()), ["oilFilter", "airFilter", "engineOil"]);
});

test("the builder offers five slots and never the hydraulic filter", () => {
  assert.equal(kitBuilderSlotKeys.length, 5);
  assert.ok(!kitBuilderSlotKeys.includes("hydraulicFilter"));
  assert.ok(kitSlots.some(slot => slot.key === "hydraulicFilter"));
});

test("a kit starts with the package's slots that have products, else the four filters", () => {
  const all: KitSlotKey[] = ["oilFilter", "airFilter", "cabinFilter", "fuelFilter", "hydraulicFilter", "engineOil"];
  assert.deepEqual(initialKitSlots(all), ["oilFilter", "airFilter", "cabinFilter", "fuelFilter"]);
  assert.deepEqual(initialKitSlots(["engineOil", "airFilter", "oilFilter"]), ["oilFilter", "airFilter"]);
  assert.deepEqual(initialKitSlots(all, 3), ["oilFilter", "airFilter", "cabinFilter"]);
  assert.deepEqual(initialKitSlots(all, 4), ["oilFilter", "airFilter", "cabinFilter", "fuelFilter"]);
  assert.deepEqual(initialKitSlots(all, 5), ["oilFilter", "airFilter", "cabinFilter", "fuelFilter", "engineOil"]);
  assert.deepEqual(initialKitSlots(all.filter(key => key !== "engineOil"), 5), ["oilFilter", "airFilter", "cabinFilter", "fuelFilter"]);
  assert.deepEqual(initialKitSlots(["hydraulicFilter"]), []);
  assert.deepEqual(initialKitSlots([], 5), []);
});

test("the next slot to open skips confirmed ones and wraps around", () => {
  const active: KitSlotKey[] = ["oilFilter", "airFilter", "cabinFilter"];
  assert.equal(nextKitSlot(active, new Set(["oilFilter"]), "oilFilter"), "airFilter");
  assert.equal(nextKitSlot(active, new Set(["oilFilter", "airFilter"]), "oilFilter"), "cabinFilter");
  assert.equal(nextKitSlot(active, new Set(["airFilter", "cabinFilter", "oilFilter"]), "cabinFilter"), null);
  assert.equal(nextKitSlot(active, new Set(["airFilter", "cabinFilter"]), "cabinFilter"), "oilFilter");
  assert.equal(nextKitSlot(active, new Set(["oilFilter", "airFilter", "cabinFilter"]), "oilFilter"), null);
  assert.equal(nextKitSlot([], new Set(), "oilFilter"), null);
});

test("the product search folds Turkish letters and needs every word", () => {
  const items = [{ brand: "MANN-FILTER", name: "C 25 114 Hava Filtresi" }, { brand: "BOSCH", name: "Yağ Filtresi 0 451" }, { brand: "FİLTRON", name: "Polen Filtresi" }];
  assert.deepEqual(filterKitCandidates(items, "mann").map(item => item.brand), ["MANN-FILTER"]);
  assert.deepEqual(filterKitCandidates(items, "YAG filtre").map(item => item.brand), ["BOSCH"]);
  assert.deepEqual(filterKitCandidates(items, "filtron polen").map(item => item.brand), ["FİLTRON"]);
  assert.deepEqual(filterKitCandidates(items, "bosch hava"), []);
  assert.deepEqual(filterKitCandidates(items, "  ").map(item => item.brand), ["MANN-FILTER", "BOSCH", "FİLTRON"]);
  assert.deepEqual(filterKitCandidates(items, "yok"), []);
});

test("kit kind, content line and name", () => {
  const filters: KitSlotKey[] = ["oilFilter", "airFilter", "cabinFilter"];
  assert.equal(kitKindLabel(filters), "Filtre Seti");
  assert.equal(kitKindLabel([...filters, "engineOil"]), "Bakım Seti");
  assert.equal(kitContentLine(filters), "HAVA-YAĞ-POLEN");
  assert.equal(kitContentLine(["fuelFilter", "oilFilter", "engineOil"]), "YAĞ-YAKIT-MOTOR YAĞI");
  assert.equal(kitName("Fiat Tipo 1.4 2018", filters), "Fiat Tipo 1.4 2018 3'lü Filtre Seti");
  assert.equal(kitName(null, [...filters, "fuelFilter", "engineOil"]), "5'li Bakım Seti");
});

test("every slot has a distinct Trodo category and a part-art kind", () => {
  assert.equal(new Set(kitSlots.map(slot => slot.categoryId)).size, kitSlots.length);
  assert.deepEqual(kitSlots.map(slot => slot.categoryId).sort((a, b) => a - b), [242, 243, 244, 245, 246, 957]);
  for (const slot of kitSlots) assert.ok(["filter", "oil"].includes(slot.art), slot.key);
});

test("oil pack litres are read from product names", () => {
  assert.equal(oilPackLitres("CASTROL EDGE 5W-30 LL 4L"), 4);
  assert.equal(oilPackLitres("SHELL HELIX ULTRA 5W40 1 LT"), 1);
  assert.equal(oilPackLitres("MOTUL 8100 X-CESS 5W40 5 Litre"), 5);
  assert.equal(oilPackLitres("ELF EVOLUTION 900 SXR 5W30 4X1L"), 4);
  assert.equal(oilPackLitres("TOTAL QUARTZ 9000 5W40 0,5 L"), 0.5);
  assert.equal(oilPackLitres("MOBIL SUPER 3000 5W-30 208L"), 208);
  assert.equal(oilPackLitres("MOTOR YAĞI 5W30"), null);
  // "5W40" or part numbers must not read as litres.
  assert.equal(oilPackLitres("YAG FILTRESI W 712/95"), null);
});

test("oil pack quantity covers the capacity and falls back to one pack", () => {
  assert.equal(oilPackQuantity(4.3, 1), 5);
  assert.equal(oilPackQuantity(4.0, 4), 1);
  assert.equal(oilPackQuantity(4.5, 4), 2);
  assert.equal(oilPackQuantity(5.4, 5), 2);
  assert.equal(oilPackQuantity(4.5, null), 1);
  assert.equal(oilPackQuantity(0, 1), 1);
  assert.equal(oilPackQuantity(500, 1), 99);
});

test("image href keeps the given order and at most the layout's items", () => {
  const ids = Array.from({ length: maxKitImageItems + 2 }, (_, index) => `id${index}`);
  assert.equal(kitImageHref(["b", "a"]), "/api/bakim-seti/gorsel?urun=b,a");
  assert.equal(kitImageHref(ids), `/api/bakim-seti/gorsel?urun=${ids.slice(0, maxKitImageItems).join(",")}`);
});

test("image layout is deterministic, inside the canvas and never overlapping", () => {
  for (let count = 1; count <= maxKitImageItems; count++) {
    const layout = kitImageLayout(count);
    assert.deepEqual(layout, kitImageLayout(count));
    assert.equal(layout.cells.length, count);
    const boxes = [layout.panel, ...layout.cells];
    for (const box of boxes) {
      assert.ok(box.x >= 0 && box.y >= 0 && box.width > 100 && box.height > 100, JSON.stringify(box));
      assert.ok(box.x + box.width <= kitImageSize && box.y + box.height <= kitImageSize, JSON.stringify(box));
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      assert.ok(!overlap, `boxes ${i} and ${j} overlap for ${count} items`);
    }
  }
  assert.deepEqual(kitImageLayout(0).cells.length, 1);
  assert.deepEqual(kitImageLayout(99).cells.length, maxKitImageItems);
});

type Offer = { id: string; brand: string; priceKurus: number; packsNeeded: number; maxQuantity: number; brandClass: string | null };
const offer = (id: string, priceKurus: number, brandClass: string | null = null, packsNeeded = 1, maxQuantity = 99): Offer => ({ id, brand: id.toUpperCase(), priceKurus, packsNeeded, maxQuantity, brandClass });
const picked = (offers: Offer[]) => kitTierPicks(offers).map(pick => `${pick.tier}:${pick.candidate.id}`);

test("tiers are ranked by price even when every brand is Premium", () => {
  assert.deepEqual(picked([offer("c", 300, "Premium"), offer("a", 100, "Premium"), offer("b", 200, "Premium")]), ["economy:a", "choice:b", "premium:c"]);
  assert.deepEqual(picked([offer("a", 100, "Premium"), offer("b", 200), offer("c", 300)]), ["economy:a", "choice:b", "premium:c"]);
});

test("a Budget brand is never Premium", () => {
  const picks = picked([offer("a", 100, "Budget"), offer("b", 300), offer("c", 900, "Budget")]);
  assert.deepEqual(picks, ["economy:a", "premium:b"]);
  assert.ok(!picks.includes("premium:c"));
  assert.deepEqual(picked([offer("a", 100), offer("b", 200, "Budget")]), ["economy:a", "choice:b"]);
  assert.deepEqual(picked([offer("a", 100), offer("b", 200)]), ["economy:a", "premium:b"]);
});

test("Price/Performance is preferred for the choice tier", () => {
  assert.deepEqual(picked([offer("a", 100, "Budget"), offer("b", 200), offer("c", 300, "Price/Performance"), offer("d", 400), offer("e", 500, "Premium")]), ["economy:a", "choice:c", "premium:e"]);
});

test("one brand gives Ekonomik only; one product per brand", () => {
  assert.deepEqual(picked([offer("a", 100)]), ["economy:a"]);
  assert.deepEqual(picked([{ ...offer("a", 100), id: "a1" }, { ...offer("a", 50), id: "a2" }]), ["economy:a2"]);
  assert.deepEqual(picked([]), []);
});

test("engine oil ranks by uncapped packs and leaves out stock-short products", () => {
  // Five 1 L packs cost more than one 5 L pack.
  assert.deepEqual(picked([offer("small", 400, null, 5), offer("big", 1500, null, 1)]), ["economy:big", "premium:small"]);
  // "short" is cheapest but cannot cover 5 packs from stock.
  assert.deepEqual(picked([offer("short", 100, null, 5, 2), offer("a", 300, null, 5), offer("b", 400, null, 5)]), ["economy:a", "premium:b"]);
  // Nothing covers the capacity: everything stays.
  assert.deepEqual(picked([offer("a", 100, null, 5, 1), offer("b", 200, null, 5, 1)]), ["economy:a", "premium:b"]);
});

test("tier costs never decrease from economy to premium", () => {
  let seed = 12345;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const classes = [null, "Budget", "Price/Performance", "Premium", "Gold"];
  for (let round = 0; round < 500; round++) {
    const offers = Array.from({ length: Math.floor(next() * 8) }, (_, index) => offer(`b${index}`, 1 + Math.floor(next() * 50) * 100, classes[Math.floor(next() * classes.length)], 1 + Math.floor(next() * 5), 1 + Math.floor(next() * 6)));
    const picks = kitTierPicks(offers);
    const costs = picks.map(pick => pick.candidate.priceKurus * pick.candidate.packsNeeded);
    assert.deepEqual(costs, [...costs].sort((a, b) => a - b));
    assert.equal(new Set(picks.map(pick => pick.candidate.id)).size, picks.length);
    assert.equal(new Set(picks.map(pick => pick.candidate.brand)).size, picks.length);
    const usable = offers.filter(item => item.maxQuantity >= item.packsNeeded), pool = usable.length ? usable : offers;
    if (new Set(pool.map(item => item.brand)).size >= 3 && picks.length < 3) assert.ok(pool.some(item => item.brandClass === "Budget"), "fewer than three tiers only with Budget brands");
  }
});

test("the default is the choice pick, else the first tier, else nothing", () => {
  assert.equal(kitDefaultCandidateId(kitTierPicks([offer("a", 100), offer("b", 200), offer("c", 300)])), "b");
  assert.equal(kitDefaultCandidateId(kitTierPicks([offer("a", 100)])), "a");
  assert.equal(kitDefaultCandidateId([]), null);
});

test("a brand-class note shows only when the class belongs to another tier", () => {
  assert.equal(kitBrandClassNote("premium", "Premium"), null);
  assert.equal(kitBrandClassNote("choice", "Price/Performance"), null);
  assert.equal(kitBrandClassNote("economy", "Budget"), null);
  assert.equal(kitBrandClassNote("choice", "Budget"), "Marka sınıfı: Ekonomik");
  assert.equal(kitBrandClassNote("premium", "Price/Performance"), "Marka sınıfı: Fiyat/Performans");
  assert.equal(kitBrandClassNote("economy", "Premium"), "Marka sınıfı: Premium");
  assert.equal(kitBrandClassNote("choice", null), null);
  assert.equal(kitBrandClassNote("choice", "Unknown"), null);
});

test("the brand class resolves override, own, curated tier, brand majority in that order", () => {
  const set: SpecOverride[] = [{ action: "set", key: "Brand class", value: "Budget" }];
  const hide: SpecOverride[] = [{ action: "hide", key: "Brand class", value: null }];
  const resolve = (own: string | null, overrides: SpecOverride[], curated: string | null, majority: string | null) => resolveKitBrandClass({ own, overrides, curated, majority });
  assert.equal(resolve("Premium", set, "Premium", "Premium"), "Budget");
  assert.equal(resolve("Premium", [], "Budget", "Budget"), "Premium");
  assert.equal(resolve(null, [], "Price/Performance", "Premium"), "Price/Performance");
  assert.equal(resolve(null, [], null, "Premium"), "Premium");
  assert.equal(resolve(null, [], null, null), null);
  assert.equal(resolve("Premium", hide, "Budget", "Premium"), "Budget");
  assert.equal(resolve("Premium", hide, null, "Budget"), "Budget");
  assert.equal(resolve("Premium", hide, null, null), null);
  assert.equal(resolve("Unknown", [], "Budget", "Premium"), "Budget", "an own value no tier knows places nothing");
  assert.equal(resolve("Premium", [{ action: "set", key: "Brand class", value: "Fancy" }], null, "Budget"), "Budget", "so does an admin value no tier knows");
});

test("a plain \"motor yağı\" title reads its pack size from the description", () => {
  assert.equal(oilPackLitresOf({ name: "MOTOR YAGI", description: "20W50 4 LITRE" }), 4);
  assert.equal(oilPackLitresOf({ name: "Motor Yağı", description: "5W-30 1LT" }), 1);
  assert.equal(oilPackLitresOf({ name: "MOTOR YAGI", description: "5W-30 BULK" }), null);
  // A multi-pack in a description is the box configuration, not a pack size.
  assert.equal(oilPackLitresOf({ name: "MOTOR YAGI", description: "5W-30 12X1L TU" }), null);
  assert.equal(oilPackLitresOf({ name: "MOTOR YAGI", description: "10W-40 4X5L TU" }), null);
  // A descriptive name never reads the description.
  assert.equal(oilPackLitresOf({ name: "CASTROL EDGE 5W-30 4L", description: "1 LITRE" }), 4);
  assert.equal(oilPackLitresOf({ name: "CASTROL EDGE 5W-30", description: "1 LITRE" }), null);
});

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the builder is an accordion with the tier cards and a Sizin Tercihiniz card, not package cards or per-slot dead ends", () => {
  const builder = source("src/app/(store)/bakim-robotu/kit-builder.tsx");
  assert.ok(!builder.includes("kitPackages"));
  assert.ok(!builder.includes("ürün yok)"));
  assert.ok(builder.includes("aria-expanded") && builder.includes("aria-controls"));
  assert.ok(builder.includes("Sizin Tercihiniz") && builder.includes('aria-haspopup="dialog"'));
  assert.ok(builder.includes("Sete ekle") && builder.includes("Setten çıkar"));
  assert.ok(!builder.includes("SlotChips") && !builder.includes("kısayol"));
  assert.ok(!builder.includes("Diğer markalar"));
  assert.ok(!source("src/app/(store)/bakim-robotu/page.tsx").toLowerCase().includes("hidrolik"));
});

test("the vehicle sheet drops save-without-engine when the engine is required", () => {
  assert.ok(source("src/components/garage/vehicle-sheet.tsx").includes("onClick={saveModel}") && source("src/components/garage/vehicle-sheet.tsx").includes("requireEngine\n    ? <Button"));
});

test("the kit page state follows the vehicle: parts, engine question, pick again, nothing to list, no vehicle", () => {
  const base = { hasVehicle: true, typeId: null, hasParts: false, hasEngineRef: false };
  assert.equal(kitPageState({ ...base, typeId: "7", hasParts: true }), "ready");
  assert.equal(kitPageState({ ...base, typeId: "7" }), "noParts");
  assert.equal(kitPageState({ ...base, hasEngineRef: true }), "engine");
  assert.equal(kitPageState(base), "stale");
  assert.equal(kitPageState({ ...base, hasVehicle: false }), "none");
  // A type with parts wins over any engine reference.
  assert.equal(kitPageState({ ...base, typeId: "7", hasParts: true, hasEngineRef: true }), "ready");
});
