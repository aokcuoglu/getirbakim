import assert from "node:assert/strict";
import { test } from "node:test";
import { BudgetExceeded, generationPickCategory, partialSeriesNote, withinBudget } from "../src/modules/store/generation-pick";

// The wiper category's generation picker (#1702): which categories use it and when a card is labelled "Yalnız: …".

test("the wiper blade category and its descendants pick by generation, the rest of the wiper tree does not", () => {
  assert.equal(generationPickCategory({ path: [3, 606, 607] }), true);
  assert.equal(generationPickCategory({ path: [3, 606, 607, 6071] }), true);
  for (const path of [[3], [3, 606], [3, 606, 610], [3, 606, 609], [3, 606, 608], [3, 252]]) assert.equal(generationPickCategory({ path }), false, path.join(">"));
});

const clio = [{ id: "1", name: "CLIO IV (BH_)" }, { id: "2", name: "CLIO IV GRANDTOUR (KH_)" }, { id: "3", name: "CLIO IV Hatchback Van (BH_)" }];

test("a card fitting every series, none, or a single-series unit has no note", () => {
  assert.equal(partialSeriesNote(clio, new Set(["1", "2", "3"])), null);
  assert.equal(partialSeriesNote(clio, new Set()), null);
  assert.equal(partialSeriesNote(clio, new Set(["9"])), null);
  assert.equal(partialSeriesNote(clio.slice(0, 1), new Set(["1"])), null);
});

test("a card fitting some series names them without the chassis codes", () => {
  assert.equal(partialSeriesNote(clio, new Set(["2"])), "Yalnız: Clio IV Grandtour");
  assert.equal(partialSeriesNote(clio, new Set(["1", "2"])), "Yalnız: Clio IV, Clio IV Grandtour");
});

test("the chassis code stays when dropping it would make two series read the same", () => {
  const golf = [{ id: "1", name: "GOLF VII (5G1)" }, { id: "2", name: "GOLF VII (BQ1)" }, { id: "3", name: "GOLF VII Variant (BA5)" }];
  assert.equal(partialSeriesNote(golf, new Set(["2"])), "Yalnız: Golf VII (BQ1)");
});

test("every fitted series is named, however many", () => {
  const many = ["A", "B", "C", "D", "E"].map((name, index) => ({ id: String(index), name: `SERIE ${name}` }));
  assert.equal(partialSeriesNote(many, new Set(["0", "1", "2", "3"])), "Yalnız: Serie A, Serie B, Serie C, Serie D");
});

test("withinBudget falls back on a slow or failing load and leaves no unhandled rejection (#1706)", async () => {
  const unhandled: unknown[] = [];
  const record = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", record);
  try {
    const misses: unknown[] = [];
    const onMiss = (reason: unknown) => misses.push(reason);
    assert.deepEqual(await withinBudget(new Promise<string[]>(() => undefined), 10, [], onMiss), []);
    let rejectLate: (error: Error) => void = () => undefined;
    const late = new Promise<string[]>((_, reject) => { rejectLate = reject; });
    assert.deepEqual(await withinBudget(late, 10, [], onMiss), []);
    rejectLate(new Error("late"));
    assert.deepEqual(await withinBudget(Promise.reject(new Error("boom")), 50, [], onMiss), []);
    assert.deepEqual(await withinBudget(Promise.resolve(["ok"]), 50, [], onMiss), ["ok"]);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(unhandled, []);
    assert.equal(misses.length, 3);
    assert.ok(misses[0] instanceof BudgetExceeded && misses[1] instanceof BudgetExceeded && !(misses[2] instanceof BudgetExceeded));
  } finally {
    process.off("unhandledRejection", record);
  }
});
