import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryFitRule, listingFitMode, type CategoryFitSetting } from "../src/modules/store/category-fit-settings";

const setting = (categoryId: number, vehicleIndependent: boolean, hideUnverified = false): CategoryFitSetting => ({ categoryId, vehicleIndependent, hideUnverified });
const off = categoryFitRule([], []);

test("a flag on the category itself applies", () => {
  const rule = categoryFitRule([967, 975], [setting(975, true)]);
  assert.deepEqual(rule, { vehicleIndependent: true, hideUnverified: true, independentFrom: 975, hideFrom: 975 });
});

test("a flag on an ancestor is inherited and names its source", () => {
  const rule = categoryFitRule([956, 957, 958], [setting(956, true)]);
  assert.equal(rule.vehicleIndependent, true);
  assert.equal(rule.independentFrom, 956);
});

test("a flag on a sibling or descendant does not apply", () => {
  assert.equal(categoryFitRule([967, 968], [setting(975, true)]).vehicleIndependent, false);
  assert.equal(categoryFitRule([967], [setting(975, true)]).vehicleIndependent, false);
});

test("no category or no settings means both flags off", () => {
  assert.deepEqual(off, { vehicleIndependent: false, hideUnverified: false, independentFrom: null, hideFrom: null });
  assert.equal(categoryFitRule([1, 2], []).hideUnverified, false);
});

test("vehicle-independent implies hide-unverified; hide alone does not imply independent", () => {
  const hideOnly = categoryFitRule([5], [setting(5, false, true)]);
  assert.deepEqual({ ind: hideOnly.vehicleIndependent, hide: hideOnly.hideUnverified }, { ind: false, hide: true });
  assert.equal(categoryFitRule([5], [setting(5, true, false)]).hideUnverified, true);
});

const mode = (over: Partial<Parameters<typeof listingFitMode>[0]> = {}) => listingFitMode({ hasVehicle: true, fits: undefined, modelYear: 0, rule: off, ...over });

test("an ordinary category with a vehicle narrows automatically and shows the section and notes", () => {
  assert.deepEqual(mode(), { fits: undefined, autoFits: true, unverifiedSection: true, noFitNote: true });
});

test("no vehicle: no narrowing and fits=unverified reads as the plain listing", () => {
  assert.deepEqual(mode({ hasVehicle: false, fits: "unverified" }), { fits: undefined, autoFits: false, unverifiedSection: true, noFitNote: true });
});

test("a model year or an explicit fits stops the automatic narrowing", () => {
  assert.equal(mode({ modelYear: 2015 }).autoFits, false);
  assert.equal(mode({ fits: "vehicle" }).autoFits, false);
  assert.equal(mode({ fits: "unverified" }).fits, "unverified");
});

test("a vehicle-independent category is never narrowed and drops the notes and the section", () => {
  const rule = categoryFitRule([956], [setting(956, true)]);
  assert.deepEqual(mode({ rule, fits: "unverified" }), { fits: undefined, autoFits: false, unverifiedSection: false, noFitNote: false });
});

test("hide-unverified alone keeps the narrowing and the notes but drops the section and fits=unverified", () => {
  const rule = categoryFitRule([5], [setting(5, false, true)]);
  assert.deepEqual(mode({ rule, fits: "unverified" }), { fits: undefined, autoFits: true, unverifiedSection: false, noFitNote: true });
});
