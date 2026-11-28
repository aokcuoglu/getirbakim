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
// Compute filters and ids first, then enter `foregroundLoad`.
//
// State is on globalThis like the stale-cache one: the instrumentation and server bundles each hold a copy of this module.
type Waiter = { grant: () => void };
type Gate = { running: number; queue: Waiter[]; shed: number; warnedAt?: number; context: AsyncLocalStorage<true> };
const holder = globalThis as typeof globalThis & { __foregroundLoads?: Gate };
const gate = (holder.__foregroundLoads ??= { running: 0, queue: [], shed: 0, context: new AsyncLocalStorage<true>() });
const defaultLoads = 6;
const queuePerSlot = 4;
const defaultWaitMs = 10_000;
const warnEveryMs = 60_000;
const setting = (name: string) => {
  const text = process.env[name]?.trim();
  const value = text ? Number(text) : NaN;
  return Number.isInteger(value) && value >= 0 ? value : undefined;
};
const limitNow = () => setting("STALE_CACHE_FOREGROUND_LOADS") ?? defaultLoads;
const queueCap = (limit: number) => setting("STALE_CACHE_FOREGROUND_QUEUE") ?? queuePerSlot * limit;
const waitMs = () => setting("STALE_CACHE_FOREGROUND_WAIT_MS") ?? defaultWaitMs;

/** Statements running, queued and shed so far, and the cap, for the memory log line (`fg=`). */
export const foregroundLoadStats = () => ({ running: gate.running, queued: gate.queue.length, shed: gate.shed, limit: limitNow() });

/** Runs `run` marked as background work: it is already capped elsewhere (stale-cache.ts) and bypasses this gate. */
export const inBackground = <T>(run: () => Promise<T>): Promise<T> => gate.context.run(true, run);

const warn = (limit: number) => {
  const now = Date.now();
  if (now - (gate.warnedAt ?? 0) < warnEveryMs) return;
  gate.warnedAt = now;
  console.warn(`Listing reads: ${gate.running} running, ${gate.queue.length} queued, ${gate.shed} shed (limit ${limit})`);
};
const release = () => {
  const next = gate.queue.shift();
  if (next) next.grant(); else gate.running--;
};
const shedNow = (limit: number): never => {
  gate.shed++;
  warn(limit);
  throw new LoadShedError();
};

/**
 * Runs one database statement under the gate. Pass only the statement execution (see the invariant above). A `signal`
 * lets a waiting caller leave the queue when it aborts; a statement already running is never cancelled.
 */
export async function foregroundLoad<T>(run: () => Promise<T>, { signal }: { signal?: AbortSignal } = {}): Promise<T> {
  const limit = limitNow();
  if (limit === 0 || gate.context.getStore()) return run();
  signal?.throwIfAborted();
  if (gate.running < limit) gate.running++;
  else {
    const cap = queueCap(limit);
    const wait = waitMs();
    if (wait === 0 || (cap > 0 && gate.queue.length >= cap)) shedNow(limit);
    warn(limit);
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        grant: () => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); resolve(); },
      };
      const leave = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        gate.queue.splice(gate.queue.indexOf(waiter), 1);
      };
      function onAbort() { leave(); reject(signal!.reason); }
      // Not unref()ed: it lives at most `wait` and is cleared when the waiter settles.
      const timer = setTimeout(() => {
        leave();
        gate.shed++;
        warn(limit);
        reject(new LoadShedError());
      }, wait);
      signal?.addEventListener("abort", onAbort, { once: true });
      gate.queue.push(waiter);
    });
  }
  try {
    return await run();
  } finally {
    release();
  }
}
