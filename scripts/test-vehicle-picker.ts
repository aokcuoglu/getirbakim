import assert from "node:assert/strict";
import { test } from "node:test";
import {
  collapseByFitGroups, engineNote, engineRowLabel, engineRows, familyYears, fitsModelYear, modelYearRange, nextQuestion, remainingTypes,
  brandYears, engineRowFuel, familiesForYear, groupBySignature, parseFitTypeIds, seriesFitsYear, splitCommercialFamilies, representative, seriesBodyWord, seriesKind, type PickerAnswers, type PickerSeries, type PickerType,
} from "../src/modules/store/vehicle-picker";

const now = 2026;

// Peugeot 3008, TecDoc types as in data/vehicle_types.csv (a representative subset of the 42 types, none invented).
const type = (id: number, name: string, cc: number | null, fuel: string, hp: number, kw: number, dateFrom: string, dateTo: string | null, modelId: number): PickerType =>
  ({ id: String(id), name, cc, fuel, hp, kw, dateFrom, dateTo, modelId: String(modelId) });
const types: PickerType[] = [
  type(30821, "1.6 VTi", 1598, "Petrol", 120, 88, "2009-06", "2016-08", 7997),
  type(30822, "1.6 THP", 1598, "Petrol", 150, 110, "2009-06", "2016-08", 7997),
  type(30823, "1.6 HDi", 1560, "Diesel", 109, 80, "2009-06", "2016-08", 7997),
  type(33866, "1.6 HDi", 1560, "Diesel", 112, 82, "2009-12", "2016-08", 7997),
  type(111987, "1.2", 1199, "Petrol", 131, 96, "2015-01", "2016-08", 7997),
  type(142640, "HDi 110 (0U9HZ8, 0U9HZT)", 1560, "Diesel", 109, 80, "2009-06", "2016-08", 41572),
  type(142641, "HDi 150 (0URHEM)", 1997, "Diesel", 150, 110, "2009-06", "2016-08", 41572),
  type(121650, "1.2 THP/ PureTech 130 (MRHNSM, MRHNSU, MRHNSJ, MRHNYW,...", 1199, "Petrol", 131, 96, "2016-05", null, 36935),
  type(121648, "2.0 BlueHDi 150 (MJAHXH, MJAHXV, MJAHXG, MJAHSH, MJAHRH,...", 1997, "Diesel", 150, 110, "2016-05", "2020-09", 36935),
  type(126189, "2.0 BlueHDi 136", 1997, "Diesel", 136, 100, "2016-11", null, 36935),
  type(142646, "PureTech 130 (MRHNYH)", 1199, "Petrol", 131, 96, "2016-05", null, 41573),
  type(156879, "e-210 (KCZKZX)", null, "Electric", 213, 157, "2023-11", null, 45013),
];
const unit = (slug: string, label: string, years: string) => ({ slug, label, years });
const first = unit("3008-i", "3008 I", "2009–2017"), second = unit("3008-ii", "3008 II", "2016–günümüz"), third = unit("3008-iii", "3008 III", "2023–günümüz");
const series: PickerSeries[] = [
  { id: "7997", label: "3008 I MPV (0U_)", kind: seriesKind("3008 I MPV (0U_)"), body: null, unit: first, dateFrom: "2009-05" },
  { id: "36935", label: "3008 II SUV (MC_, MR_, MJ_, M4_)", kind: seriesKind("3008 II SUV (MC_, MR_, MJ_, M4_)"), body: null, unit: second, dateFrom: "2016-05" },
  { id: "41572", label: "3008 Van (0U_)", kind: seriesKind("3008 Van (0U_)"), body: null, unit: first, dateFrom: "2009-05" },
  { id: "41573", label: "3008 Van (MR_, MC_, MJ_)", kind: seriesKind("3008 Van (MR_, MC_, MJ_)"), body: null, unit: second, dateFrom: "2016-05" },
  { id: "45013", label: "3008 III (KA_, KB_, KC_)", kind: seriesKind("3008 III (KA_, KB_, KC_)"), body: null, unit: third, dateFrom: "2023-11" },
];

const ask = (year: number, answers: PickerAnswers = {}) => nextQuestion(types, series, answers, year, now);
const levelOf = (result: ReturnType<typeof ask>) => result && "level" in result ? result.level : null;
const optionKeys = (result: ReturnType<typeof ask>) => result && "options" in result ? result.options.map(option => option.key) : [];

