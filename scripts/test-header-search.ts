import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { addRecentSearch, clearRecentSearches, parseRecentSearches, readRecentSearches, saveRecentSearch } from "../src/components/navigation/recent-searches";
import { shownProductName } from "../src/modules/store/product-name";
import { normalizeSearchText, parseSearchQuery, phraseKey, prefixTsQuery, vehicleNameQuery } from "../src/modules/search/query";
import { typeNameExactQueries, typeNameFirstPage, typeNamePrefixQuery, typeNameRankBoosts, typeNameTsQueries } from "../src/modules/search/type-names";
import { mergeNameSuggestions } from "../src/modules/store/name-suggestions";
import { searchPath } from "../src/modules/seo/paths";
import { resolveVehicleOnly, vehicleOnlyWords } from "../src/modules/store/vehicle-only-search";
import { vehicleModelGroups } from "../src/modules/store/vehicle-model-groups";
import type { VehicleModel } from "../src/modules/store/vehicle-catalog";
import { isEnglishTypeName, turkishTypeName, typeNameEntries } from "../src/modules/store/suggestion-names";
import { nextHeaderPin, PIN_HIDE_DOWN, PIN_SHOW_UP, type HeaderPin, type PinTrack } from "../src/components/layout/header-pin-state";

test("known English type names get a Turkish name", () => {
  assert.equal(turkishTypeName("BRAKE PAD SET, DISC BRAKE"), "Disk Fren Balata Seti");
  assert.equal(turkishTypeName("FREN DISKI"), undefined);
});

test("single English words translate, unclear ones are dropped as English", () => {
  const pairs: [string, string][] = [["COVER", "Kapak"], ["PIPE", "Boru"], ["MIRROR", "Ayna"], ["HOUSING", "Gövde"], ["NUT", "Somun"], ["SPRING", "Yay"], ["BOLT", "Cıvata"], ["TENSIONER", "Gergi"], ["RADIATOR", "Radyatör"], ["PLUG", "Tapa"]];
  for (const [raw, turkish] of pairs) assert.equal(turkishTypeName(raw), turkish, raw);
  const added: [string, string][] = [["O-RING", "O-Ring Conta"], ["O  RING", "O-Ring Conta"], ["SWITCH", "Şalter"], ["CONTR ARM", "Salıncak"], ["TAIL-LIGHT", "Stop Lambası"], ["BOLT, BRAKE DISC", "Fren Diski Cıvatası"], ["BRACKET", "Braket"]];
  for (const [raw, turkish] of added) assert.equal(turkishTypeName(raw), turkish, raw);
  const corrected: [string, string][] = [["WHEEL", "Jant"], ["FRONT LIGHT", "Far"], ["TIE ROD", "Rot"], ["SIDE MARKER LIGHT", "Yan İşaret Lambası"], ["SHAFT", "Mil"]];
  for (const [raw, turkish] of corrected) assert.equal(turkishTypeName(raw), turkish, raw);
  assert.equal(turkishTypeName("LINK"), undefined);
  assert.equal(isEnglishTypeName("LINK"), true);
});

test("names whose matches are different parts stay untranslated: readable on the store, hidden from name suggestions (#915)", () => {
  for (const raw of ["SEAL", "JOINT", "ROD", "CABLE"]) {
    assert.equal(turkishTypeName(raw), undefined, raw);
    assert.equal(isEnglishTypeName(raw), true, raw);
    assert.equal(shownProductName({ name: raw, name_overridden: false }), raw[0] + raw.slice(1).toLowerCase(), raw);
  }
});

