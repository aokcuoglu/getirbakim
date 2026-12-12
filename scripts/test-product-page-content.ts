// The product page's editorial blocks (#1757): part-type articles, brand notes and the data-built summary.
import test from "node:test";
import assert from "node:assert/strict";
import { partTypeArticle, partTypeByHead, partTypeByName, partTypeNoteNames } from "../src/content/part-type-notes";
import { brandGuide, brandNote, brandNoteKey, brandNoteKeys } from "../src/content/brand-notes";
import { guideCategoryLabels } from "../src/content/guides";
import { productSummary } from "../src/modules/store/product-summary";

const noteName = (article: ReturnType<typeof partTypeArticle>) => article && ("note" in article ? article.note.name : "fallback");

test("the deepest category with a note wins over its parents and the name", () => {
  assert.equal(noteName(partTypeArticle(["Filtreler", "Hava filtreleri"], "filtre", "Yağ filtresi")), "Hava filtresi");
  assert.equal(noteName(partTypeArticle(["Fren sistemi", "Fren diskleri"])), "Fren diski");
});

test("without a category the product name decides, Turkish letters or not, specific types first", () => {
  assert.equal(noteName(partTypeArticle([], undefined, "AMORTISOR UST BILYASI ON")), "Amortisör üst bilyası ve takozu");
  assert.equal(noteName(partTypeArticle([], undefined, "Ön Amortisör Sol")), "Amortisör");
  assert.equal(noteName(partTypeArticle([], undefined, "ÖN FREN BALATA TAKIMI")), "Fren balatası");
  assert.equal(noteName(partTypeArticle([], undefined, "DEBRIYAJ BASKI BALATA SETI")), "Debriyaj seti");
  assert.equal(noteName(partTypeArticle([], undefined, "SILECEK SUPURGESI 600MM")), "Silecek");
});

test("partTypeByName names the category and note a product name's keywords point at (#1940)", () => {
  assert.deepEqual(partTypeByName("Z ROT DEMIRI SAG")?.category, "Viraj askı rotları");
  assert.equal(partTypeByName("ROTBAŞI SOL")?.category, "Rot başları");
  assert.equal(partTypeByName("MOTOR KULAK TAKOZU")?.note.name, "Motor takozu");
  assert.equal(partTypeByName("Buji Kablosu Takımı"), null);
  assert.equal(partTypeByName(""), null);
});

test("partTypeByHead needs the keyword at the start of the name and no sub-part word (#1940)", () => {
  assert.equal(partTypeByHead("Z ROT DEMIRI SAG")?.category, "Viraj askı rotları");
  assert.equal(partTypeByHead("RIW ROTBASI SOL", "RIW")?.category, "Rot başları");
  assert.equal(partTypeByHead("MOTOR KULAK TAKOZU ON")?.category, "Motor takozları");
  assert.equal(partTypeByHead("ON FREN BALATASI")?.category, "Fren balataları");
  assert.equal(partTypeByHead("Sağ Z Rot Demiri")?.category, "Viraj askı rotları");
  assert.equal(partTypeByHead("ÖN ARKA SOL FREN DISKI")?.category, "Fren diskleri");
  assert.equal(partTypeByHead("SACHS BUJI", "SACHS")?.category, "Bujiler");
  for (const name of ["Viraj Demir Lastiği", "Alternatör Kayış Gergisi", "Balata Pimi", "ABS Halkası", "Mazot Filtre Kapağı", "İç Rotil", "Su Radyatör Hortumu",
    "Rotilli Salıncak", "Triger Zincir Gergisi", "Egzoz Motor Kulak Takozu", "TERMOSTAT GOVDESI", "MOTOR YAGI SOGUTUCUSU", "FREN DISKI KORUMA SACI",
    "BALATA SPREYI", "ROT MILI KORUGU", "LAMBDA SENSORU SOKETI", "BUJI KECESI", "Termostat Gövdesi", "Rot Mili Körüğü"])
    assert.equal(partTypeByHead(name), null, name);
});

test("a neighbouring part never gets the wrong article", () => {
  for (const name of ["Buji Kablosu Takımı", "Kalorifer Radyatörü", "Silecek Motoru", "Amortisör Körüğü", "Termostat Contası", "Bisiklet Fren Balatası"])
    assert.equal(partTypeArticle([], undefined, name), null, name);
});

test("no note: the top-level category's note, else nothing", () => {
  assert.equal(noteName(partTypeArticle(["Bilinmeyen"], "filtre")), "fallback");
  assert.equal(partTypeArticle(["Bilinmeyen"], "olmayan"), null);
});

test("articles carry no figure and link only known guide categories", () => {
  for (const name of partTypeNoteNames) {
    const article = partTypeArticle([name]);
    assert.ok(article && "note" in article, name);
    const { what, when, choose, guideCategory } = article.note;
    // Intervals and mileages come from the vehicle maker's plan, never from us (#646).
    assert.doesNotMatch(`${what} ${when} ${choose}`, /\d+\s*(km|ay|yıl|bin)\b/i, name);
    if (guideCategory) assert.ok(Object.hasOwn(guideCategoryLabels, guideCategory), name);
    assert.ok(article.guides.length <= 3);
  }
});

