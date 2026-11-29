import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  answerRows, applyVehicleDiff, assertTreeValid, brandSlugCollisions, buildSourceTree, csvChanges, diffVehicleTree, manufacturerRow, mergeCsv, modelRow,
  modificationRow, sourceModel, sourceType, vehicleCsvHeaders, type SourceModificationRow, type SourceTree,
} from "../src/modules/enrichment/parts2world-vehicle-sync";
import { catalogPathPattern } from "../src/modules/enrichment/parts2world-adapter";
import { fetchVehicleTree, fetchVehicleTreeClosing, lazyTreeFetcher, vehicleTreeApiPath } from "../src/modules/enrichment/parts2world-vehicle-tree";
import { brandDisplayName, readVehicleCatalogImport, vehicleFuelNames, vehicleSearchText, type VehicleTree } from "../src/modules/store/vehicle-catalog-import";

const fixture = async (name: string) => JSON.parse(await readFile(path.join("tests", "fixtures", `parts2world-${name}.json`), "utf8")) as unknown;
const row = (over: Partial<SourceModificationRow> = {}): SourceModificationRow => ({ id: 1, name: "1.0 TSI", cc: 999, fuelType: "Petrol", hp: 86, kwt: 63,
  yearOfConstrFrom: "2017-01", yearOfConstrTo: "2019-07", ...over });

test("real parts2world answers parse and map", async () => {
  const manufacturers = answerRows(manufacturerRow, await fixture("manufacturers"), "manufacturers").rows;
  assert.deepEqual(manufacturers.map(m => m.name), ["AION", "AUDI", "VW"]);
  const models = answerRows(modelRow, await fixture("models"), "models/121").rows;
  const amarok = sourceModel({ ...models[0], id: 8636 }, 121);
  assert.deepEqual(amarok, { model: { id: 8636, brand_id: 121, name: "AMAROK (2HA, 2HB, S1B, S6B, S7A, S7B, AGD)", date_from: "2010-09-01", date_to: null }, datesIgnored: false });
  const mods = answerRows(modificationRow, await fixture("modifications"), "modifications/121/1").rows;
  const eGolf = sourceType(mods[0], 5);
  assert.deepEqual(eGolf, { id: 101041, model_id: 5, name: "e-Golf", cc: null, fuel_type: "Electric", hp: 115, kwt: 85, year_of_constr_from: "2014-03-01", year_of_constr_to: "2017-02-01" });
});

test("every fuel type seen at the source maps to a Turkish name", () => {
  for (const fuel of ["Diesel", "Electric", "Petrol", "Petrol/Compressed Natural Gas (CNG)", "Petrol/Electric", "Petrol/Ethanol"]) assert.ok(vehicleFuelNames[fuel], fuel);
});

test("sourceType accepts valid rows and skips with a reason", () => {
  assert.deepEqual(sourceType(row(), 9), { id: 1, model_id: 9, name: "1.0 TSI", cc: 999, fuel_type: "Petrol", hp: 86, kwt: 63, year_of_constr_from: "2017-01-01", year_of_constr_to: "2019-07-01" });
  assert.deepEqual(sourceType(row({ fuelType: "Steam" }), 9), { skip: "unmapped_fuel" });
  assert.deepEqual(sourceType(row({ hp: 0 }), 9), { skip: "invalid_power" });
  assert.deepEqual(sourceType(row({ kwt: null }), 9), { skip: "invalid_power" });
  assert.deepEqual(sourceType(row({ hp: 86.5 }), 9), { skip: "invalid_power" });
  assert.deepEqual(sourceType(row({ yearOfConstrFrom: "" }), 9), { skip: "missing_start" });
  assert.deepEqual(sourceType(row({ yearOfConstrFrom: "2017-13" }), 9), { skip: "invalid_month" });
  assert.deepEqual(sourceType(row({ yearOfConstrFrom: "2019-08", yearOfConstrTo: "2019-07" }), 9), { skip: "invalid_month" });
  for (const cc of [0, -5, null, undefined, 1.5]) assert.equal((sourceType(row({ cc }), 9) as { cc: number | null }).cc, null);
});