test("a model year runs one year past a closed type's production and up to next year for an open one", () => {
  assert.deepEqual(modelYearRange({ dateFrom: "2009-06", dateTo: "2016-08" }, now), { from: 2009, to: 2017 });
  assert.deepEqual(modelYearRange({ dateFrom: "2016-05", dateTo: null }, now), { from: 2016, to: 2027 });
  assert.equal(fitsModelYear({ dateFrom: "2009-06", dateTo: "2016-08" }, 2017, now), true);
  assert.equal(fitsModelYear({ dateFrom: "2009-06", dateTo: "2016-08" }, 2018, now), false);
  assert.equal(fitsModelYear({ dateFrom: "2016-05", dateTo: null }, 2027, now), true);
  assert.equal(fitsModelYear({ dateFrom: "2016-05", dateTo: null }, 2028, now), false);
});

test("the family's years run newest first over every type", () => {
  const years = familyYears(types, now);
  assert.equal(years[0], 2027);
  assert.equal(years.at(-1), 2009);
  assert.equal(years.length, 2027 - 2009 + 1);
  assert.deepEqual(years, [...years].sort((a, b) => b - a));
});

test("a unique fuel, engine and type needs no further question (2019, diesel 2.0 / 110 kW)", () => {
  assert.equal(levelOf(ask(2019)), "fuel");
  assert.deepEqual(ask(2019, { fuel: "Diesel" }) && optionKeys(ask(2019, { fuel: "Diesel" })), ["Diesel|1997|100", "Diesel|1997|110"]);
  assert.deepEqual(ask(2019, { fuel: "Diesel", engine: "Diesel|1997|110" }), { typeId: "121648" });
});

test("2012 diesel 1.6 / 80 kW asks only whether the car is a passenger or a commercial one", () => {
  const answers = { fuel: "Diesel", engine: "Diesel|1560|80" };
  const question = ask(2012, answers);
  assert.equal(levelOf(question), "kind");
  assert.deepEqual(question && "options" in question && question.options.map(option => [option.label, option.typeIds]),
    [["Otomobil", ["30823"]], ["Ticari (kamyonet / panelvan)", ["142640"]]]);
  assert.deepEqual(ask(2012, { ...answers, kind: "passenger" }), { typeId: "30823" });
  assert.deepEqual(ask(2012, { ...answers, kind: "commercial" }), { typeId: "142640" });
});

test("2012 petrol: the engine row names one type, nothing more is asked", () => {
  assert.equal(levelOf(ask(2012)), "fuel");
  assert.equal(levelOf(ask(2012, { fuel: "Petrol" })), "engine");
  assert.deepEqual(ask(2012, { fuel: "Petrol", engine: "Petrol|1598|88" }), { typeId: "30821" });
});

test("2017 1.2 / 96 kW asks kind, then the generation as an old or a new body", () => {
  const answers = { fuel: "Petrol", engine: "Petrol|1199|96" };
  const kind = ask(2017, answers);
  assert.equal(levelOf(kind), "kind");
  assert.deepEqual(kind && "options" in kind && kind.options.map(option => option.typeIds), [["111987", "121650"], ["142646"]]);
  const generation = ask(2017, { ...answers, kind: "passenger" });
  assert.equal(levelOf(generation), "unit");
  assert.deepEqual(generation && "options" in generation && generation.options.map(option => [option.label, option.detail, option.seriesId, option.typeIds]),
    [["Eski kasa · 2009–2017", "3008 I", "7997", ["111987"]], ["Yeni kasa · 2016–günümüz", "3008 II", "36935", ["121650"]]]);
  assert.deepEqual(ask(2017, { ...answers, kind: "passenger", unit: "3008-i" }), { typeId: "111987" });
  assert.deepEqual(ask(2017, { ...answers, kind: "passenger", unit: "3008-ii" }), { typeId: "121650" });
  assert.deepEqual(ask(2017, { ...answers, kind: "commercial" }), { typeId: "142646" });
});

test("2018 offers no engine of the first generation", () => {
  const first = new Set(types.filter(item => item.modelId === "7997" || item.modelId === "41572").map(item => item.id));
  for (const level of [{}, { fuel: "Petrol" }, { fuel: "Diesel" }]) {
    const question = ask(2018, level);
    for (const option of question && "options" in question ? question.options : []) assert.ok(!option.typeIds.some(id => first.has(id)), option.label);
  }
  assert.deepEqual(remainingTypes(types, series, {}, 2018, now).map(item => item.id).filter(id => first.has(id)), []);
});

