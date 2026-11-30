import assert from "node:assert/strict";
import { test } from "node:test";
import { uncoveredSlugLosses, vehicleTreeDelta } from "../src/modules/store/vehicle-catalog-delta";
import type { VehicleTree } from "../src/modules/store/vehicle-catalog-import";
import type { SlugLoss } from "../src/modules/store/vehicle-model-slug-snapshot";
import { parseVehicleImportArgs } from "./vehicle-import-args";

const type = (id: number, overrides: Partial<VehicleTree["vehicles"][number]> = {}): VehicleTree["vehicles"][number] => ({
  id, model_id: 10, name: `T${id}`, cc: 1600, fuel_type: "Petrol", fuel_name: "Benzin", hp: 100, kwt: 74,
  year_of_constr_from: "2010-01-01", year_of_constr_to: null, search_text: `t${id}`, ...overrides });
const tree = (): VehicleTree => ({
  brands: [{ id: 1, name: "AUDI", display_name: "AUDI" }],
  models: [{ id: 10, brand_id: 1, name: "A3", date_from: "2010-01-01", date_to: null }],
  vehicles: [type(100), type(101)],
});

test("identical trees give an empty delta", () => {
  const delta = vehicleTreeDelta(tree(), tree());
  for (const table of [delta.brands, delta.models, delta.types]) assert.deepEqual(table, { insert: [], update: [], onlyInDb: [] });
});

test("insert, update and DB-only rows are counted and DB-only rows are kept", () => {
  const db = tree();
  const source = tree();
  source.vehicles = [type(100, { hp: 110 }), type(102)];
  source.models.push({ id: 11, brand_id: 1, name: "A4", date_from: null, date_to: null });
  const delta = vehicleTreeDelta(db, source);
  assert.deepEqual(delta.types, { insert: [102], update: [100], onlyInDb: [101] });
  assert.deepEqual(delta.models, { insert: [11], update: [], onlyInDb: [] });
  assert.deepEqual(delta.merged.vehicles.map(row => row.id).sort(), [100, 101, 102]);
  assert.equal(delta.merged.vehicles.find(row => row.id === 100)?.hp, 110);
});

test("a date-only change counts as an update", () => {
  const source = tree();
  source.models[0].date_to = "2020-05-01";
  assert.deepEqual(vehicleTreeDelta(tree(), source).models.update, [10]);
});

test("uncoveredSlugLosses: string and null targets are covered, a missing key is not", () => {
  const loss = (slug: string): SlugLoss => ({ makeId: "1", make: "AUDI", slug, series: [], movedTo: [] });
  const makes = new Map([["1", "audi"]]);
  const redirects = { "audi/a3": "a3-8p", "audi/a4": null };
  assert.deepEqual(uncoveredSlugLosses([loss("a3"), loss("a4"), loss("a5")], redirects, makes).map(item => item.slug), ["a5"]);
});

test("the import argument parser rejects unknown and repeated flags", () => {
  assert.deepEqual(parseVehicleImportArgs([]), { dryRun: false, treeOnly: false, allowSlugLoss: false });
  assert.deepEqual(parseVehicleImportArgs(["--tree-only", "--allow-slug-loss"]), { dryRun: false, treeOnly: true, allowSlugLoss: true });
  assert.throws(() => parseVehicleImportArgs(["--write"]));
  assert.throws(() => parseVehicleImportArgs(["--dry-run", "--dry-run"]));
  assert.throws(() => parseVehicleImportArgs(["--dry-run", "--tree-only"]));
});
