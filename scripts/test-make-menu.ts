import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { makeMenuFamilies } from "../src/modules/store/make-menu";
import { vehicleModelGroups } from "../src/modules/store/vehicle-model-groups";
import type { VehicleModel } from "../src/modules/store/vehicle-catalog";

const series = (id: number, name: string, dateFrom: string, dateTo: string | null): VehicleModel => ({ id: String(id), brandId: "1", name, dateFrom, dateTo });

// A Renault subset (TecDoc series names): a popular passenger family, a non-curated one and a van-only one.
const renault = vehicleModelGroups([
  series(1, "CLIO III (BR0/1, CR0/1)", "2005-06", "2014-12"),
  series(2, "CLIO IV (BH_)", "2012-11", null),
  series(3, "CLIO IV Grandtour (KH_)", "2013-01", null),
  series(4, "THALIA II (LU_)", "2008-01", "2014-12"),
  series(5, "LAGUNA III (BT0/1)", "2007-10", "2015-12"),
  series(6, "MASCOTT Box Body / Estate (EH_)", "1999-11", "2010-09"),
  series(7, "18 (134)", "1978-01", "1994-12"),
]);

test("popular families come first in the curated order, then other passenger models, then commercial ones and classics", () => {
  const families = makeMenuFamilies("RENAULT", renault, new Map());
  assert.deepEqual(families.map(family => [family.key, family.section]),
    [["clio", "popular"], ["thalia", "popular"], ["laguna", "other"], ["mascott", "commercial"], ["18", "classic"]]);
  assert.equal(families[1].label, "Symbol / Thalia");
});

test("a family's units are newest first with labels, years and the newest series' photo", () => {
  const image = { src: "/api/vehicle-media/9", width: 400, height: 250 };
  const clio = makeMenuFamilies("RENAULT", renault, new Map([["2", image]]))[0];
  assert.deepEqual(clio.units.map(unit => [unit.slug, unit.label, unit.years]), [["clio-4", "Clio 4", "2012–günümüz"], ["clio-3", "Clio 3", "2005–2014"]]);
  assert.deepEqual(clio.units[0].image, image);
  assert.equal(clio.units[1].image, undefined);
});

test("a make without a curated list keeps passenger families A→Z before commercial ones", () => {
  const families = makeMenuFamilies("LADA", vehicleModelGroups([
    series(11, "NIVA (2121)", "1977-01", null), series(12, "KALINA (1117)", "2004-11", "2013-12"), series(13, "LARGUS Van (F90)", "2012-07", null),
  ]), new Map());
  assert.deepEqual(families.map(family => [family.key, family.section]), [["kalina", "other"], ["niva", "other"], ["largus", "commercial"]]);
});

test("two-wheeler families go last, a curated family stays popular", () => {
  const families = makeMenuFamilies("PEUGEOT", vehicleModelGroups([
    series(21, "3008 SUV (MC_, MR_, MJ_, M4_)", "2016-07", null), series(22, "DJANGO (2014)", "2014-01", null), series(23, "106 I (1A, 1C)", "1991-08", "1996-04"),
  ]), new Map(), new Set(["22"]));
  assert.deepEqual(families.map(family => [family.key, family.section]), [["3008", "popular"], ["106", "classic"], ["django", "motorcycle"]]);
});

test("the open panel is portalled to document.body so iOS WebKit does not clip it inside the scrolling nav strip (#1895)", () => {
  const source = readFileSync("src/components/navigation/make-menu.tsx", "utf8");
  assert.match(source, /createPortal\(/);
  assert.match(source, /,document\.body\)/);
});

test("the mega menus stay mounted through an exit transition (#1969)", () => {
  for (const file of ["make-menu", "category-menu"]) assert.match(readFileSync(`src/components/navigation/${file}.tsx`, "utf8"), /usePresence\(/);
});

test("wide mega menus do not lock the page; they close on scroll, only the phone layout locks (#1969)", () => {
  const category = readFileSync("src/components/navigation/category-menu.tsx", "utf8");
  const make = readFileSync("src/components/navigation/make-menu.tsx", "utf8");
  assert.doesNotMatch(category, /style\.overflow/);
  assert.match(category, /addEventListener\('scroll'/);
  assert.match(make, /addEventListener\('scroll'/);
  assert.equal(make.match(/style\.overflow="hidden"/g)?.length, 1);
  assert.match(make, /if\(!liveWide\)\{\s*const previous=document\.body\.style\.overflow;/);
  assert.doesNotMatch(readFileSync("src/app/globals.css", "utf8"), /scrollbar-gutter/);
});
