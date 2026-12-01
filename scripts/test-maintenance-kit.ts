import { test } from "node:test";
import assert from "node:assert/strict";
import { kitContentLine, kitCountLabel, kitDefaultCandidateId, kitImageHref, kitImageLayout, kitImageSize, kitKindLabel, kitName, kitPackages, kitSlots, kitTierPicks, matchingPackage,
  maxKitImageItems, oilPackLitres, oilPackQuantity, orderSlotKeys, type KitSlotKey } from "../src/modules/store/maintenance-kit";

test("count labels follow vowel harmony and upper-case for the headline", () => {
  assert.equal(kitCountLabel(2), "2'li");
  assert.equal(kitCountLabel(3), "3'lü");
  assert.equal(kitCountLabel(4), "4'lü");
  assert.equal(kitCountLabel(5), "5'li");
  assert.equal(kitCountLabel(6), "6'lı");
  assert.equal(kitCountLabel(3, true), "3'LÜ");
  assert.equal(kitCountLabel(5, true), "5'Lİ");
});

test("packages grow from the 3-piece filter set and are recognised from any slot order", () => {
  assert.deepEqual(kitPackages.map(pack => pack.size), [3, 4, 5]);
  assert.equal(matchingPackage(["cabinFilter", "airFilter", "oilFilter"])?.size, 3);
  assert.equal(matchingPackage(["oilFilter", "airFilter", "cabinFilter", "fuelFilter", "engineOil"])?.size, 5);
  assert.equal(matchingPackage(["oilFilter", "airFilter"]), null);
  assert.equal(matchingPackage(["oilFilter", "airFilter", "cabinFilter", "hydraulicFilter"]), null);
  assert.deepEqual(orderSlotKeys(["engineOil", "airFilter", "oilFilter"]), ["oilFilter", "airFilter", "engineOil"]);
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

type Offer = { id: string; brand: string; priceKurus: number; suggestedQuantity: number; brandClass: string | null };
const offer = (id: string, brand: string, priceKurus: number, brandClass: string | null = null, suggestedQuantity = 1): Offer => ({ id, brand, priceKurus, suggestedQuantity, brandClass });
const picked = (offers: Offer[]) => kitTierPicks(offers).map(pick => `${pick.tier}:${pick.candidate.id}`);

test("tiers take the cheapest product of each brand class", () => {
  const picks = picked([offer("a", "A", 900, "Premium"), offer("b", "B", 300, "Budget"), offer("c", "C", 500, "Price/Performance"), offer("d", "D", 700, "Premium"), offer("e", "E", 400, "Budget"), offer("f", "F", 600, "Price/Performance")]);
  assert.deepEqual(picks, ["economy:b", "choice:c", "premium:d"]);
});

test("tiers without a brand class fall back to price between the tiers already picked", () => {
  // Only Premium is classed: economy is the cheapest brand, choice the lower median of what lies between.
  assert.deepEqual(picked([offer("a", "A", 100), offer("b", "B", 200), offer("c", "C", 300), offer("d", "D", 400), offer("p", "P", 500, "Premium"), offer("x", "X", 900)]), ["economy:a", "choice:c", "premium:p"]);
  // Economy is classed: premium takes the dearest brand, choice sits between.
  assert.deepEqual(picked([offer("e", "E", 200, "Budget"), offer("a", "A", 250), offer("b", "B", 300), offer("c", "C", 800)]), ["economy:e", "choice:a", "premium:c"]);
});

test("unclassed slots fill one, two, then three tiers by brand count", () => {
  assert.deepEqual(picked([offer("a", "A", 100), offer("a2", "A", 150)]), ["economy:a"]);
  assert.deepEqual(picked([offer("a", "A", 100), offer("b", "B", 200)]), ["economy:a", "premium:b"]);
  assert.deepEqual(picked([offer("a", "A", 100), offer("b", "B", 200), offer("c", "C", 300)]), ["economy:a", "choice:b", "premium:c"]);
  assert.deepEqual(picked([1, 2, 3, 4, 5].map(n => offer(`o${n}`, `B${n}`, n * 100))), ["economy:o1", "choice:o3", "premium:o5"]);
  assert.deepEqual(picked([]), []);
});

test("a product or brand is never picked twice and an unknown class counts as none", () => {
  const picks = kitTierPicks([offer("a", "A", 100, "Budget"), offer("a2", "A", 200, "Premium"), offer("b", "B", 300, "Gold")]);
  assert.deepEqual(picks.map(pick => pick.candidate.id), ["a", "b"]);
  assert.equal(new Set(picks.map(pick => pick.candidate.brand)).size, picks.length);
});

test("engine oil tiers rank by the set cost, not the pack price", () => {
  // Five 1 L packs cost more than one 5 L pack.
  const picks = kitTierPicks([offer("small", "A", 400, null, 5), offer("big", "B", 1500, null, 1)]);
  assert.deepEqual(picks.map(pick => `${pick.tier}:${pick.candidate.id}`), ["economy:big", "premium:small"]);
});

test("the default is the choice pick, else the first tier, else nothing", () => {
  assert.equal(kitDefaultCandidateId(kitTierPicks([offer("a", "A", 100), offer("b", "B", 200), offer("c", "C", 300)])), "b");
  assert.equal(kitDefaultCandidateId(kitTierPicks([offer("a", "A", 100)])), "a");
  assert.equal(kitDefaultCandidateId([]), null);
});