test("engine rows are grouped by fuel, capacity and power and read in plain Turkish", () => {
  const rows = engineRows(types.filter(item => item.fuel === "Petrol" && fitsModelYear(item, 2017, now)));
  const row = rows.find(item => item.key === "Petrol|1199|96")!;
  assert.equal(row.label, "1.2 benzin · 96 kW (131 hp)");
  assert.deepEqual(row.typeIds, ["111987", "121650", "142646"]);
  assert.equal(row.detail, "1.2, 1.2 THP/ PureTech 130, PureTech 130 · 1199 cm³");
  assert.equal(engineRowLabel({ fuel: "Electric", cc: null, kw: 157, hp: 213 }), "Elektrik · 157 kW (213 hp)");
  assert.equal(engineRowLabel({ fuel: "Petrol/Electric", cc: 1598, kw: 165, hp: 224 }), "1.6 benzin / elektrik · 165 kW (224 hp)");
  assert.deepEqual(engineRows(types.filter(item => item.fuel === "Electric")).map(item => item.label), ["Elektrik · 157 kW (213 hp)"]);
});

test("a series is commercial only by a whole word after its family word", () => {
  assert.equal(seriesKind("OMEGA A Caravan (V87)"), "passenger");
  assert.equal(seriesKind("DB11 Vantage (AM)"), "passenger");
  assert.equal(seriesKind("VANEO (414)"), "passenger");
  assert.equal(seriesKind("3008 I MPV (0U_)"), "passenger");
  assert.equal(seriesKind("DUCATO Box Body/MPV (250_)"), "commercial");
  assert.equal(seriesKind("DUCATO Platform/Chassis (250_)"), "commercial");
  assert.equal(seriesKind("3008 Van (0U_)"), "commercial");
  assert.equal(seriesKind("HILUX Pick-up (N1_)"), "commercial");
  assert.equal(seriesKind("TRANSIT Van (V184)"), "commercial");
  assert.equal(seriesKind("Van (X)"), "passenger");
});

test("body words become the names a customer knows", () => {
  assert.equal(seriesBodyWord("A4 B8 Saloon (8K2)"), "Sedan");
  assert.equal(seriesBodyWord("A4 B8 Avant (8K5)"), "Station wagon");
  assert.equal(seriesBodyWord("C-CLASS T-Model (S204)"), "Station wagon");
  assert.equal(seriesBodyWord("Z4 Roadster (E89)"), "Cabrio");
  assert.equal(seriesBodyWord("3008 Van (0U_)"), "Panelvan");
  assert.equal(seriesBodyWord("DUCATO Platform/Chassis (250_)"), "Şasi kamyonet");
  assert.equal(seriesBodyWord("3008 III (KA_, KB_, KC_)"), null);
});

test("the representative is a passenger type producing in that year, then the newer one, then the lowest id", () => {
  assert.equal(representative(types.filter(item => ["111987", "121650", "142646"].includes(item.id)), series, 2016).id, "121650");
  assert.equal(representative(types.filter(item => ["111987", "121650", "142646"].includes(item.id)), series, 2017).id, "121650");
  assert.equal(representative(types.filter(item => ["142640", "30823"].includes(item.id)), series, 2012).id, "30823");
  const open = type(1, "A", 1000, "Petrol", 70, 51, "2010-01", null, 1), closed = type(2, "B", 1000, "Petrol", 70, 51, "2012-01", "2014-12", 1);
  const plain: PickerSeries[] = [{ id: "1", label: "X", kind: "passenger", body: null, unit: null, dateFrom: null }];
  assert.equal(representative([closed, open], plain, 2016).id, "1");
  assert.equal(representative([closed, open], plain, 2013).id, "2");
  const twin = type(3, "C", 1000, "Petrol", 70, 51, "2012-01", "2014-12", 1);
  assert.equal(representative([twin, closed], plain, 2013).id, "2");
});