test("numeric strings and long dates are accepted by the schema", () => {
  const parsed = answerRows(modificationRow, { data: [{ id: "7", name: " X ", cc: "1600", fuelType: "Diesel", hp: "90", kwt: "66", yearOfConstrFrom: "2010-05-01", yearOfConstrTo: null }] }, "t").rows[0];
  assert.deepEqual(sourceType(parsed, 1), { id: 7, model_id: 1, name: "X", cc: 1600, fuel_type: "Diesel", hp: 90, kwt: 66, year_of_constr_from: "2010-05-01", year_of_constr_to: null });
});

test("sourceModel never overwrites with bad dates", () => {
  const model = (datefrom: string, dateto: string) => sourceModel({ id: 3, name: "M", datefrom, dateto }, 1);
  assert.deepEqual(model("2010-13", "2012-01"), { model: { id: 3, brand_id: 1, name: "M", date_from: null, date_to: null }, datesIgnored: true });
  assert.equal(model("2012-05", "2012-01").datesIgnored, true);
  assert.equal(model("2012-05", "").datesIgnored, false);
});

test("buildSourceTree records ignored dates, skips and incomplete branches; throws naming the path on a bad shape", () => {
  const tree = buildSourceTree({
    manufacturers: { data: [{ id: 1, name: "A" }, { id: 2, name: "B" }] },
    models: new Map<number, unknown>([[1, { data: [{ id: 10, name: "M", datefrom: "bad", dateto: null }] }], [2, null]]),
    modifications: new Map<string, unknown>([["1/10", { data: [{ id: 100, name: "T", fuelType: "Nope", hp: 1, kwt: 1, yearOfConstrFrom: "2000-01" }] }]]),
    incomplete: ["models/3"],
  });
  assert.deepEqual(tree.ignoredModelDates, [10]);
  assert.deepEqual(tree.skipped, [{ id: 100, model_id: 10, name: "T", reason: "unmapped_fuel" }]);
  assert.deepEqual(tree.incomplete, ["models/3"]);
  assert.throws(() => buildSourceTree({ manufacturers: { rows: [] }, models: new Map(), modifications: new Map() }), /manufacturers/);
});