test("Turkish type names add the English supplier name to the search (#953)", () => {
  const queries = (q: string) => typeNameTsQueries(parseSearchQuery(q));
  assert.deepEqual(queries("fren diski"), ["('brake' <-> 'disc')"]);
  assert.deepEqual(queries("Fren Diskleri Bosch"), ["('brake' <-> 'disc') & ('bosch':*)"]);
  assert.deepEqual(queries("hortum"), ["('hose')"]);
  const [arm] = queries("salıncak");
  for (const name of ["'contr' <-> 'arm'", "'control' <-> 'arm'", "'track' <-> 'control' <-> 'arm'"]) assert.ok(arm.includes(name), name);
  assert.deepEqual(queries("kapak"), ["('cover')"]);
  // Ambiguous English words, names English shares with Turkish, words already translated by a synonym, codes.
  for (const q of ["jant", "yay", "tapa", "kol", "sensör", "kayış", "filtre", "5W-40"]) assert.deepEqual(queries(q), [], q);
  const skipped = new Set(["cap", "arm", "spring", "plug", "wheel"]);
  for (const [english, turkish] of typeNameEntries()) {
    const parsed = parseSearchQuery(turkish);
    if (skipped.has(english) || english === normalizeSearchText(turkish)) continue;
    if (parsed.terms.length === 1 && parsed.terms[0].alternatives.some(alternative => alternative.value === english)) continue;
    const phrase = english.split(" ").map(word => `'${word}'`).join(" <-> ");
    assert.ok(typeNameTsQueries(parsed).some(query => query.includes(phrase)), `${turkish} → ${english}`);
  }
  assert.equal(prefixTsQuery(parseSearchQuery("fren diski")), "('fren':* | 'brake':*) & ('diski':* | 'disk':*)");
});

test("ambiguous single-word type names match only the whole supplier name (#963)", () => {
  const exact = (q: string) => typeNameExactQueries(parseSearchQuery(q));
  assert.deepEqual(exact("kapak"), [{ names: ["cap"], query: "('cap')" }]);
  assert.deepEqual(exact("Jant"), [{ names: ["wheel"], query: "('wheel')" }]);
  assert.deepEqual(exact("yay"), [{ names: ["spring"], query: "('spring')" }]);
  assert.deepEqual(exact("tapa"), [{ names: ["plug"], query: "('plug')" }]);
  assert.deepEqual(exact("kol"), [{ names: ["arm"], query: "('arm')" }]);
  assert.deepEqual(exact("kapak bosch"), [{ names: ["cap"], query: "('cap') & ('bosch':*)" }]);
  // Not an ambiguous word, a longer name, or a code.
  for (const q of ["fren diski", "hortum", "salıncak", "5W-40", ""]) assert.deepEqual(exact(q), [], q);
  // The word-level expansion still leaves them out: "kapak" adds COVER only.
  assert.deepEqual(typeNameTsQueries(parseSearchQuery("kapak")), ["('cover')"]);
});

test("suffixed Turkish type names reach the dictionary (#969)", () => {
  const queries = (q: string) => typeNameTsQueries(parseSearchQuery(q));
  assert.deepEqual(queries("kapağı"), ["('cover')"]);
  assert.deepEqual(queries("camı"), ["('glass')"]);
  assert.deepEqual(queries("mili"), ["('shaft')"]);
  assert.deepEqual(queries("farı"), ["('front' <-> 'light')"]);
  assert.deepEqual(queries("motor kapağı"), ["('cover') & ('motor':*)"]);
  assert.deepEqual(queries("kapı camı"), ["('door') & ('glass')", "('door') & ('cami':*)", "('glass') & ('kapi':*)"]);
  assert.deepEqual(queries("kapak"), ["('cover')"]);
  const exact = (q: string) => typeNameExactQueries(parseSearchQuery(q)).map(match => match.names);
  assert.deepEqual(exact("kolu"), [["arm"]]);
  assert.deepEqual(exact("yayı"), [["spring"]]);
  assert.deepEqual(exact("kapağı"), [["cap"]]);
  // Short roots follow vowel harmony: "kolu" is Kol (arm), "koli" (a parcel) is not.
  for (const q of ["kolu", "camı", "mili", "farı", "rotu", "yayı", "kapağı", "kayışı", "susturucusu", "salıncağı"])
    assert.ok(queries(q).length + exact(q).length > 0, q);
  // Three letters stay of a query word, but no name is "kap".
  for (const q of ["kap", "kabı", "koli"]) {
    assert.deepEqual(queries(q), [], q);
    assert.deepEqual(exact(q), [], q);
  }
});

