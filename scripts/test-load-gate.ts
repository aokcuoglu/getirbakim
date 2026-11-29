import test from "node:test";
import assert from "node:assert/strict";
import { foregroundLoad, foregroundLoadStats, inBackground } from "../src/lib/load-gate";
import { isLoadShed } from "../src/lib/db-errors";

const names = ["STALE_CACHE_FOREGROUND_LOADS", "STALE_CACHE_FOREGROUND_QUEUE", "STALE_CACHE_FOREGROUND_WAIT_MS", "STALE_CACHE_FOREGROUND_HEAVY_LOADS"] as const;
const pause = (ms: number) => new Promise(done => setTimeout(done, ms));
const deferred = <T = void>() => {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
};
const quiet = async <T>(run: () => Promise<T>) => {
  const original = console.warn;
  console.warn = () => {};
  try { return await run(); } finally { console.warn = original; }
};
/** Runs with the gate set to `loads`, `queue` and `waitMs`; settings are restored and the gate must be idle after. */
const withGate = async (settings: { loads: number; queue?: number; waitMs?: number; heavy?: number }, run: () => Promise<void>) => {
  const previous = names.map(name => process.env[name]);
  process.env.STALE_CACHE_FOREGROUND_LOADS = String(settings.loads);
  if (settings.queue !== undefined) process.env.STALE_CACHE_FOREGROUND_QUEUE = String(settings.queue); else delete process.env.STALE_CACHE_FOREGROUND_QUEUE;
  if (settings.waitMs !== undefined) process.env.STALE_CACHE_FOREGROUND_WAIT_MS = String(settings.waitMs); else delete process.env.STALE_CACHE_FOREGROUND_WAIT_MS;
  if (settings.heavy !== undefined) process.env.STALE_CACHE_FOREGROUND_HEAVY_LOADS = String(settings.heavy); else delete process.env.STALE_CACHE_FOREGROUND_HEAVY_LOADS;
  try {
    await quiet(run);
    const { heavy } = foregroundLoadStats();
    assert.deepEqual([foregroundLoadStats().running, foregroundLoadStats().queued, heavy.running, heavy.queued], [0, 0, 0, 0], "the gate is idle again");
  } finally {
    names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; });
  }
};
const shedBefore = () => foregroundLoadStats().shed;

test("the limit holds and a freed slot is handed to the oldest waiter (FIFO)", async () => {
  await withGate({ loads: 2 }, async () => {
    const order: string[] = [];
    const gates = [deferred(), deferred(), deferred(), deferred()];
    const job = (index: number) => foregroundLoad(async () => { order.push(`start${index}`); await gates[index].promise; order.push(`end${index}`); return index; });
    const all = [0, 1, 2, 3].map(job);
    await pause(5);
    assert.deepEqual(order, ["start0", "start1"]);
    assert.deepEqual([foregroundLoadStats().running, foregroundLoadStats().queued], [2, 2]);
    gates[0].resolve();
    await pause(5);
    assert.deepEqual(order.slice(2), ["end0", "start2"]);
    assert.equal(foregroundLoadStats().running, 2, "the slot was handed over, not freed");
    gates[1].resolve(); gates[2].resolve(); gates[3].resolve();
    assert.deepEqual(await Promise.all(all), [0, 1, 2, 3]);
    assert.deepEqual(order.filter(entry => entry.startsWith("start")), ["start0", "start1", "start2", "start3"]);
  });
});

test("a full queue sheds at once: the statement is not run and the counter moves", async () => {
  await withGate({ loads: 1, queue: 1, waitMs: 1000 }, async () => {
    const hold = deferred();
    const first = foregroundLoad(() => hold.promise);
    const second = foregroundLoad(async () => "queued");
    const before = shedBefore();
    let called = false;
    await assert.rejects(foregroundLoad(async () => { called = true; }), error => isLoadShed(error));
    assert.equal(called, false);
    assert.equal(shedBefore(), before + 1);
    hold.resolve();
    await first;
    assert.equal(await second, "queued");
  });
});