test("malformed rows are skipped and reported, never thrown", () => {
  const rows = (...data: unknown[]) => answerRows(modificationRow, { data }, "t").rows;
  const [noPower, emptyName, badId, textPower] = rows(
    { id: 1, name: "a", fuelType: "Petrol", hp: "", kwt: null, yearOfConstrFrom: "2000-01" },
    { id: 2, name: "  ", fuelType: "Petrol", hp: 1, kwt: 1, yearOfConstrFrom: "2000-01" },
    { id: 0, name: "c", fuelType: "Petrol", hp: 1, kwt: 1, yearOfConstrFrom: "2000-01" },
    { id: 4, name: "d", fuelType: "Petrol", hp: "abc", kwt: 1, yearOfConstrFrom: "2000-01" });
  assert.deepEqual(sourceType(noPower, 1), { skip: "invalid_power" });
  assert.deepEqual(sourceType(emptyName, 1), { skip: "invalid_row" });
  assert.deepEqual(sourceType(badId, 1), { skip: "invalid_row" });
  assert.deepEqual(sourceType(textPower, 1), { skip: "invalid_power" });
  const tree = buildSourceTree({
    manufacturers: { data: [{ id: 1, name: "A" }, { id: "x", name: "B" }, "junk", { id: 3, name: "" }, { id: 1, name: "A again" }] },
    models: new Map<number, unknown>([[1, { data: [{ id: 10, name: "M", datefrom: "2000-01" }, { name: "no id" }, 5, { id: 10, name: "dup" }] }]]),
    modifications: new Map<string, unknown>([["1/10", { data: [{ id: 7, name: "T", fuelType: "Petrol", hp: 1, kwt: 1, yearOfConstrFrom: "2000-01" }, null, { id: 7, name: "dup" }, { name: "x" }] }]]),
  });
  assert.deepEqual(tree.brands, [{ id: 1, name: "A" }]);
  assert.deepEqual([...tree.invalidRows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), [
    { where: "manufacturers", index: 2, id: null }, { where: "manufacturers", index: null, id: 3 }, { where: "manufacturers", index: null, id: null },
    { where: "models/1", index: 2, id: null }, { where: "models/1", index: null, id: null }].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  assert.deepEqual(tree.duplicateIds, { brands: [1], models: [10], types: [7] });
  assert.deepEqual(tree.types.map(t => t.id), [7]);
  assert.deepEqual(tree.skipped.map(t => [t.id, t.reason]), [[null, "invalid_row"], [null, "invalid_row"]]);
});

test("vehicleSearchText and brandDisplayName literals", () => {
  assert.equal(brandDisplayName("VW"), "VOLKSWAGEN");
  assert.equal(brandDisplayName("AUDI"), "AUDI");
  const brand = { name: "VW", display_name: "VOLKSWAGEN" };
  assert.equal(vehicleSearchText(brand, "GOLF VII", { name: "1.0 TSI", fuel_type: "Petrol", fuel_name: "Benzin", hp: 86, kwt: 63, cc: 999 }), "volkswagen vw golf vii 1.0 tsi benzin petrol  86 hp / 63 kw 999");
  assert.equal(vehicleSearchText(brand, "GOLF VII", { name: "e-Golf", fuel_type: "Petrol/Electric", fuel_name: "Benzin / Elektrik", hp: 115, kwt: 85, cc: null }),
    "volkswagen vw golf vii e-golf benzin / elektrik petrol/electric hibrit hybrid 115 hp / 85 kw ");
});

// ---- diff ----
const brandVw = { id: 1, name: "VW", display_name: "VOLKSWAGEN" };
const typeRow = (over: Partial<VehicleTree["vehicles"][number]> & { id: number }): VehicleTree["vehicles"][number] => {
  const base = { model_id: 10, name: "1.0 TSI", cc: 999, fuel_type: "Petrol", fuel_name: "Benzin", hp: 86, kwt: 63, year_of_constr_from: "2017-01-01", year_of_constr_to: "2019-07-01", ...over };
  return { ...base, search_text: vehicleSearchText(brandVw, base.model_id === 10 ? "GOLF" : "POLO", base) };
};
const current = (): VehicleTree => ({
  brands: [brandVw],
  models: [{ id: 10, brand_id: 1, name: "GOLF", date_from: "2012-01-01", date_to: "2019-01-01" }, { id: 11, brand_id: 1, name: "POLO", date_from: "2010-01-01", date_to: null }],
  vehicles: [typeRow({ id: 100 }), typeRow({ id: 101, name: "2.0 TDI", fuel_type: "Diesel", fuel_name: "Dizel" }), typeRow({ id: 102, model_id: 11 })],
});
const base = { model_id: 10, name: "1.0 TSI", cc: 999, fuel_type: "Petrol", hp: 86, kwt: 63, year_of_constr_to: "2019-07-01" };
const stype = (over: Partial<SourceTree["types"][number]> & { id: number }): SourceTree["types"][number] => ({ ...base, year_of_constr_from: "2017-01-01", ...over });
const source = (over: Partial<SourceTree> = {}): SourceTree => ({
  brands: [{ id: 1, name: "VW" }],
  models: [{ id: 10, brand_id: 1, name: "GOLF", date_from: "2012-01-01", date_to: "2019-01-01" }, { id: 11, brand_id: 1, name: "POLO", date_from: "2010-01-01", date_to: null }],
  types: [stype({ id: 100 }), stype({ id: 101, name: "2.0 TDI", fuel_type: "Diesel" }), stype({ id: 102, model_id: 11 })],
  skipped: [], ignoredModelDates: [], incomplete: [], invalidRows: [], duplicateIds: { brands: [], models: [], types: [] }, ...over,
});

test("identical trees give an empty diff", () => {
  const diff = diffVehicleTree(current(), source());
  assert.deepEqual([diff.brands.insert, diff.models.insert, diff.models.update, diff.types.insert, diff.types.update], [[], [], [], [], []]);
  assert.deepEqual(diff.missingAtSource, { brands: [], models: [], types: [] });
  assert.deepEqual(applyVehicleDiff(current(), diff), current());
});

test("inserts, updates, kept values, moves", () => {
  const src = source({
    brands: [{ id: 1, name: "Volkswagen" }, { id: 2, name: "AION" }],
    models: [...source().models, { id: 12, brand_id: 2, name: "S", date_from: "2020-01-01", date_to: null }],
    types: [stype({ id: 100, hp: 90, kwt: 66 }), stype({ id: 101, name: "2.0 TDI", fuel_type: "Diesel", cc: null, year_of_constr_to: null }),
      stype({ id: 102, model_id: 10 }), stype({ id: 103, model_id: 12, name: "NEW", fuel_type: "Electric", cc: null })],
  });
  const diff = diffVehicleTree(current(), src);
  assert.deepEqual(diff.brands.insert, [{ id: 2, name: "AION", display_name: "AION" }]);
  assert.deepEqual(diff.brandNameDiffers, [{ id: 1, ours: "VW", source: "Volkswagen" }]);
  assert.equal(diff.models.insert.length, 1);
  assert.deepEqual(diff.types.insert.map(t => [t.id, t.fuel_name]), [[103, "Elektrik"]]);
  assert.deepEqual(diff.updatedFields.types, { hp: 1, kwt: 1, model_id: 1 });
  assert.deepEqual(diff.keptOurs, { "types.cc": 1, "types.year_of_constr_to": 1 });
  const updated = new Map(diff.types.update.map(u => [u.row.id, u.row]));
  assert.equal(updated.has(101), false);
  assert.equal(updated.get(102)?.model_id, 10);
  assert.match(updated.get(102)?.search_text ?? "", /golf/);
  const merged = applyVehicleDiff(current(), diff);
  assert.deepEqual(merged.vehicles.map(t => t.id), [100, 101, 102, 103]);
});

test("a renamed model recomputes the search text of all its types", () => {
  const src = source({ models: [{ id: 10, brand_id: 1, name: "GOLF NEU", date_from: "2012-01-01", date_to: "2019-01-01" }, source().models[1]] });
  const diff = diffVehicleTree(current(), src);
  assert.deepEqual(diff.updatedFields.models, { name: 1 });
  assert.deepEqual(diff.types.update.map(u => [u.row.id, u.searchTextOnly]), [[100, true], [101, true]]);
  assert.deepEqual(diff.updatedFields.types, {});
  assert.match(diff.types.update[0].row.search_text, /golf neu/);
  assert.deepEqual(csvChanges(diff).types, []);
  assert.deepEqual(csvChanges(diff).models, [[10, "GOLF NEU", "2012-01", "2019-01", 1]]);
});

test("null dates keep ours; missing and skipped are reported, never deleted", () => {
  const src = source({
    models: [{ id: 10, brand_id: 1, name: "GOLF", date_from: null, date_to: null }],
    types: [stype({ id: 100 })], skipped: [{ id: 101, model_id: 10, name: "x", reason: "invalid_power" }],
  });
  const diff = diffVehicleTree(current(), src);
  assert.deepEqual(diff.models.update, []);
  assert.deepEqual(diff.keptOurs, { "models.date_from": 1, "models.date_to": 1 });
  assert.deepEqual(diff.types.update, []);
  assert.deepEqual(diff.missingAtSource, { brands: [], models: [11], types: [102] });
  const incomplete = diffVehicleTree(current(), { ...src, incomplete: ["models/1"] });
  assert.deepEqual(incomplete.missingAtSource, { brands: [], models: [], types: [] });
  const oneModel = diffVehicleTree(current(), { ...src, incomplete: ["modifications/1/11"] });
  assert.deepEqual(oneModel.missingAtSource.types, []);
  assert.deepEqual(oneModel.missingAtSource.models, [11]);
});

test("a merged date range that would be inverted keeps both of our dates", () => {
  // Source start 2030 with no end against our end 2019 (and the mirror case: source end 2005 against our start 2012).
  const model = (over: Partial<VehicleTree["models"][number]>) => ({ ...source().models[0], ...over });
  const fromSource = diffVehicleTree(current(), source({ models: [model({ name: "GOLF 2", date_from: "2030-01-01", date_to: null }), source().models[1]] }));
  assert.deepEqual(fromSource.rangeConflicts.models, [10]);
  assert.deepEqual(fromSource.models.update.map(m => [m.id, m.name, m.date_from, m.date_to]), [[10, "GOLF 2", "2012-01-01", "2019-01-01"]]);
  assert.deepEqual(fromSource.updatedFields.models, { name: 1 });
  const toSource = diffVehicleTree(current(), source({ models: [model({ date_from: null, date_to: "2005-01-01" }), source().models[1]] }));
  assert.deepEqual(toSource.rangeConflicts.models, [10]);
  assert.deepEqual(toSource.models.update, []);
  assert.deepEqual(toSource.keptOurs, {});
  const typeFrom = diffVehicleTree(current(), source({ types: [stype({ id: 100, year_of_constr_from: "2030-01-01", year_of_constr_to: null, hp: 99 }), ...source().types.slice(1)] }));
  assert.deepEqual(typeFrom.rangeConflicts.types, [100]);
  const [only] = typeFrom.types.update;
  assert.deepEqual([only.row.hp, only.row.year_of_constr_from, only.row.year_of_constr_to], [99, "2017-01-01", "2019-07-01"]);
  assert.deepEqual(typeFrom.updatedFields.types, { hp: 1 });
  const typeTo = diffVehicleTree(current(), source({ types: [stype({ id: 100, year_of_constr_from: "2000-01-01", year_of_constr_to: "2005-01-01" }), ...source().types.slice(1)] }));
  assert.deepEqual(typeTo.rangeConflicts.types, []);
  assert.deepEqual(typeTo.updatedFields.types, { year_of_constr_from: 1, year_of_constr_to: 1 });
  const mirror = current();
  mirror.vehicles[0] = typeRow({ id: 100, year_of_constr_from: "2012-01-01", year_of_constr_to: null });
  const mirrorDiff = diffVehicleTree(mirror, source({ types: [stype({ id: 100, year_of_constr_from: "2000-01-01", year_of_constr_to: "2005-01-01" }), ...source().types.slice(1)] }));
  assert.deepEqual(mirrorDiff.rangeConflicts.types, []);
  const mirrorConflict = diffVehicleTree(mirror, source({ types: [stype({ id: 100, year_of_constr_from: null as unknown as string, year_of_constr_to: "2005-01-01" }), ...source().types.slice(1)] }));
  assert.deepEqual(mirrorConflict.rangeConflicts.types, [100]);
  assert.equal(mirrorConflict.types.update.length, 0);
});

test("assertTreeValid mirrors the schema checks", () => {
  assertTreeValid(current());
  const bad = current();
  bad.models[0] = { ...bad.models[0], date_from: "2030-01-01" };
  bad.vehicles[0] = { ...bad.vehicles[0], hp: 0 };
  assert.throws(() => assertTreeValid(bad), /2 satır\): model 10, tip 100/);
});