test("every Turkish name still matches the query words it matched by key (#969)", () => {
  const skipped = new Set(["cap", "arm", "spring", "plug", "wheel"]);
  for (const [name, turkish] of typeNameEntries()) {
    const english = normalizeSearchText(name);
    if (english === normalizeSearchText(turkish)) continue;
    // The stemmed key of each word (what the key-equality lookup compared) as the query.
    const parsed = parseSearchQuery(normalizeSearchText(turkish).split(" ").map(word => phraseKey([word])).join(" "));
    if (skipped.has(english)) {
      assert.ok(typeNameExactQueries(parsed).some(match => match.names.includes(english)), `${turkish} → ${english}`);
      continue;
    }
    if (parsed.terms.length === 1 && parsed.terms[0].alternatives.some(alternative => alternative.value === english)) continue;
    const phrase = english.split(" ").map(word => `'${word}'`).join(" <-> ");
    assert.ok(typeNameTsQueries(parsed).some(query => query.includes(phrase)), `${turkish} → ${english}`);
  }
});

test("rows found by their English name rank as the typed Turkish name (#969)", () => {
  const boosts = (q: string) => typeNameRankBoosts(parseSearchQuery(q));
  assert.deepEqual(boosts("fren diski"), [{ query: "('brake':A <-> 'disc':A)", english: ["brake", "disc"], turkish: "fren diski" }]);
  assert.deepEqual(boosts("kapak"), [
    { query: "('cover':A)", english: ["cover"], turkish: "kapak" },
    { query: "('cap':A)", english: ["cap"], turkish: "kapak", names: ["cap"] },
  ]);
  assert.deepEqual(boosts("fren"), []);
  assert.deepEqual(boosts("5W-40"), []);
});

