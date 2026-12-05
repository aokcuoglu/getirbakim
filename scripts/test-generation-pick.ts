import assert from "node:assert/strict";
import { test } from "node:test";
import { BudgetExceeded, generationPickCategories, generationPickCategory, generationPickNotes, partialSeriesNote, withinBudget } from "../src/modules/store/generation-pick";

// The generation picker's categories (#1702, #1705): which categories use it and when a card is labelled "Yalnız: …".

test("wiper blades, cabin filters and bulbs (with descendants) pick by generation, their parents and siblings do not", () => {
  for (const path of [[3, 606, 607], [3, 606, 607, 6071], [3, 241, 246], [3, 895, 1074], [3, 895, 1074, 11062]]) assert.equal(generationPickCategory({ path }), true, path.join(">"));
  for (const path of [[3], [3, 606], [3, 606, 610], [3, 606, 609], [3, 606, 608], [3, 252], [3, 241], [3, 241, 242], [3, 895], [3, 895, 951], [967, 1142], [3, 296, 320]]) assert.equal(generationPickCategory({ path }), false, path.join(">"));
});

test("the sheet copy comes from the deepest generation-pick category on the path", () => {
  const wiper = generationPickNotes({ path: [3, 606, 607] });
  assert.equal(wiper?.lead, "Ön silecek aynı nesilde kasa tipine ve motora göre değişmez; nesli seçmen yeterli.");
  assert.equal(wiper?.caution, "Arka silecek kasa tipine göre değişebilir; ürünlerdeki “Yalnız: …” etiketine dikkat et.");
  assert.equal(generationPickNotes({ path: [3, 895, 1074, 11062] }), generationPickCategories[1074]);
  assert.equal(generationPickNotes({ path: [3, 241, 246] }), generationPickCategories[246]);
  assert.equal(generationPickNotes({ path: [3, 252] }), undefined);
  for (const [id, notes] of Object.entries(generationPickCategories)) assert.ok(notes.lead.trim(), id);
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

test("a series with a known unique body type is named by it", () => {
  const withBodies = [{ id: "1", name: "CLIO IV (BH_)", body: "Hatchback" }, { id: "2", name: "CLIO IV Sport Tourer (KH_)", body: "Station wagon" }, { id: "3", name: "CLIO IV Estate Van (KH_)", body: "Kombi van" }];
  assert.equal(partialSeriesNote(withBodies, new Set(["2"])), "Yalnız: Station wagon");
  assert.equal(partialSeriesNote(withBodies, new Set(["1", "3"])), "Yalnız: Hatchback, Kombi van");
});

test("a series of unknown body type keeps its name next to one with a body type", () => {
  const mixed = [{ id: "1", name: "CLIO IV (BH_)", body: "Hatchback" }, { id: "2", name: "CLIO IV Sport Tourer (KH_)", body: null }, { id: "3", name: "CLIO IV Estate Van (KH_)" }];
  assert.equal(partialSeriesNote(mixed, new Set(["1", "2"])), "Yalnız: Hatchback, Clio IV Sport Tourer");
});

test("series sharing a body type keep their distinguishing names", () => {
  const shared = [{ id: "1", name: "GOLF VII (5G1)", body: "Hatchback" }, { id: "2", name: "GOLF VII (BQ1)", body: "Hatchback" }, { id: "3", name: "GOLF VII Variant (BA5)", body: "Station wagon" }];
  assert.equal(partialSeriesNote(shared, new Set(["2", "3"])), "Yalnız: Golf VII (BQ1), Station wagon");
});

test("a unit member without products here still makes a shared body type ambiguous", () => {
  const compared = [{ id: "1", name: "GOLF VII (5G1)", body: "Hatchback" }, { id: "2", name: "GOLF VII Variant (BA5)", body: "Station wagon" }];
  const unit = [...compared, { body: "Hatchback" }];
  assert.equal(partialSeriesNote(compared, new Set(["1"]), unit), "Yalnız: Golf VII");
  assert.equal(partialSeriesNote(compared, new Set(["2"]), unit), "Yalnız: Station wagon");
});

test("an empty or blank body type counts as unknown", () => {
  const blank = [{ id: "1", name: "CLIO IV (BH_)", body: "" }, { id: "2", name: "CLIO IV Sport Tourer (KH_)", body: "  " }];
  assert.equal(partialSeriesNote(blank, new Set(["2"])), "Yalnız: Clio IV Sport Tourer");
});

test("full coverage has no note even when body types are known", () => {
  const full = [{ id: "1", name: "CLIO IV (BH_)", body: "Hatchback" }, { id: "2", name: "CLIO IV Sport Tourer (KH_)", body: "Station wagon" }];
  assert.equal(partialSeriesNote(full, new Set(["1", "2"])), null);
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