test("WAIT_MS 0 never queues", async () => {
  await withGate({ loads: 1, waitMs: 0 }, async () => {
    const hold = deferred();
    const first = foregroundLoad(() => hold.promise);
    await assert.rejects(foregroundLoad(async () => "x"), error => isLoadShed(error));
    assert.equal(foregroundLoadStats().queued, 0);
    hold.resolve();
    await first;
  });
});

test("a waiter past WAIT_MS is shed and the next call still gets a slot", async () => {
  await withGate({ loads: 1, waitMs: 20 }, async () => {
    const hold = deferred();
    const first = foregroundLoad(() => hold.promise);
    const before = shedBefore();
    await assert.rejects(foregroundLoad(async () => "late"), error => isLoadShed(error));
    assert.equal(shedBefore(), before + 1);
    assert.equal(foregroundLoadStats().queued, 0, "the timed-out waiter left the queue");
    hold.resolve();
    await first;
    assert.equal(await foregroundLoad(async () => "next"), "next");
  });
});

test("an abort while queued rejects with the signal's reason, leaves the queue and is not counted as shed", async () => {
  await withGate({ loads: 1, waitMs: 1000 }, async () => {
    const hold = deferred();
    const first = foregroundLoad(() => hold.promise);
    const controller = new AbortController();
    const reason = new Error("client left");
    let called = false;
    const waiting = foregroundLoad(async () => { called = true; }, { signal: controller.signal });
    await pause(5);
    assert.equal(foregroundLoadStats().queued, 1);
    const before = shedBefore();
    controller.abort(reason);
    await assert.rejects(waiting, error => error === reason);
    assert.equal(foregroundLoadStats().queued, 0);
    assert.equal(shedBefore(), before);
    hold.resolve();
    await first;
    assert.equal(called, false);
  });
});

test("an already aborted signal never queues or runs", async () => {
  await withGate({ loads: 1 }, async () => {
    const controller = new AbortController();
    controller.abort(new Error("gone"));
    let called = false;
    await assert.rejects(foregroundLoad(async () => { called = true; }, { signal: controller.signal }), /gone/);
    assert.equal(called, false);
    assert.equal(foregroundLoadStats().running, 0);
  });
});

test("LOADS=0 is unlimited", async () => {
  await withGate({ loads: 0 }, async () => {
    const hold = deferred();
    let started = 0;
    const all = Array.from({ length: 20 }, () => foregroundLoad(async () => { started++; await hold.promise; }));
    await pause(5);
    assert.equal(started, 20);
    assert.equal(foregroundLoadStats().running, 0);
    hold.resolve();
    await Promise.all(all);
  });
});

test("inBackground bypasses a full gate and takes no slot", async () => {
  await withGate({ loads: 1, waitMs: 0 }, async () => {
    const hold = deferred();
    const first = foregroundLoad(() => hold.promise);
    assert.equal(await inBackground(() => foregroundLoad(async () => "background")), "background");
    assert.equal(foregroundLoadStats().running, 1);
    await assert.rejects(foregroundLoad(async () => "foreground"), error => isLoadShed(error));
    hold.resolve();
    await first;
  });
});

test("a rejecting statement releases its slot", async () => {
  await withGate({ loads: 1 }, async () => {
    await assert.rejects(foregroundLoad(async () => { throw new Error("boom"); }), /boom/);
    assert.equal(foregroundLoadStats().running, 0);
    assert.equal(await foregroundLoad(async () => "ok"), "ok");
  });
});

test("work that awaits inner gated statements completes with the gate full, as long as the gate wraps statements only", async () => {
  await withGate({ loads: 2, queue: 0, waitMs: 2000 }, async () => {
    // Shape of a cold listing: several loads each compute their inputs from inner statements first (outside any gated
    // section) and then run their own statement under the gate.
    const statement = (value: string) => foregroundLoad(async () => { await pause(2); return value; });
    const load = async (id: number) => {
      const filter = await statement(`filter${id}`);
      const ids = await statement(`ids${id}`);
      return foregroundLoad(async () => { await pause(2); return `${filter}:${ids}`; });
    };
    const results = await Promise.race([Promise.all(Array.from({ length: 12 }, (_, id) => load(id))), pause(1500).then(() => "deadlock" as const)]);
    assert.notEqual(results, "deadlock");
    assert.equal((results as string[]).length, 12);
  });
});