test("several type-name windows translate together (#989)", () => {
  const queries = (q: string) => typeNameTsQueries(parseSearchQuery(q));
  assert.equal(queries("kapı camı")[0], "('door') & ('glass')");
  assert.equal(queries("kapı camı bosch")[0], "('door') & ('glass') & ('bosch':*)");
  assert.equal(queries("fren diski kapağı")[0], "('brake' <-> 'disc') & ('cover')");
  // One window: as before, no combined query.
  assert.deepEqual(queries("fren diski"), ["('brake' <-> 'disc')"]);
  assert.deepEqual(queries("motor kapağı"), ["('cover') & ('motor':*)"]);
  assert.deepEqual(queries("kapak"), ["('cover')"]);
  for (const q of ["kapı camı", "kapı camı bosch", "fren diski kapağı", "ön kapı camı sol", "fren diski balata hortumu kapağı"]) {
    assert.ok(queries(q).length <= 5, q);
    for (const query of queries(q)) assert.match(query, /^[a-z0-9' |()<>&:*-]*$/, q);
  }
  const boosts = (q: string) => typeNameRankBoosts(parseSearchQuery(q));
  assert.deepEqual(boosts("kapı camı")[0], { query: "('door':A) & ('glass':A)", english: ["door", "glass"], turkish: "kapi cami" });
  assert.deepEqual(boosts("fren diski"), [{ query: "('brake':A <-> 'disc':A)", english: ["brake", "disc"], turkish: "fren diski" }]);
  assert.deepEqual(boosts("kapak"), [
    { query: "('cover':A)", english: ["cover"], turkish: "kapak" },
    { query: "('cap':A)", english: ["cap"], turkish: "kapak", names: ["cap"] },
  ]);
  // The combined element comes on top of the four: no single run and no ambiguous name's swap is pushed out.
  const four = queries("kapı camı hortumu kapağı");
  assert.equal(four.length, 5);
  assert.equal(four[0], "('door') & ('glass') & ('hose') & ('cover')");
  assert.ok(four.slice(1).some(query => query.startsWith("('cover') & ")), "the last single run stays");
  for (const q of ["fren diski balata hortumu kapağı", "kapı camı kapağı kolu"]) {
    const swaps = boosts(q);
    assert.equal(swaps.length, 5, q);
    assert.ok(swaps[0].english.includes("cover") && !swaps[0].names, q);
    assert.deepEqual(swaps.at(-1), { query: "('cap':A)", english: ["cap"], turkish: "kapagi", names: ["cap"] }, q);
  }
  assert.equal(queries("kapı camı kapağı kolu")[0], "('door') & ('glass') & ('cover') & ('kolu':*)");
  // An ambiguous name never joins the combination: "kapı kolu" is DOOR and ARM on their own.
  assert.ok(boosts("kapı kolu").every(boost => !(boost.english.includes("door") && boost.english.includes("arm"))));
});

test("the first page counts the cards shown under a translated English name (#989)", () => {
  const products = [
    { name: "BRAKE DISC", name_overridden: false },
    { name: "FREN DISKI", name_overridden: false },
    { name: "BRAKE DISC", name_overridden: true },
  ];
  assert.equal(typeNameFirstPage("fren diski", "all", products), 1);
  assert.equal(typeNameFirstPage("fren diski", "all", []), 0);
  assert.equal(typeNameFirstPage("bosch", "all", products), null);
  assert.equal(typeNameFirstPage("fren diski", "code", products), null);
});

test("dictionary English keys are plain words, safe inside a quoted tsquery (#953)", () => {
  for (const [english] of typeNameEntries()) assert.match(normalizeSearchText(english), /^[a-z0-9]+( [a-z0-9]+)*$/, english);
});

test("plainly English names are recognised, shared words alone are not", () => {
  assert.equal(isEnglishTypeName("SWITCH"), true);
  assert.equal(isEnglishTypeName("WHEEL"), true);
  for (const name of ["SENSOR MESNEDI", "RULMANLI KIT", "YAG FILTRESI"]) assert.equal(isEnglishTypeName(name), false, name);
});

test("parseRecentSearches drops what is malformed", () => {
  assert.deepEqual(parseRecentSearches(null), []);
  assert.deepEqual(parseRecentSearches("{bozuk"), []);
  assert.deepEqual(parseRecentSearches('{"q":"fren"}'), []);
  assert.deepEqual(parseRecentSearches(JSON.stringify([{ q: "x".repeat(121), mode: "all" }, { q: "a", mode: "all" }, { q: "fren", mode: "x" }, 5, null])), []);
  assert.deepEqual(parseRecentSearches(JSON.stringify([{ q: "fren balata", mode: "all" }])), [{ q: "fren balata", mode: "all" }]);
});

test("addRecentSearch moves repeats first, keeps five, separates modes", () => {
  let list = addRecentSearch([], "Fren", "all");
  list = addRecentSearch(list, "yağ", "all");
  list = addRecentSearch(list, "FREN", "all");
  assert.deepEqual(list.map(item => item.q), ["FREN", "yağ"]);
  list = addRecentSearch(list, "fren", "code");
  assert.equal(list.length, 3);
  for (const q of ["aa1", "bb2", "cc3", "dd4"]) list = addRecentSearch(list, q, "all");
  assert.equal(list.length, 5);
  assert.equal(list[0].q, "dd4");
});

test("storage that throws never throws out", () => {
  const broken = { getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }, removeItem() { throw new Error("x"); } } as unknown as Storage;
  assert.deepEqual(readRecentSearches(broken), []);
  assert.doesNotThrow(() => saveRecentSearch("fren", "all", broken));
  assert.doesNotThrow(() => clearRecentSearches(broken));
});

test("recent searches round-trip through storage", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) } as unknown as Storage;
  saveRecentSearch("fren balata", "all", storage);
  assert.deepEqual(readRecentSearches(storage), [{ q: "fren balata", mode: "all" }]);
  clearRecentSearches(storage);
  assert.deepEqual(readRecentSearches(storage), []);
});

test("the 16px rule is unlayered, last and scoped away from /yonetim", () => {
  const css = readFileSync("src/app/storefront.css", "utf8");
  const rule = css.indexOf("html:not(:has(.admin-app))");
  assert.ok(rule > 0 && css.slice(rule).includes("font-size: 16px"));
  assert.ok(rule > css.lastIndexOf("@layer components"));
  assert.ok(rule > css.indexOf("\n}\n", css.indexOf("@layer components")));
});

