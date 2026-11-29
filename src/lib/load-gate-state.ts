// Settings and shared state of the foreground load gate (src/lib/load-gate.ts), kept free of server-only and node imports so
// the proxy (src/proxy.ts) can read them. The proxy bundle and the server bundle each hold a copy of this module, so all
// state lives on globalThis, like the gate's own.
export type Lane = { running: number; queue: { length: number }; shed: number; warnedAt?: number };
export type Gate = Lane & { heavy?: Lane };

export const defaultLoads = 6;
export const defaultHeavyLoads = 3;
export const queuePerSlot = 4;
export const defaultWaitMs = 10_000;

export const setting = (name: string) => {
  const text = process.env[name]?.trim();
  const value = text ? Number(text) : NaN;
  return Number.isInteger(value) && value >= 0 ? value : undefined;
};
export const limitNow = () => setting("STALE_CACHE_FOREGROUND_LOADS") ?? defaultLoads;
export const heavyLimitNow = () => setting("STALE_CACHE_FOREGROUND_HEAVY_LOADS") ?? defaultHeavyLoads;
export const queueCap = (limit: number) => setting("STALE_CACHE_FOREGROUND_QUEUE") ?? queuePerSlot * limit;
export const waitMs = () => setting("STALE_CACHE_FOREGROUND_WAIT_MS") ?? defaultWaitMs;

export type LaneLoad = { running: number; queued: number; limit: number; cap: number };
export type GateLoad = { listing: LaneLoad; heavy: LaneLoad };

const holder = globalThis as typeof globalThis & { __foregroundLoads?: Gate; __storefrontAdmission?: { listing: number; heavy: number } };
const laneLoad = (lane: Lane, limit: number): LaneLoad => ({ running: lane.running, queued: lane.queue.length, limit, cap: queueCap(limit) });

/** What the gate holds right now, or null when no gate exists in this process yet (nothing to judge: admit). */
export function gateLoad(): GateLoad | null {
  const gate = holder.__foregroundLoads;
  if (!gate?.heavy) return null;
  return { listing: laneLoad(gate, limitNow()), heavy: laneLoad(gate.heavy, heavyLimitNow()) };
}

const refusals = () => (holder.__storefrontAdmission ??= { listing: 0, heavy: 0 });

/** Requests the proxy answered with 503 so far, per lane (`adm=` in the memory log line). */
export const admissionRefusals = () => ({ ...refusals() });
export const countRefusal = (lane: "listing" | "heavy") => { refusals()[lane]++; };
