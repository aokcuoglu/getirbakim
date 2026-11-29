import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { LoadShedError } from "@/lib/db-errors";

// Process-wide gate on the heavy foreground listing statements (#1479). #1471 caps background loads; a cold key still runs
// its statements for a visitor, and a distributed burst of distinct cold URLs started hundreds at once and exhausted the
// pool. STALE_CACHE_FOREGROUND_LOADS (default 6, 0: unlimited, the rollback) statements run; further ones wait in a FIFO
// queue of STALE_CACHE_FOREGROUND_QUEUE (default 4 x the cap, 0: unbounded) for at most STALE_CACHE_FOREGROUND_WAIT_MS
// (default 10000, the pool acquire timeout of db.ts, since cold production statements take up to ~20 s; 0: no queueing) and are then shed with a LoadShedError, before they touch the pool. A shed statement fails
// its cache load, so the stale cache serves a previous or stored value when it has one (the existing failure path).
//
// Invariant: a gated section is the statement execution and nothing else. It must never await another gated section, a
// cache load or anything else that may take a slot, or a slot holder would wait on a queued inner load and deadlock.
// Compute filters and ids first, then enter `foregroundLoad`. The same holds across lanes: a heavy section never awaits
// a listing-gated one either, and no caller holds two slots.
//
// Lanes (#1481): the default listing lane (STALE_CACHE_FOREGROUND_LOADS) and a separate `heavy` lane
// (STALE_CACHE_FOREGROUND_HEAVY_LOADS, default 3, 0: unlimited) for the 30 s / 64MB statements (search order, price order
// build, priced page ids), so a burst of them cannot occupy every listing slot. Lanes are additive and independent; they
// share the queue wait (STALE_CACHE_FOREGROUND_WAIT_MS) and queue cap setting (STALE_CACHE_FOREGROUND_QUEUE, default
// 4 x the lane's limit). Pool math (max 15): background 4 + listing 6 + heavy 3 = 13, so the lanes together cannot
// exhaust the pool.
//
// State is on globalThis like the stale-cache one: the instrumentation and server bundles each hold a copy of this module.
type Waiter = { grant: () => void };
type Lane = { running: number; queue: Waiter[]; shed: number; warnedAt?: number };
type Gate = Lane & { heavy?: Lane; context: AsyncLocalStorage<true> };
const holder = globalThis as typeof globalThis & { __foregroundLoads?: Gate };
const gate = (holder.__foregroundLoads ??= { running: 0, queue: [], shed: 0, context: new AsyncLocalStorage<true>() });
// An older copy of the state (hot reload) has no heavy lane yet.
const heavy = (gate.heavy ??= { running: 0, queue: [], shed: 0 });
const defaultLoads = 6;
const defaultHeavyLoads = 3;
const queuePerSlot = 4;
const defaultWaitMs = 10_000;
const warnEveryMs = 60_000;
const setting = (name: string) => {
  const text = process.env[name]?.trim();
  const value = text ? Number(text) : NaN;
  return Number.isInteger(value) && value >= 0 ? value : undefined;
};
const limitNow = () => setting("STALE_CACHE_FOREGROUND_LOADS") ?? defaultLoads;
const heavyLimitNow = () => setting("STALE_CACHE_FOREGROUND_HEAVY_LOADS") ?? defaultHeavyLoads;
const queueCap = (limit: number) => setting("STALE_CACHE_FOREGROUND_QUEUE") ?? queuePerSlot * limit;
const waitMs = () => setting("STALE_CACHE_FOREGROUND_WAIT_MS") ?? defaultWaitMs;
const laneStats = (lane: Lane, limit: number) => ({ running: lane.running, queued: lane.queue.length, shed: lane.shed, limit });

/** Statements running, queued and shed so far, and the cap, for the memory log line (`fg=`; the heavy lane is `fgh=`). */
export const foregroundLoadStats = () => ({ ...laneStats(gate, limitNow()), heavy: laneStats(heavy, heavyLimitNow()) });

/** Runs `run` marked as background work: it is already capped elsewhere (stale-cache.ts) and bypasses this gate. */
export const inBackground = <T>(run: () => Promise<T>): Promise<T> => gate.context.run(true, run);

const warn = (lane: Lane, limit: number) => {
  const now = Date.now();
  if (now - (lane.warnedAt ?? 0) < warnEveryMs) return;
  lane.warnedAt = now;
  console.warn(`${lane === heavy ? "Heavy listing reads" : "Listing reads"}: ${lane.running} running, ${lane.queue.length} queued, ${lane.shed} shed (limit ${limit})`);
};
const release = (lane: Lane) => {
  const next = lane.queue.shift();
  if (next) next.grant(); else lane.running--;
};
const shedNow = (lane: Lane, limit: number): never => {
  lane.shed++;
  warn(lane, limit);
  throw new LoadShedError();
};

/**
 * Runs one database statement under the gate. Pass only the statement execution (see the invariant above). A `signal`
 * lets a waiting caller leave the queue when it aborts; a statement already running is never cancelled. `lane: "heavy"`
 * uses the separate lane of the 30 s / 64MB statements.
 */
export async function foregroundLoad<T>(run: () => Promise<T>, { signal, lane: name }: { signal?: AbortSignal; lane?: "heavy" } = {}): Promise<T> {
  const lane = name === "heavy" ? heavy : gate;
  const limit = name === "heavy" ? heavyLimitNow() : limitNow();
  if (limit === 0 || gate.context.getStore()) return run();
  signal?.throwIfAborted();
  if (lane.running < limit) lane.running++;
  else {
    const cap = queueCap(limit);
    const wait = waitMs();
    if (wait === 0 || (cap > 0 && lane.queue.length >= cap)) shedNow(lane, limit);
    warn(lane, limit);
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        grant: () => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); resolve(); },
      };
      const leave = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        lane.queue.splice(lane.queue.indexOf(waiter), 1);
      };
      function onAbort() { leave(); reject(signal!.reason); }
      // Not unref()ed: it lives at most `wait` and is cleared when the waiter settles.
      const timer = setTimeout(() => {
        leave();
        lane.shed++;
        warn(lane, limit);
        reject(new LoadShedError());
      }, wait);
      signal?.addEventListener("abort", onAbort, { once: true });
      lane.queue.push(waiter);
    });
  }
  try {
    return await run();
  } finally {
    release(lane);
  }
}