test("the type-ahead finds the English names a Turkish prefix begins (#962)", () => {
  const prefix = (q: string) => typeNamePrefixQuery(parseSearchQuery(q));
  const hose = prefix("fren hor");
  assert.ok(hose?.names.includes("brake hose"));
  assert.ok(hose?.query.includes("'brake' <-> 'hose'"));
  assert.ok(prefix("fren ana")?.names.includes("brake master cylinder"));
  assert.ok((prefix("fren")?.names.length ?? 0) > 1 && prefix("fren")!.names.length <= 12);
  assert.equal(typeNamePrefixQuery(parseSearchQuery("fren"), 3)?.names.length, 3);
  assert.ok(prefix("hortumu")?.names.includes("hose"));
  assert.ok(prefix("kapa")?.names.some(name => name === "cap" || name === "cover"));
  assert.equal(prefix("5w-40"), null);
  assert.equal(prefix("zzzqq"), null);
  for (const q of ["fren hor", "fren", "hortumu", "kapa", "disk fren"]) assert.match(prefix(q)?.query ?? "", /^[a-z0-9' |()<>-]*$/, q);
});

test("name suggestions of both spellings add up under the Turkish label (#962)", () => {
  const merged = mergeNameSuggestions([{ name: "BRAKE HOSE", products: 220 }, { name: "FREN HORTUMU", products: 1000 }, { name: "LINK", products: 5000 }], 6);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, "Fren Hortumu");
  assert.equal(merged[0].detail, `${(1220).toLocaleString("tr-TR")} ürün`);
  assert.equal(merged[0].href, searchPath({ q: "fren hortumu" }));
  assert.equal(mergeNameSuggestions([{ name: "BRAKE HOSE", products: 220 }], 6)[0].href, searchPath({ q: "fren hortumu" }));
});

// The phone header pin (#1089): header 161px high in these cases.
const run = (ys: number[], start: PinTrack = { pin: null, anchor: 0 }) => ys.reduce((track, y) => nextHeaderPin(track, y, 161), start);

test("the header stays in the flow within its own height and parks past it (#1089)", () => {
  assert.equal(run([50, 120, 161]).pin, null);
  assert.deepEqual(run([50, 162]), { pin: "parked", anchor: 162 });
  // Parked and back within the header's height: the header in the flow shows again.
  assert.equal(run([400, 390, 150]).pin, null);
});

test("the header shows after 24px up and hides after 8px down (#1089)", () => {
  assert.equal(PIN_SHOW_UP, 24);
  assert.equal(PIN_HIDE_DOWN, 8);
  assert.equal(run([400, 500, 477]).pin, "parked");
  assert.equal(run([400, 500, 476]).pin, "shown");
  assert.equal(run([400, 500, 476, 480, 483]).pin, "shown");
  assert.equal(run([400, 500, 476, 470, 478]).pin, "hidden");
  assert.equal(run([400, 500, 476, 470, 478, 460, 455]).pin, "hidden");
  assert.equal(run([400, 500, 476, 470, 478, 460, 454]).pin, "shown");
});

test("within the header's height the rows never hide (#1089)", () => {
  // Shown near the top: scrolling down inside the header's height keeps them, the anchor still tracks.
  assert.deepEqual(run([400, 300, 60, 68]), { pin: "shown", anchor: 60 });
  assert.equal(run([400, 300, 60, 68, 150, 161]).pin, "shown");
  assert.equal(run([400, 300, 60, 68, 162]).pin, "hidden");
  // Hidden and back within the header's height (less than 24px up): shown, not a blank slot.
  assert.equal(nextHeaderPin({ pin: "hidden", anchor: 175 }, 162, 161).pin, "hidden");
  assert.deepEqual(nextHeaderPin({ pin: "hidden", anchor: 175 }, 155, 161), { pin: "shown", anchor: 155 });
});

test("5px of jitter never flips the header (#1089)", () => {
  for (const start of ["parked", "shown", "hidden"] as const) {
    let track: PinTrack = { pin: start, anchor: 600 };
    for (let i = 0; i < 20; i++) track = nextHeaderPin(track, 600 + (i % 2 ? 5 : 0), 161);
    assert.equal(track.pin, start, start);
  }
});

test("the anchor follows the scroll extreme the next flip is measured from (#1089)", () => {
  assert.equal(run([400, 800, 900]).anchor, 900);
  assert.equal(run([400, 900, 880]).anchor, 900);
  const shown = run([400, 900, 870]);
  assert.equal(shown.pin, "shown");
  assert.equal(run([500, 450], shown).anchor, 450);
  assert.equal(run([500, 450, 455], shown).anchor, 450);
});

test("the top of the page clears every state (#1089)", () => {
  for (const pin of [null, "parked", "shown", "hidden"] satisfies HeaderPin[]) {
    assert.deepEqual(nextHeaderPin({ pin, anchor: 300 }, 0, 161), { pin: null, anchor: 0 });
    assert.deepEqual(nextHeaderPin({ pin, anchor: 300 }, -40, 161), { pin: null, anchor: 0 });
  }
});

test("the phone header keeps an explicit, compact search mode and a 44px cart (#1089)", () => {
  const box = readFileSync("src/components/navigation/search-box.tsx", "utf8");
  assert.match(box, /name="searchBy"/);
  assert.match(box, /value: "code"/);
  const width = box.match(/max-\[600px\]:w-\[(\d+)px\]/);
  assert.ok(width && Number(width[1]) <= 54, "phone selector width");
  const css = readFileSync("src/app/storefront.css", "utf8");
  assert.match(css.match(/\.header-cart \{[^}]*\}/)?.[0] ?? "", /size-11/);
});

