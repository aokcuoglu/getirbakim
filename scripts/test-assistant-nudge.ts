import assert from "node:assert/strict";
import test from "node:test";
import { createQueryGate, initialNudgeState, nudgeAfterSearch, nudgeClicked, nudgeFinished, readNudgeState, updateNudgeState, type NudgeState } from "../src/modules/search/assistant-nudge";

const plain = (id: string) => ({ id, corrected: false, empty: false });

function run(searches: { id: string; corrected?: boolean; empty?: boolean; click?: boolean }[]) {
  let state: NudgeState = initialNudgeState;
  const shown: boolean[] = [];
  for (const { id, corrected = false, empty = false, click = false } of searches) {
    const result = nudgeAfterSearch(state, { id, corrected, empty });
    state = result.state;
    shown.push(result.show);
    if (click) state = nudgeClicked(state);
  }
  return { state, shown };
}

test("a corrected search offers the assistant at once", () => {
  assert.deepEqual(run([{ id: "a", corrected: true }]).shown, [true]);
});

test("the third search offers it when the two before led to no product click", () => {
  assert.deepEqual(run([{ id: "a" }, { id: "b" }, { id: "c" }]).shown, [false, false, true]);
});

test("a product click resets the run", () => {
  assert.deepEqual(run([{ id: "a" }, { id: "b", click: true }, { id: "c" }, { id: "d" }]).shown, [false, false, false, false]);
  assert.deepEqual(run([{ id: "a" }, { id: "b", click: true }, { id: "c" }, { id: "d" }, { id: "e" }]).shown, [false, false, false, false, true]);
});

test("the offer is made once per session", () => {
  const { shown, state } = run([{ id: "a", corrected: true }, { id: "b", corrected: true }, { id: "c" }, { id: "d" }, { id: "e" }]);
  assert.deepEqual(shown, [true, false, false, false, false]);
  assert.equal(state.shown, true);
});

test("dismissing or opening the assistant ends the offers", () => {
  const done = nudgeFinished(initialNudgeState);
  assert.equal(nudgeAfterSearch(done, { id: "x", corrected: true, empty: false }).show, false);
  assert.equal(nudgeFinished(done), done);
});

test("a search without results counts but never offers", () => {
  assert.deepEqual(run([{ id: "a", empty: true }, { id: "b", empty: true }, { id: "c", empty: true }]).shown, [false, false, false]);
  assert.deepEqual(run([{ id: "a", empty: true }, { id: "b", empty: true }, { id: "c" }]).shown, [false, false, true]);
});

test("showing the same search again does not count it twice", () => {
  const first = nudgeAfterSearch(initialNudgeState, plain("a"));
  const again = nudgeAfterSearch(first.state, plain("a"));
  assert.equal(again.state.searches, 1);
  assert.equal(again.show, false);
});

function fakeStorage(): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); }, removeItem: key => { data.delete(key); } } as Storage & { data: Map<string, string> };
}

test("the stored record holds counters only", () => {
  const storage = fakeStorage();
  updateNudgeState(state => nudgeAfterSearch(state, plain("id-1")), storage);
  updateNudgeState(state => ({ state: nudgeClicked(state) }), storage);
  const raw = [...storage.data.values()].join("");
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ["done", "lastId", "searches", "shown", "unclicked"]);
  assert.equal(readNudgeState(storage).searches, 1);
});

test("malformed or unavailable storage falls back to the initial state", () => {
  const storage = fakeStorage();
  storage.setItem("gb-assistant-nudge", "{not json");
  assert.deepEqual(readNudgeState(storage), initialNudgeState);
  storage.setItem("gb-assistant-nudge", JSON.stringify({ searches: -4, unclicked: "x", shown: 1 }));
  assert.deepEqual(readNudgeState(storage), initialNudgeState);
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("full"); } } as unknown as Storage;
  assert.deepEqual(readNudgeState(broken), initialNudgeState);
  assert.doesNotThrow(() => updateNudgeState(state => nudgeAfterSearch(state, plain("a")), broken));
  assert.deepEqual(readNudgeState(undefined), initialNudgeState);
});

test("the same search text counts once: sort and filter changes bring new ids but not a new search", () => {
  const counts = createQueryGate();
  let state: NudgeState = initialNudgeState;
  for (const [key, id] of [["all|balata", "1"], ["all|balata", "2"], ["all|balata", "3"], ["all|balata", "4"]] as const) {
    if (counts(key)) state = nudgeAfterSearch(state, { id, corrected: false, empty: false }).state;
  }
  assert.equal(state.searches, 1);
  assert.equal(counts("code|balata"), true);
  assert.equal(counts("all|balata"), true);
});