test("the heavy lane caps at its own limit while the listing lane is full, and the reverse", async () => {
  await withGate({ loads: 1, heavy: 1, waitMs: 20 }, async () => {
    const hold = deferred();
    const listing = foregroundLoad(() => hold.promise);
    assert.equal(await foregroundLoad(async () => "heavy runs", { lane: "heavy" }), "heavy runs");
    const heavyHold = deferred();
    const heavy = foregroundLoad(() => heavyHold.promise, { lane: "heavy" });
    assert.deepEqual([foregroundLoadStats().running, foregroundLoadStats().heavy.running], [1, 1]);
    await assert.rejects(foregroundLoad(async () => "x", { lane: "heavy" }), error => isLoadShed(error));
    await assert.rejects(foregroundLoad(async () => "y"), error => isLoadShed(error));
    hold.resolve(); heavyHold.resolve();
    await Promise.all([listing, heavy]);
  });
});

test("a heavy shed counts only in the heavy stats", async () => {
  await withGate({ loads: 3, heavy: 1, queue: 0, waitMs: 0 }, async () => {
    const before = { listing: shedBefore(), heavy: foregroundLoadStats().heavy.shed };
    const hold = deferred();
    const running = foregroundLoad(() => hold.promise, { lane: "heavy" });
    await assert.rejects(foregroundLoad(async () => "x", { lane: "heavy" }), error => isLoadShed(error));
    assert.deepEqual([shedBefore() - before.listing, foregroundLoadStats().heavy.shed - before.heavy], [0, 1]);
    assert.equal(foregroundLoadStats().heavy.limit, 1);
    hold.resolve();
    await running;
  });
});

test("HEAVY_LOADS=0 leaves the heavy lane unlimited, and the default is 2", async () => {
  await withGate({ loads: 1, heavy: 0, waitMs: 0 }, async () => {
    const hold = deferred();
    const jobs = Array.from({ length: 5 }, () => foregroundLoad(() => hold.promise, { lane: "heavy" }));
    assert.equal(foregroundLoadStats().heavy.running, 0, "unlimited loads take no slot");
    hold.resolve();
    await Promise.all(jobs);
  });
  await withGate({ loads: 6, waitMs: 0 }, async () => {
    assert.equal(foregroundLoadStats().heavy.limit, 2);
    const hold = deferred();
    const jobs = [foregroundLoad(() => hold.promise, { lane: "heavy" }), foregroundLoad(() => hold.promise, { lane: "heavy" })];
    await assert.rejects(foregroundLoad(async () => "x", { lane: "heavy" }), error => isLoadShed(error));
    hold.resolve();
    await Promise.all(jobs);
  });
});

test("background work bypasses the heavy lane, and an abort leaves its queue", async () => {
  await withGate({ loads: 1, heavy: 1, waitMs: 1000 }, async () => {
    const hold = deferred();
    const first = foregroundLoad(() => hold.promise, { lane: "heavy" });
    assert.equal(await inBackground(() => foregroundLoad(async () => "background", { lane: "heavy" })), "background");
    const controller = new AbortController();
    const waiting = foregroundLoad(async () => "never", { lane: "heavy", signal: controller.signal });
    await pause(5);
    assert.equal(foregroundLoadStats().heavy.queued, 1);
    controller.abort();
    await assert.rejects(waiting);
    assert.deepEqual([foregroundLoadStats().heavy.queued, foregroundLoadStats().queued], [0, 0]);
    hold.resolve();
    await first;
  });
});

test("a listing statement then a heavy one in sequence under contention never deadlocks", async () => {
  await withGate({ loads: 2, heavy: 1, queue: 0, waitMs: 2000 }, async () => {
    const load = async (id: number) => {
      const ids = await foregroundLoad(async () => { await pause(2); return `ids${id}`; });
      return foregroundLoad(async () => { await pause(2); return ids; }, { lane: "heavy" });
    };
    const results = await Promise.race([Promise.all(Array.from({ length: 12 }, (_, id) => load(id))), pause(1500).then(() => "deadlock" as const)]);
    assert.notEqual(results, "deadlock");
    assert.equal((results as string[]).length, 12);
  });
});