test("header menu controls are 44px and token-coloured (#1173)", () => {
  const menu = readFileSync("src/components/navigation/category-menu.tsx", "utf8");
  assert.doesNotMatch(menu, /size-7|min-h-7|min-h-9|min-h-10\b/);
  assert.match(menu, /storeButton\(\{\s*intent:\s*"ghost",\s*size:\s*"icon"\s*\}\)/);
  for (const file of ["category-menu", "category-sheet", "category-parts"]) {
    assert.doesNotMatch(readFileSync(`src/components/navigation/${file}.tsx`, "utf8"), /(bg|border)-\[#/, file);
  }
  const css = readFileSync("src/app/storefront.css", "utf8");
  assert.doesNotMatch(css.match(/\.site-nav-catalog \{[^}]*\}/)?.[0] ?? "#", /#/);
});

test("the Katalog button opens the left category sheet at every width; the strip keeps the desktop mega menu (#1371)", () => {
  const menu = readFileSync("src/components/navigation/category-menu.tsx", "utf8");
  const katalog = menu.split("\n").find(line => line.includes('aria-label="Tüm kategoriler"')) ?? "";
  assert.match(katalog, /aria-controls="category-sheet"/);
  assert.match(katalog, /onClick=\{event=>show\(null,event\.currentTarget\)\}/);
  assert.match(katalog, /onPointerEnter=\{catalogIntent\}/);
  assert.match(menu, /function catalogIntent\(\)\{tree\.load\(\);void categorySheet\.preload\(\);\}/);
  // Only a strip trigger (a root id) reaches the mega menu, and only from 769px.
  assert.match(menu, /if\(rootId!==null&&!mobile\(\)\)\{/);
  assert.match(menu, /onClick=\{event=>show\(category\.id,event\.currentTarget\)\}/);
});

test("header strip and search submit carry a 44px hit area (#1181)", () => {
  const css = readFileSync("src/app/storefront.css", "utf8");
  const grouped = css.match(/\.tap-44,[^{]*\{[^}]*\}/)?.[0] ?? "";
  for (const name of [".site-nav-catalog", ".site-nav-item", ".site-nav-trigger"]) assert.ok(grouped.includes(name), name);
  for (const token of ["before:h-11", "before:min-w-11", "before:absolute"]) assert.ok(grouped.includes(token), token);
  const nav = css.match(/\.site-header-nav \{[^}]*\}/)?.[0] ?? "";
  for (const token of ["-top-2", "-mb-2", "h-[50px]", "max-[600px]:top-0", "max-[600px]:mb-0"]) assert.ok(nav.includes(token), token);
  assert.doesNotMatch(nav, /-mt-/);
  assert.match(css.match(/\.site-nav-catalog \{[^}]*\}/)?.[0] ?? "", /\bh-7\b/);
  assert.match(css.match(/\.site-nav-item \{[^}]*\}/)?.[0] ?? "", /\bmin-h-5\b/);
  assert.match(readFileSync("src/components/navigation/search-box.tsx", "utf8"), /type="submit"[^>]*tap-44/);
});

