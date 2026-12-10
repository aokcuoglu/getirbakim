import assert from "node:assert/strict";
import test from "node:test";
import { productIdPath, productKeyFromSegment, productShortId, productShortIdFromHref, productShortIdRange } from "../src/modules/seo/product-id";
import { productPath, productSlug } from "../src/modules/seo/product-path";
import { shownProductName } from "../src/modules/store/product-name";
import { catalogCardTitle } from "../src/modules/store/product-override-display";

const id = "0000df72-b78a-4fca-92ec-700be2e7baf2";
const short = productShortId(id);
const product = (name: string, display_brand: string, display_code: string, name_overridden = false) => ({ id, name, name_overridden, display_brand, display_code });
const slug = (name: string, brand: string, code: string) => productSlug({ name, name_overridden: false, display_brand: brand, display_code: code });

test("brand and the shopper's part name as ASCII words before the id, never the part number (#1844)", () => {
  assert.equal(productPath(product("FREN BALATASI ARKA", "BOSCH", "BCH 0986494803")), `/urun/bosch-arka-fren-balatasi-${short}`);
  // The part type ends at the first number or vehicle make.
  assert.equal(slug("AMORTISOR ARKA RL FIAT 500L EGEA 12>", "MONROE", "MONROE G1345"), "monroe-amortisor-arka-rl");
});

test("Turkish and accented letters fold by hand", () => {
  assert.equal(slug("Yağ Filtresi", "FİLTRON", "OP 525/1"), "filtron-yag-filtresi");
  assert.equal(slug("İç Çamurluk ISITMALI", "ÖZEL", "ŞĞ 1"), "ozel-ic-camurluk-isitmali");
  assert.equal(slug("YAG FILTRESI", "CITROËN", "1"), "citroen-yag-filtresi");
  assert.equal(slug("INSIGNIA PARCA", "OPEL", "1"), "opel-insignia-parca");
  assert.equal(slug("YAG FILTRESI", "X", "1"), slug("Yağ Filtresi", "X", "1"));
});

test("the readable name's dropped filler and repeats are dropped from the slug too", () => {
  assert.equal(slug("YAG FILTRESI GENEL GENEL", "MANN", "W 712"), "mann-yag-filtresi");
  assert.equal(slug("FILTRE FILTRE", "MANN", "W 712"), "mann-filtre");
  assert.equal(slug("BOSCH FREN BALATASI", "BOSCH", "0986"), "bosch-fren-balatasi");
});

test("an unspecified brand is left out; a name that is only the part number reads as a spare part", () => {
  assert.equal(slug("FREN BALATASI", "Belirtilmemiş", "AB 12"), "fren-balatasi");
  assert.equal(slug("0986494803", "BOSCH", "0986494803"), "bosch-yedek-parca");
  assert.equal(slug("BOSCH 0986494803", "BOSCH", "BOSCH 0986494803"), "bosch-yedek-parca");
});

test("long names are cut at a word to 50 characters and the whole stays within 100", () => {
  const name = "ON FREN BALATASI DISK TIPI HAVALANDIRMALI KALIN YUKSEK PERFORMANS SERAMIK KAPLAMALI TAKIM 4 LU";
  const long = slug(name, "FEBI BILSTEIN", "FEBI 123456");
  assert.ok(long.startsWith("febi-bilstein-") && !long.includes("123456"), long);
  assert.ok(long.length <= 100);
  const crowded = slug("FREN BALATASI", "A".repeat(90), "B 1");
  assert.equal(crowded, `${"a".repeat(90)}-fren`);
  assert.equal(slug("X".repeat(70), "Belirtilmemiş", ""), "x".repeat(70));
});

test("nothing left gives the bare id address", () => {
  assert.equal(productPath(product("!!!", "Belirtilmemiş", "")), `/urun/${short}`);
  assert.equal(productPath(product("", "", "")), `/urun/yedek-parca-${short}`);
  assert.equal(productIdPath(id), `/urun/${id}`);
});

test("addresses are valid, idempotent paths", () => {
  const pattern = new RegExp(`^/urun/(?:[a-z0-9]+(?:-[a-z0-9]+)*-)?${short}$`);
  for (const sample of [product("Ön Fren Diski (2 adet)", "TRW", "DF 4150 S"), product("A/B.C", "X&Y", "1/2"), product("ÇİFT  BOŞLUK", " KALE  RADYATOR ", "KALE 12345")]) {
    assert.match(productPath(sample), pattern);
    assert.equal(productPath(sample), productPath(sample));
  }
  assert.equal(slug("RADYATOR", "KALE RADYATOR", "KALE 12345"), "kale-radyator");
});

