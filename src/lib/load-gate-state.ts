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

const holder = globalThis as typeof globalThis & { __foregroundLoads?: Gate; __storefrontAdmission?: { listing: number; heavy: number }; __proxyAborts?: { watched: number; aborted: number } };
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

const aborts = () => (holder.__proxyAborts ??= { watched: 0, aborted: 0 });

/** Proxied requests seen and how many of them had their connection closed before the response finished (a client giving up or a server-side socket reset; Next cannot tell them apart) (`abt=<aborted>/<watched>`, #1486 step 0). */
export const proxyAborts = () => ({ ...aborts() });
/**
 * Counts one proxied request and, when its signal aborts (Next aborts it only when the connection closes before the response
 * finished: next/dist/server/web/spec-extension/adapters/next-request.js), the abort once. Nothing is kept: the listener dies with the signal.
 */
export function noteProxyRequest(signal: AbortSignal | undefined) {
  const counts = aborts();
  counts.watched++;
  if (!signal) return;
  if (signal.aborted) counts.aborted++;
  else signal.addEventListener("abort", () => { counts.aborted++; }, { once: true });
}