test("existing models under another source brand, and new brand slugs that collide, are reported", () => {
  const diff = diffVehicleTree(current(), source({ brands: [{ id: 1, name: "VW" }, { id: 2, name: "V W" }, { id: 3, name: "V-W" }],
    models: [{ ...source().models[0], brand_id: 2 }, source().models[1]] }));
  assert.deepEqual(diff.modelBrandDiffers, [{ id: 10, ours: 1, source: 2 }]);
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  assert.deepEqual(brandSlugCollisions(current(), diff, slug).map(c => [c.id, c.collidesWith.id]), [[2, 1], [3, 1]]);
  assert.deepEqual(brandSlugCollisions(current(), diff, name => name).map(c => c.id), []);
});

// ---- CSV ----
const realLine = '104196,"K 1300 S ""30 Jahre K-Modelle"" (K40)",1293,Petrol,175,129,"2012-10",,12111';
const typesHeader = '"id","name","cc","fuel_type","hp","kwt","year_of_constr_from","year_of_constr_to","model_id"';

test("mergeCsv keeps unchanged lines, replaces in place, appends with quoting", () => {
  const text = `${typesHeader}\n${realLine}\n5,Plain,,Diesel,90,66,"2010-01","2011-02",7\n`;
  assert.equal(mergeCsv(text, vehicleCsvHeaders.types, []), text);
  const merged = mergeCsv(text, vehicleCsvHeaders.types, [[5, 'He said "hi", ok', null, "Diesel", 91, 67, "2010-01", null, 7], [9, "N", 1000, "Petrol", 1, 1, "2000-01", "2001-01", 2]]);
  assert.equal(merged, `${typesHeader}\n${realLine}\n5,"He said ""hi"", ok",,"Diesel",91,67,"2010-01",,7\n9,"N",1000,"Petrol",1,1,"2000-01","2001-01",2\n`);
});

