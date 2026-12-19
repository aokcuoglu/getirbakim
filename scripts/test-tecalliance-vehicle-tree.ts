import assert from "node:assert/strict";
import test from "node:test";
import { applyVehicleDiff, assertTreeValid, diffVehicleTree } from "../src/modules/enrichment/parts2world-vehicle-sync";
import { linkageTargetsRequest, modelSeriesRows, tecallianceAdditions, targetRows, yearMonth } from "../src/modules/enrichment/tecalliance-vehicle-tree";
import type { VehicleTree } from "../src/modules/store/vehicle-catalog-import";

const current: VehicleTree = {
  brands: [{ id: 74, name: "MERCEDES-BENZ", display_name: "MERCEDES-BENZ" }],
  models: [{ id: 8034, brand_id: 74, name: "E-CLASS (W212)", date_from: "2009-01-01", date_to: "2016-12-01" }],
  vehicles: [{ id: 29269, model_id: 8034, name: "E 200 (212.034)", cc: 1991, fuel_type: "Petrol", fuel_name: "Benzin", hp: 184, kwt: 135,
    year_of_constr_from: "2013-01-01", year_of_constr_to: "2016-12-01", search_text: "x" }],
};
// Trimmed rows as the service answers them (2026-12-19).
const target = (extra: Record<string, unknown> = {}) => ({ linkageTargetId: 133955, linkageTargetType: "P", subLinkageTargetType: "V",
  description: "E 180 (212.040)", mfrId: 74, mfrName: "MERCEDES-BENZ", vehicleModelSeriesId: 8034, vehicleModelSeriesName: "E-CLASS (W212)",
  beginYearMonth: "2013-08", endYearMonth: "2015-12", fuelType: "Petrol", horsePowerFrom: 156, horsePowerTo: 156, kiloWattsFrom: 115,
  kiloWattsTo: 115, capacityCC: 1595, engines: [{ id: 27830, code: "M 274.910" }], ...extra });
const rows = (...entries: unknown[]) => targetRows({ status: 200, total: entries.length, linkageTargets: entries }).rows;

test("the request asks one page of passenger targets in a country", () => {
  assert.deepEqual(linkageTargetsRequest("TR", 3), { getLinkageTargets: { provider: 22620, linkageTargetCountry: "TR", lang: "en",
    linkageTargetType: "P", perPage: 100, page: 3 } });
  assert.throws(() => targetRows({ status: 400, statusText: "Field 'country' must be not null." }));
});

test("a missing type is added under its existing model; a known one and an out-of-scope sub-type are not", () => {
  const { tree, outOfScope, alreadyOurs } = tecallianceAdditions(current, rows(target(), target({ linkageTargetId: 29269 }),
    target({ linkageTargetId: 9001, subLinkageTargetType: "B", vehicleModelSeriesId: 5000 }), target()), new Map());
  assert.deepEqual(tree.types, [{ id: 133955, model_id: 8034, name: "E 180 (212.040)", cc: 1595, fuel_type: "Petrol", hp: 156, kwt: 115,
    year_of_constr_from: "2013-08-01", year_of_constr_to: "2015-12-01" }]);
  assert.deepEqual([tree.brands, tree.models], [[], []]);
  assert.deepEqual(outOfScope, { B: 1 });
  assert.equal(alreadyOurs, 1);
  const diff = diffVehicleTree(current, tree);
  assert.deepEqual([diff.types.insert.map(type => type.fuel_name), diff.types.update, diff.models.update], [["Benzin"], [], []]);
  assertTreeValid(applyVehicleDiff(current, diff));
});

test("a new model takes its dates from the model series; a new brand is added once", () => {
  const series = modelSeriesRows({ status: 200, data: { array: [{ modelId: 36202, modelname: "E-CLASS (W213)", yearOfConstrFrom: 201601, yearOfConstrTo: null }] } });
  const { tree } = tecallianceAdditions(current, rows(
    target({ linkageTargetId: 126006, description: "E 180 (213.040)", vehicleModelSeriesId: 36202, vehicleModelSeriesName: "E-CLASS (W213)", beginYearMonth: "2016-01", endYearMonth: "2019-06" }),
    target({ linkageTargetId: 5, mfrId: 9999, mfrName: "NEW MAKE", vehicleModelSeriesId: 7777, vehicleModelSeriesName: "ONE (X1)", subLinkageTargetType: "L" }),
    target({ linkageTargetId: 6, mfrId: 9999, mfrName: "NEW MAKE", vehicleModelSeriesId: 7777, vehicleModelSeriesName: "ONE (X1)" }),
  ), new Map([[74, series]]));
  assert.deepEqual(tree.models, [
    { id: 36202, brand_id: 74, name: "E-CLASS (W213)", date_from: "2016-01-01", date_to: null },
    { id: 7777, brand_id: 9999, name: "ONE (X1)", date_from: null, date_to: null },
  ]);
  assert.deepEqual(tree.brands, [{ id: 9999, name: "NEW MAKE" }]);
  assert.deepEqual(tree.types.map(type => type.id), [126006, 5, 6]);
  assertTreeValid(applyVehicleDiff(current, diffVehicleTree(current, tree)));
});

test("unusable rows are skipped with a reason, never added, and a model under another brand is refused", () => {
  const { tree } = tecallianceAdditions(current, rows(
    target({ linkageTargetId: 1, fuelType: "Steam" }), target({ linkageTargetId: 2, kiloWattsFrom: null }),
    target({ linkageTargetId: 3, beginYearMonth: "" }), target({ linkageTargetId: 4, endYearMonth: "2010-01" }),
    target({ linkageTargetId: 7, mfrId: 75 }), target({ linkageTargetId: null }),
  ), new Map());
  assert.deepEqual(tree.skipped.map(row => [row.id, row.reason]), [[1, "unmapped_fuel"], [2, "invalid_power"], [3, "missing_start"], [4, "invalid_month"]]);
  assert.deepEqual(tree.invalidRows.map(row => row.id), [7, null]);
  assert.deepEqual([tree.types, tree.brands, tree.models], [[], [], []]);
});

test("model series months are yyyymm numbers", () => {
  assert.equal(yearMonth(201308), "2013-08");
  assert.equal(yearMonth(null), "");
  assert.equal(yearMonth(2013), "");
});

test("a brand without models in the country answers an empty string", () => {
  assert.deepEqual(modelSeriesRows({ data: "", status: 200 }), []);
  assert.throws(() => modelSeriesRows({ data: "x", status: 200 }));
});