test("brand notes: spellings fold to one key; no figure or ranking claim", () => {
  assert.equal(brandNoteKey("Lemförder"), "LEMFORDER");
  assert.equal(brandNoteKey("ORİJİNAL"), "ORIJINAL");
  for (const brand of ["Lemförder", "febi bilstein", "BLUE PRINT", "MANN-FILTER", "Magneti Marelli", "ZF Sachs"]) assert.ok(brandNote(brand), brand);
  assert.equal(brandNote("KRAFTVOLL"), null);
  assert.equal(brandNote(""), null);
  for (const key of brandNoteKeys) assert.doesNotMatch(brandNote(key)!.text, /\d{4}|lider|en iyi|en büyük|dünyanın|numara bir/i, key);
});

test("the summary states only what the data holds", () => {
  const base = { title: "Hava filtresi", brand: "MAHLE", partNumber: "LX 1275", models: [], modelsFromDescription: false, referenceBrands: [], oemBrands: new Set<string>() };
  assert.deepEqual(productSummary(base), ["Hava filtresi, MAHLE tarafından LX 1275 parça numarasıyla üretilir."]);
  assert.match(productSummary({ ...base, original: true })[0], /araç üreticisinin LX 1275 numaralı orijinal parçasıdır/);
  const full = productSummary({ ...base, models: ["AUDI A8 (4E2, 4E8)", "AUDI A6 (4F2)", "AUDI A4", "AUDI A5"], referenceBrands: ["AUDI", "VW", "BOSCH"], oemBrands: new Set(["AUDI", "VW"]) });
  assert.match(full[1], /, .* ve 1 model daha yer alıyor/);
  assert.equal(full[1].split(";")[0].match(/ ve /g)?.length, 1);
  assert.equal(full[2], "2 araç üreticisinin OEM numarası ve 1 markanın muadil numarasıyla eşleşir.");
  assert.match(productSummary({ ...base, models: ["FIAT DOBLO"], modelsFromDescription: true })[1], /motor tipi doğrulanmadığından/);
});

test("the delivery and return dialogs print sections that exist in the reviewed text", async () => {
  const { legalDocument } = await import("../src/content/legal");
  const { readFileSync } = await import("node:fs");
  const page = readFileSync("src/app/(store)/urun/[id]/page.tsx", "utf8");
  const titles = new Set(legalDocument("teslimat-ve-iade")!.sections.map(section => section.title));
  const lists = [...page.matchAll(/const (?:delivery|return)Sections = \[([^\]]+)\]/g)].map(match => [...match[1].matchAll(/"([^"]+)"/g)].map(m => m[1]));
  assert.equal(lists.length, 2);
  for (const title of lists.flat()) assert.ok(titles.has(title), title);
});

test("a part type with its own guide shows it first and not twice", () => {
  const brake = partTypeArticle(["Fren balataları"]);
  assert.ok(brake && "primary" in brake);
  assert.equal(brake.primary?.slug, "fren-balatasi-ne-zaman-degisir-nasil-secilir");
  assert.ok(!brake.guides.some(guide => guide.slug === brake.primary?.slug));
  const wiper = partTypeArticle([], undefined, "Bosch silecek süpürgesi 600mm");
  assert.equal(wiper && "primary" in wiper && wiper.primary?.slug, "silecek-supurgesi-olcusu-nasil-bulunur");
  for (const name of ["BOSCH AEROTWIN ON CAM SILECEK SETI", "Bosch Ön Cam Silecek 600/450", "Aerotwin A 934 S"]) {
    const found = partTypeArticle([], undefined, name);
    assert.equal(found && "primary" in found && found.primary?.slug, "silecek-supurgesi-olcusu-nasil-bulunur", name);
  }
  assert.equal(noteName(partTypeArticle([], undefined, "SILECEK MOTORU ON")), null);
  const oilFilter = partTypeArticle(["Filtreler", "Yağ filtreleri"]);
  assert.equal(oilFilter && "primary" in oilFilter && oilFilter.primary?.slug, "yag-filtresi-ne-zaman-degisir");
  assert.ok(oilFilter && oilFilter.guides.length <= 2);
  assert.equal(oilFilter && "primaryExact" in oilFilter && oilFilter.primaryExact, true);
  const wiperPath = partTypeArticle(["Silecekler", "Arka silecekler"]);
  assert.ok(wiperPath && "primaryExact" in wiperPath);
  assert.equal(wiperPath.primaryExact, true);
  const noGuide = partTypeArticle(["Amortisörler"]);
  assert.ok(noGuide && "primaryExact" in noGuide);
  assert.equal(noGuide.primary, undefined);
  assert.equal(noGuide.primaryExact, false);
});

test("brand guides resolve through aliases only for brands with an article", () => {
  for (const name of ["MANN-FILTER", "Mann Filter", "MANN"]) assert.equal(brandGuide(name)?.slug, "mann-filter-markasi-ve-filtre-kodlari", name);
  assert.equal(brandGuide("BOSCH")?.slug, "bosch-yedek-parca-markasi");
  assert.equal(brandGuide("VALEO"), undefined);
  assert.equal(brandGuide(""), undefined);
});
