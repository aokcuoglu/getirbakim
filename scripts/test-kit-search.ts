import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { kitSearchHref, kitSearchIntent } from "../src/modules/store/kit-search";

test("maintenance-kit searches are recognised with their vehicle words and size", () => {
  const cases: [string, { vehicleText: string; size: 3 | 4 | 5 | null }][] = [
    ["Renault Clio 6 bakım seti", { vehicleText: "renault clio 6", size: null }],
    ["bakim paketi", { vehicleText: "", size: null }],
    ["periyodik bakım", { vehicleText: "", size: null }],
    ["clio 4 periyodik bakım seti", { vehicleText: "clio 4", size: null }],
    ["filtre seti", { vehicleText: "", size: null }],
    ["3'lü filtre seti passat", { vehicleText: "passat", size: 3 }],
    ["5li bakım seti", { vehicleText: "", size: 5 }],
    ["egea için bakım kiti", { vehicleText: "egea", size: null }],
    ["BAKIM ROBOTU", { vehicleText: "", size: null }],
    ["bakım seti 2020", { vehicleText: "", size: null }],
    ["filtre seti 3'lü", { vehicleText: "", size: 3 }],
    ["bakım seti 3lü clio", { vehicleText: "clio", size: 3 }],
    ["dizel filtre seti", { vehicleText: "", size: null }],
    ["benzinli clio bakım seti", { vehicleText: "clio", size: null }],
  ];
  for (const [raw, expected] of cases) assert.deepEqual(kitSearchIntent(raw), expected, raw);
});

test("other searches are no kit intent", () => {
  for (const raw of ["fren balatası passat", "debriyaj seti", "triger seti clio", "bakım spreyi", "yağ filtresi", "filtre", "clio 6", "", "bir iki üç dört beş altı yedi sekiz bakım seti"]) assert.equal(kitSearchIntent(raw), null, raw);
  assert.equal(kitSearchIntent("clio bakım seti", "code"), null);
});

test("the Bakım Robotu address carries the vehicle words and the size", () => {
  assert.equal(kitSearchHref({ vehicleText: "", size: null }), "/bakim-robotu");
  assert.equal(kitSearchHref({ vehicleText: "renault clio 6", size: null }), "/bakim-robotu?arac=renault+clio+6");
  assert.equal(kitSearchHref({ vehicleText: "a&b", size: 4 }), "/bakim-robotu?arac=a%26b&paket=4");
  assert.equal(kitSearchHref({ vehicleText: "", size: 3 }), "/bakim-robotu?paket=3");
});

test("only a plain search shows the kit block and only the intent adds the suggestion", () => {
  assert.match(readFileSync("src/app/(store)/katalog/catalog-view.tsx", "utf8"), /isPlainSearch\(params\)&&askedFirstPage\?kitSearchIntent\(/);
  const suggestions = readFileSync("src/modules/store/search-suggestions.ts", "utf8");
  assert.match(suggestions, /kitSearchIntent\(raw, mode\)/);
  assert.match(suggestions, /kit\?: \{ href: string \}/);
});