test("roman numerals and generation numbers read alike (#1861)", () => {
  const last = (query: string) => new Set(parseSearchQuery(query).terms.at(-1)?.alternatives.map(a => `${a.value}:${a.prefix}`));
  for (const [number, roman] of [["clio 6", "clio vi"], ["golf 7", "golf vii"], ["megane 4", "megane iv"], ["clio 6", "Clio VI"]]) {
    assert.deepEqual(last(number), last(roman), roman);
    assert.ok(![...last(roman)].some(alternative => alternative.endsWith(":true")), roman);
  }
  assert.equal(prefixTsQuery(parseSearchQuery("clio vi")), "('clio':*) & ('vi' | '6')");
  assert.equal(prefixTsQuery(parseSearchQuery("5w30")), "('5w30':* | '5' <-> 'w30':* | '5w' <-> '30':* | '5' <-> 'w' <-> '30':*)");
  assert.equal(prefixTsQuery(parseSearchQuery("1.6")), "('1.6':*)");
  assert.equal(prefixTsQuery(parseSearchQuery("320d")), "('320d':* | '320' <-> 'd':*)");
  assert.equal(prefixTsQuery(parseSearchQuery("b8")), "('b8':* | 'b' <-> '8':*)");
  assert.equal(prefixTsQuery(parseSearchQuery("vites")), "('vites':*)");
  assert.equal(prefixTsQuery(parseSearchQuery("iveco")), "('iveco':*)");
  assert.equal(prefixTsQuery(parseSearchQuery("tesla model y")), "('tesla':*) & ('y':*)");
});

test("a vehicle name keeps vehicle synonyms and drops part synonyms (#1873)", () => {
  const spellings = (query: string, text: string) => vehicleNameQuery(query).terms.find(term => term.text === text)?.alternatives.map(a => a.value) ?? [];
  assert.deepEqual(spellings("buji", "buji"), ["buji"]);
  assert.deepEqual(spellings("fren", "fren"), ["fren"]);
  assert.ok(spellings("reno clio", "reno").includes("renault"));
  assert.ok(spellings("megan 4", "megan").includes("megane"));
  assert.ok(spellings("vw golf", "vw").includes("volkswagen"));
  // Whole words only: "hava" is not "HAVAL".
  assert.ok(vehicleNameQuery("hava").terms[0].alternatives.every(a => !a.prefix));
  assert.deepEqual(vehicleNameQuery("golf 2018").years, [2018]);
});

test("only a vehicle name can be a vehicle-only search (#1873)", () => {
  for (const [raw, mode] of [["clio 6", "code"], ["", "all"], ["a b c d e f g", "all"], ["clio 6 bakım seti", "all"], ["clio 2019 2020", "all"], ["6", "all"], ["vi", "all"], ["2019", "all"]] as const) assert.equal(vehicleOnlyWords(raw, mode), null, `${raw} ${mode}`);
  assert.deepEqual(vehicleOnlyWords("Renault Clio VI", "all")?.words, ["renault", "clio", "vi"]);
  assert.equal(vehicleOnlyWords("golf", "all")?.words.length, 1);
});