test("types fitting the same products of a category collapse to one choice", () => {
  const candidates = remainingTypes(types, series, { fuel: "Petrol", engine: "Petrol|1199|96" }, 2017, now);
  assert.deepEqual(candidates.map(item => item.id), ["111987", "121650", "142646"]);
  const collapsed = collapseByFitGroups(candidates, [["111987", "121650"], ["142646"]], series, 2017);
  assert.deepEqual(collapsed.map(item => item.id), ["121650", "142646"]);
  assert.deepEqual(collapseByFitGroups(candidates, [["111987", "121650", "142646"]], series, 2017).map(item => item.id), ["121650"]);
  assert.deepEqual(collapseByFitGroups(candidates, [], series, 2017).map(item => item.id), ["111987", "121650", "142646"]);
  const rest = [...types.filter(item => !candidates.includes(item)), ...collapseByFitGroups(candidates, [["111987", "121650", "142646"]], series, 2017)];
  assert.deepEqual(nextQuestion(rest, series, { fuel: "Petrol", engine: "Petrol|1199|96" }, 2017, now), { typeId: "121650" });
});

test("series of one generation are told apart by their body, same-series duplicates by version", () => {
  const unitA = unit("a4-b8", "A4 B8", "2007–2015");
  const bodies: PickerSeries[] = [
    { id: "1", label: "A4 B8 Saloon (8K2)", kind: "passenger", body: null, unit: unitA, dateFrom: "2007-11" },
    { id: "2", label: "A4 B8 Avant (8K5)", kind: "passenger", body: null, unit: unitA, dateFrom: "2007-11" },
  ];
  const sameEngine = [type(10, "2.0 TDI", 1968, "Diesel", 143, 105, "2007-11", "2011-12", 1), type(11, "2.0 TDI (CAGA)", 1968, "Diesel", 143, 105, "2008-06", "2011-12", 2)];
  const body = nextQuestion(sameEngine, bodies, {}, 2010, now);
  assert.equal(levelOf(body), "body");
  assert.deepEqual(body && "options" in body && body.options.map(option => [option.label, option.seriesId]), [["Sedan", "1"], ["Station wagon", "2"]]);
  assert.deepEqual(nextQuestion(sameEngine, bodies, { body: "2" }, 2010, now), { typeId: "11" });

  const twins = [type(20, "2.0 TDI (CAGA)", 1968, "Diesel", 143, 105, "2007-11", "2009-05", 1), type(21, "2.0 TDI (CJAA)", 1968, "Diesel", 143, 105, "2009-06", "2011-12", 1)];
  const version = nextQuestion(twins, bodies, {}, 2009, now);
  assert.equal(levelOf(version), "version");
  assert.deepEqual(version && "options" in version && version.options.map(option => [option.label, option.detail]),
    [["2.0 TDI", "11.2007 – 05.2009"], ["2.0 TDI", "06.2009 – 12.2011"]]);
  assert.deepEqual(nextQuestion(twins, bodies, { version: "21" }, 2009, now), { typeId: "21" });
});

test("a model year no type can carry has no question", () => {
  assert.equal(ask(2000), null);
});

test("types fitting the same listed products group; a type fitting none stays alone", () => {
  const listed = new Set(["a", "b", "c"]);
  // Types 1 and 2 fit {a, b} (extra unlisted products are ignored), 3 fits {c}, 4 and 5 fit nothing listed.
  const fitted = [["b", "a", "x"], ["a", "b"], ["c"], ["x"], []];
  assert.deepEqual(groupBySignature([1, 2, 3, 4, 5], fitted, listed), [[1, 2], [3], [4], [5]]);
  assert.deepEqual(groupBySignature([1, 2], [["a"], ["b"]], listed), [[1], [2]]);
  assert.deepEqual(groupBySignature([], [], listed), []);
});

test("the fitGroups parameter is 1 to 12 positive integer ids", () => {
  assert.deepEqual(parseFitTypeIds("1,2,2,30"), ["1", "2", "30"]);
  assert.equal(parseFitTypeIds(Array.from({ length: 12 }, (_, i) => i + 1).join(","))?.length, 12);
  assert.equal(parseFitTypeIds(Array.from({ length: 13 }, (_, i) => i + 1).join(",")), null);
  for (const bad of ["", "1,", "0", "-1", "1,x", "1.5", "2147483648", "12345678901", " 1"]) assert.equal(parseFitTypeIds(bad), null, bad);
});