test("mergeCsv refuses what it cannot keep intact", () => {
  const ok = `${typesHeader}\n${realLine}\n`;
  const h = vehicleCsvHeaders.types;
  assert.throws(() => mergeCsv(ok.replaceAll("\n", "\r\n"), h, []), /CR/);
  assert.throws(() => mergeCsv(`${typesHeader}\n1,"bad,,,,,,,\n`, h, []), /odd number of quotes/);
  assert.throws(() => mergeCsv(`"id","name"\n${realLine}\n`, h, []), /header/);
  assert.throws(() => mergeCsv(ok, h, [[1, "a"]]), /expected 9/);
  assert.throws(() => mergeCsv(ok, h, [[1, "a\nb", null, "x", 1, 1, "2000-01", null, 1]]), /newline/);
  assert.throws(() => mergeCsv(ok, h, [[1, "a", null, "x", 1, 1, "2000-01", null, 1], [1, "b", null, "x", 1, 1, "2000-01", null, 1]]), /Duplicate/);
});

test("mergeCsv is the identity on the real CSV files", async () => {
  for (const [key, file] of [["brands", "vehicle_brands.csv"], ["models", "vehicle_models.csv"], ["types", "vehicle_types.csv"]] as const) {
    const text = await readFile(path.join("data", file), "utf8");
    assert.equal(mergeCsv(text, vehicleCsvHeaders[key], []), text, file);
  }
});