const model = (id: string, name: string, dateFrom: string | null, dateTo: string | null): VehicleModel => ({ id, brandId: "1", name, dateFrom, dateTo });
const clioModels = [model("1", "CLIO IV", "2012-11", "2021-01"), model("2", "CLIO V", "2019-06", null), model("3", "CLIO VI", "2025-10", null), model("4", "CLIO BOX", "1998-01", "2005-01")];
const doblo = [model("11", "DOBLO (119, 223)", "2001-01", "2010-12"), model("12", "DOBLO (152, 263)", "2010-02", null), model("13", "DOBLO CARGO (263)", "2010-02", null)];
const golf = [model("21", "GOLF VII (5G1)", "2012-08", "2020-12"), model("22", "GOLF VII Variant (BA5)", "2013-04", "2020-12"), model("23", "GOLF SPORTSVAN (AM1)", "2014-02", "2020-12"), model("24", "POLO VI (AW1)", "2017-06", null)];
const resolve = (raw: string, models: VehicleModel[], whole: string[], options: { unlisted?: string[]; make?: string } = {}) => {
  const read = vehicleOnlyWords(raw, "all")!;
  const groups = vehicleModelGroups(models);
  return resolveVehicleOnly({ parsed: read.parsed, typedWords: read.words.length, wholeModelIds: new Set(whole), groups,
    listedSlugs: new Set(groups.filter(group => !options.unlisted?.some(id => group.models.some(member => member.id === id))).map(group => group.slug)), make: { name: options.make ?? "RENAULT" } });
};

test("a vehicle-only search leads to its model, or lets the shopper choose the generation (#1873)", () => {
  const slugs = (match: ReturnType<typeof resolve>) => match?.kind === "choose" ? match.units.map(unit => unit.slug) : match?.kind === "model" ? [match.unit.slug] : null;
  const one = resolve("renault clio 6", clioModels, ["3"]);
  assert.deepEqual(slugs(one), ["clio-6"]);
  assert.equal(one?.kind === "model" && one.redirect, true);
  assert.equal(one?.kind === "model" && one.unit.path, "/yedek-parca/renault/clio-6");
  // One word never redirects: the block offers the page.
  const single = resolve("clio", clioModels, ["3"]);
  assert.equal(single?.kind === "model" && single.redirect, false);
  // Several generations: newest first, the make page for the rest.
  const several = resolve("renault clio", clioModels, ["1", "2", "3"]);
  assert.deepEqual(slugs(several), ["clio-6", "clio-5", "clio-4"]);
  assert.equal(several?.kind === "choose" && several.total, 3);
  assert.equal(several?.kind === "choose" && several.make.path, "/yedek-parca/renault");
  // A year picks the generations built then; the open Clio V ends where Clio VI starts.
  assert.deepEqual(slugs(resolve("renault clio 2020", clioModels, ["1", "2", "3"])), ["clio-5", "clio-4"]);
  assert.deepEqual(slugs(resolve("renault clio 2026", clioModels, ["1", "2", "3"])), ["clio-6"]);
  // A year no unit was built in leaves the years out.
  assert.equal(slugs(resolve("renault clio 1960", clioModels, ["1", "2", "3"]))?.length, 3);
  // An unlisted unit has no page to lead to.
  assert.deepEqual(slugs(resolve("renault clio", clioModels, ["1", "2", "3"], { unlisted: ["3"] })), ["clio-5", "clio-4"]);
  assert.equal(resolve("renault clio", clioModels, ["3"], { unlisted: ["3"] }), null);
  assert.equal(resolve("renault clio", clioModels, []), null);
  // Body styles of one generation are one unit; the exact family wins over "Doblo Cargo".
  assert.deepEqual(slugs(resolve("volkswagen golf 7", golf, ["21", "22"], { make: "VOLKSWAGEN" })), ["golf-7"]);
  const fiat = resolve("fiat doblo 2016", doblo, ["11", "12", "13"], { make: "FIAT" });
  assert.equal(fiat?.kind, "model");
  assert.equal(fiat?.kind === "model" && fiat.unit.years, "2010–günümüz");
  // A make alone is no model.
  assert.equal(resolve("renault", clioModels, ["1", "2", "3"]), null);
  assert.equal(resolve("reno", clioModels, ["1", "2", "3"]), null);
  // Two families are no single vehicle.
  assert.equal(resolve("volkswagen", golf, ["21", "24"], { make: "VOLKSWAGEN" }), null);
});