test("two lines built side by side keep their names instead of old and new body (Ford Transit Custom and Transit)", () => {
  // Real TecDoc rows of the Transit family (data/vehicle_types.csv): the Custom's type ran to 2023, years after the
  // V363 started, so these are two current lines, not a generation change.
  const transit: PickerType[] = [
    type(118533, "2.0 EcoBlue", 1995, "Diesel", 105, 77, "2015-12", "2023-12", 11095),
    type(119468, "2.0 EcoBlue", 1995, "Diesel", 105, 77, "2016-03", null, 11953),
  ];
  const lines: PickerSeries[] = [
    { id: "11095", label: "Transit Custom V362 Van (FY, FZ)", kind: "commercial", body: null, unit: unit("transit-custom-v362", "Transit Custom V362", "2012–günümüz"), dateFrom: "2012-09" },
    { id: "11953", label: "Transit V363 Van (FCD, FDD)", kind: "commercial", body: null, unit: unit("transit-v363", "Transit V363", "2013–günümüz"), dateFrom: "2013-08" },
  ];
  const question = nextQuestion(transit, lines, { fuel: "Diesel", engine: "Diesel|1995|77" }, 2018, now);
  assert.equal(question && "level" in question ? question.level : null, "unit");
  assert.deepEqual(question && "options" in question && question.options.map(option => option.label),
    ["Transit Custom V362 · 2012–günümüz", "Transit V363 · 2013–günümüz"]);
});

test("the year before the model keeps only the families built that year (Renault 4 of 1962 and of 2025)", () => {
  // Real series dates of Renault (vehicle_models): the 4 family holds the 1962–1993 car and the 2025 one.
  const family = (key: string, models: { dateFrom: string | null; dateTo: string | null }[]) => ({ key, models });
  const renault = [
    family("4", [{ dateFrom: "2025-01", dateTo: null }, { dateFrom: "1962-04", dateTo: "1993-12" }]),
    family("clio", [{ dateFrom: "2019-05", dateTo: null }, { dateFrom: "2012-07", dateTo: "2019-12" }]),
    family("undated", [{ dateFrom: null, dateTo: null }]),
  ];
  assert.deepEqual(familiesForYear(renault, 2019, now).map(item => item.key), ["clio", "undated"]);
  assert.deepEqual(familiesForYear(renault, 1994, now).map(item => item.key), ["4", "undated"]);
  assert.equal(seriesFitsYear({ dateFrom: "1962-04", dateTo: "1993-12" }, 1995, now), false);
  const years = brandYears(renault.flatMap(item => item.models), now);
  assert.equal(years[0], now + 1);
  assert.equal(years.at(-1), 1962);
  assert.equal(years.includes(1994), true);
  assert.equal(years.includes(2000), false);
  assert.equal(engineRowFuel("Diesel|1461|85"), "Diesel");
});

test("families whose every series is commercial form the commercial group", () => {
  const family = (key: string, names: string[]) => ({ key, models: names.map(name => ({ name })) });
  const groups = splitCommercialFamilies([family("clio", ["CLIO V (B7_)", "CLIO IV Grandtour (KH_)"]), family("master", ["MASTER III Van (FV)", "MASTER III Platform/Chassis (EV, HV, UV)"]), family("kangoo", ["KANGOO (KC0/1_)", "KANGOO Express (FC0/1_)"])]);
  assert.deepEqual(groups.passenger.map(item => item.key), ["clio", "kangoo"]);
  assert.deepEqual(groups.commercial.map(item => item.key), ["master"]);
});

test("engineNote names the model year's engines a card fits, and nothing when it fits them all (#1756)", () => {
  const rows = engineRows(types.filter(item => fitsModelYear(item, 2012, now)));
  const all = new Set(rows.flatMap(row => row.typeIds));
  assert.equal(engineNote(all, rows), undefined);
  assert.equal(engineNote(new Set(), rows), undefined);
  const diesel = rows.find(row => row.label.startsWith("2.0 dizel"))!;
  assert.equal(engineNote(new Set([diesel.typeIds[0]]), rows), `Yalnız: ${diesel.label}`);
  // Beyond three rows the labels shorten to size and fuel, at most three named.
  const most = new Set(rows.slice(1).flatMap(row => row.typeIds));
  const note = engineNote(most, rows)!;
  assert.match(note, /^Yalnız: /);
  assert.ok(!note.includes("kW"), note);
});