test("round trip: merged CSV files read back as the applied diff", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "p2w-vehicles-"));
  await writeFile(path.join(dir, "vehicle_brands.csv"), '"id","name"\n1,VW\n');
  await writeFile(path.join(dir, "vehicle_models.csv"), '"id","name","date_from","date_to","brand_id"\n10,"GOLF, VII","2012-01","2019-01",1\n11,POLO,"2010-01",,1\n');
  await writeFile(path.join(dir, "vehicle_types.csv"), `${typesHeader}\n100,"1.0 TSI",999,Petrol,86,63,"2017-01","2019-07",10\n102,"1.0",999,Petrol,86,63,"2017-01","2019-07",11\n`);
  const before = await readVehicleCatalogImport(dir);
  const src: SourceTree = { brands: [{ id: 1, name: "VW" }, { id: 2, name: "AION" }],
    models: [{ id: 10, brand_id: 1, name: 'GOLF "VII", neu', date_from: "2012-01-01", date_to: "2019-01-01" }, { id: 12, brand_id: 2, name: "S", date_from: "2020-01-01", date_to: null }],
    types: [{ id: 100, model_id: 10, name: "1.0 TSI", cc: null, fuel_type: "Petrol/Electric", hp: 90, kwt: 66, year_of_constr_from: "2017-01-01", year_of_constr_to: null },
      { id: 103, model_id: 12, name: "N", cc: null, fuel_type: "Electric", hp: 100, kwt: 74, year_of_constr_from: "2020-01-01", year_of_constr_to: null }],
    skipped: [], ignoredModelDates: [], incomplete: [], invalidRows: [], duplicateIds: { brands: [], models: [], types: [] } };
  const diff = diffVehicleTree(before, src);
  const changes = csvChanges(diff);
  for (const [key, file] of [["brands", "vehicle_brands.csv"], ["models", "vehicle_models.csv"], ["types", "vehicle_types.csv"]] as const) {
    const target = path.join(dir, file);
    await writeFile(target, mergeCsv(await readFile(target, "utf8"), vehicleCsvHeaders[key], changes[key]));
  }
  assert.deepEqual(await readVehicleCatalogImport(dir), applyVehicleDiff(before, diff));
  assert.equal(diff.types.update.find(u => u.row.id === 100)?.row.cc, 999);
});