test("the short id: 56 bits of the uuid in 11 base36 characters, a range back to the uuid (#1850)", () => {
  assert.equal(short.length, 11);
  assert.match(short, /^[0-9a-z]{11}$/);
  // The largest 56-bit value still fits 11 characters; the smallest is padded.
  assert.equal(productShortId("ffffffff-ffff-ffff-ffff-ffffffffffff"), (BigInt(2) ** BigInt(56) - BigInt(1)).toString(36));
  assert.equal(productShortId("ffffffff-ffff-ffff-ffff-ffffffffffff").length, 11);
  assert.equal(productShortId("00000000-0000-0000-8000-000000000000"), "00000000000");
  const [lo, hi] = productShortIdRange(short)!;
  assert.ok(lo <= id && id <= hi, `${lo} ${hi}`);
  assert.equal(lo, "0000df72-b78a-4f00-0000-000000000000");
  assert.equal(hi, "0000df72-b78a-4fff-ffff-ffffffffffff");
  // Every uuid falls in its own short id's range.
  for (let i = 0; i < 200; i++) {
    const uuid = crypto.randomUUID();
    const [from, to] = productShortIdRange(productShortId(uuid))!;
    assert.ok(from <= uuid && uuid <= to, uuid);
  }
  // Above 56 bits is no short id.
  assert.equal(productShortIdRange("zzzzzzzzzzz"), null);
  assert.equal(productShortIdRange("abc"), null);
});

test("the key is read from the end of a segment, whatever comes before: a uuid as it is, else a short id", () => {
  assert.deepEqual(productKeyFromSegment(`bosch-fren-balatasi-0986479c20-${id}`), { id });
  assert.deepEqual(productKeyFromSegment(id), { id });
  assert.deepEqual(productKeyFromSegment(`SLUG-${id.toUpperCase()}`), { id });
  assert.deepEqual(productKeyFromSegment(`trw-on-fren-balatasi-${short}`), { short });
  assert.deepEqual(productKeyFromSegment(short.toUpperCase()), { short });
  assert.equal(productKeyFromSegment("abc"), null);
  assert.equal(productKeyFromSegment("fren-balatasi"), null);
  assert.equal(productKeyFromSegment("x-zzzzzzzzzzz"), null);
  assert.equal(productKeyFromSegment(`${id}-x`), null);
});

test("hrefs: the short id of a product link with a query or hash, either id form; other links give none", () => {
  const path = productPath(product("Fren", "BOSCH", "1"));
  assert.equal(path, `/urun/bosch-fren-${short}`);
  assert.equal(productShortIdFromHref(path), short);
  assert.equal(productShortIdFromHref(`${path}#haber-ver`), short);
  assert.equal(productShortIdFromHref(`${path}?x=1#uyumlu-araclar`), short);
  assert.equal(productShortIdFromHref(`/urun/${id}`), short);
  assert.equal(productShortIdFromHref("/katalog"), null);
  assert.equal(productShortIdFromHref(`/yonetim/urun/${id}`), null);
  assert.equal(productShortIdFromHref(""), null);
});

test("round trip: the key of any address is the product's short id", () => {
  for (const sample of [product("Fren", "BOSCH", "1"), product("", "", ""), product("0986", "BOSCH", "0986")]) {
    assert.deepEqual(productKeyFromSegment(productPath(sample).slice("/urun/".length)), { short });
  }
});

test("an admin's name is the slug as written; a supplier's name goes through readableProductName (#686)", () => {
  // The supplier's repeated "GENEL" is dropped by the readable form; an admin wrote it, so it stays.
  assert.equal(productPath(product("YAG FILTRESI GENEL", "BOSCH", "1", true)), `/urun/bosch-yag-filtresi-genel-${short}`);
  assert.equal(productPath(product("YAG FILTRESI GENEL", "BOSCH", "1")), `/urun/bosch-yag-filtresi-${short}`);
  assert.equal(shownProductName(product("YAG FILTRESI GENEL", "BOSCH", "1", true)), "YAG FILTRESI GENEL");
  assert.equal(shownProductName(product("YAG FILTRESI GENEL", "BOSCH", "1")), "Yağ Filtresi");
  assert.equal(productPath(product("ÖN FREN BALATASI", "BOSCH", "1", true)), `/urun/bosch-on-fren-balatasi-${short}`);
});

test("a card prints the admin's all-caps name as written, with the store brand and part number (#686)", () => {
  const card = { code: "BCH 1", display_code: "BCH 1", brand: "BCH", display_brand: "BOSCH", name: "YAG FILTRESI GENEL" };
  assert.equal(catalogCardTitle({ ...card, name_overridden: true }), "YAG FILTRESI GENEL BOSCH 1");
  assert.equal(catalogCardTitle({ ...card, name_overridden: false }), "Yağ Filtresi BOSCH 1");
});

test("a known English supplier name is shown, carded and addressed in Turkish; an admin's name stays as written (#915)", () => {
  assert.equal(shownProductName(product("BRAKE PAD SET, DISC BRAKE", "BOSCH", "0986494803")), "Disk Fren Balata Seti");
  assert.equal(productPath(product("BRAKE PAD SET, DISC BRAKE", "BOSCH", "0986494803")), `/urun/bosch-disk-fren-balata-seti-${short}`);
  assert.equal(shownProductName(product("BRAKE PAD SET, DISC BRAKE", "BOSCH", "1", true)), "BRAKE PAD SET, DISC BRAKE");
  assert.equal(productPath(product("BRAKE PAD SET, DISC BRAKE", "BOSCH", "1", true)), `/urun/bosch-brake-pad-set-disc-brake-${short}`);
  const card = { code: "BCH 1", display_code: "BCH 1", brand: "BCH", display_brand: "BOSCH", name: "BRAKE DISC", name_overridden: false };
  assert.equal(catalogCardTitle(card), "Fren Diski BOSCH 1");
  // An unknown English name stays readable, never hidden.
  assert.equal(shownProductName(product("LINK", "BOSCH", "1")), "Link");
});