// ---- fetch cache ----
test("fetchVehicleTree caches answers, 404s, tolerates skippable errors and resumes after a hard failure", async () => {
  const answers: Record<string, unknown> = {
    "manufacturers/": { data: [{ id: 1, name: "A" }, { id: 2, name: "B" }] },
    "models/1/": { data: [{ id: 10, name: "M", datefrom: "2000-01", dateto: null }] },
    "models/2/": null,
    "modifications/1/10/": { data: [] },
  };
  const calls: string[] = [];
  const fetcher = async (p: string) => { calls.push(p); if (!(p in answers)) throw new Error(`boom ${p}`); return answers[p]; };
  const dir = await mkdtemp(path.join(tmpdir(), "p2w-tree-"));
  const first = await fetchVehicleTree({ fetch: fetcher, cacheDir: dir });
  assert.equal(first.fetched, 4);
  assert.equal(first.answers.models.get(2), null);
  assert.deepEqual(await readdir(path.join(dir, "models")), ["1.json", "2.json"]);
  calls.length = 0;
  const second = await fetchVehicleTree({ fetch: fetcher, cacheDir: dir });
  assert.deepEqual([calls.length, second.cached], [0, 4]);
  await fetchVehicleTree({ fetch: fetcher, cacheDir: dir, refetch: true });
  assert.equal(calls.length, 4);

  const dir2 = await mkdtemp(path.join(tmpdir(), "p2w-tree-"));
  const soft = await fetchVehicleTree({ fetch: async p => { if (p === "models/2/") throw new Error("soft"); return fetcher(p); }, cacheDir: dir2, skippable: e => (e as Error).message === "soft" });
  assert.deepEqual(soft.incomplete, ["models/2"]);
  assert.deepEqual(await readdir(path.join(dir2, "models")), ["1.json"]);

  const dirBad = await mkdtemp(path.join(tmpdir(), "p2w-tree-"));
  await assert.rejects(fetchVehicleTree({ fetch: async p => (p === "manufacturers/" ? answers[p] : p === "models/1/" ? { oops: true } : null), cacheDir: dirBad }), /models\/1/);

  const dir3 = await mkdtemp(path.join(tmpdir(), "p2w-tree-"));
  await assert.rejects(fetchVehicleTree({ fetch: async p => { if (p === "models/1/") throw new Error("hard"); return fetcher(p); }, cacheDir: dir3 }), /hard/);
  assert.deepEqual(await readdir(dir3), ["manufacturers.json"]);
});

test("vehicleTreeApiPath gives paths the catalog client accepts", () => {
  for (const relative of ["manufacturers/", "models/121/", "modifications/121/8636/"]) assert.match(vehicleTreeApiPath(relative), catalogPathPattern, relative);
  assert.doesNotMatch(vehicleTreeApiPath("models/x/"), catalogPathPattern);
});

test("lazyTreeFetcher opens the network side once, only for an uncached path, and closes it", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "p2w-lazy-"));
  const answers: Record<string, unknown> = { "manufacturers/": { data: [{ id: 1, name: "AUDI" }] }, "models/1/": { data: [] } };
  let starts = 0, closes = 0;
  const lazy = () => lazyTreeFetcher(async () => { starts++; return { fetch: async p => answers[p] ?? null, close: async () => { closes++; } }; });
  const first = lazy();
  await fetchVehicleTree({ fetch: first.fetch, cacheDir: dir });
  await first.close();
  assert.deepEqual([starts, closes], [1, 1]);
  const cachedOnly = lazy();
  await fetchVehicleTree({ fetch: cachedOnly.fetch, cacheDir: dir });
  await cachedOnly.close();
  assert.deepEqual([starts, closes], [1, 1], "a run answered from the cache opens nothing");
  const failing = lazyTreeFetcher(async () => { throw new Error("locked"); });
  await assert.rejects(failing.fetch("manufacturers/"), /locked/);
  await failing.close();
});

test("fetchVehicleTreeClosing closes the fetcher on success and when the source blocks", async () => {
  let closes = 0;
  const blocked = lazyTreeFetcher(async () => ({ fetch: async () => { throw new Error("HTTP 403"); }, close: async () => { closes++; } }));
  await assert.rejects(fetchVehicleTreeClosing(blocked, { cacheDir: await mkdtemp(path.join(tmpdir(), "p2w-blocked-")) }), /HTTP 403/);
  assert.equal(closes, 1);
  const fine = lazyTreeFetcher(async () => ({ fetch: async p => (p === "manufacturers/" ? { data: [] } : null), close: async () => { closes++; } }));
  const tree = await fetchVehicleTreeClosing(fine, { cacheDir: await mkdtemp(path.join(tmpdir(), "p2w-fine-")) });
  assert.equal(tree.fetched, 1);
  assert.equal(closes, 2);
});
