// When the floating launcher offers the part assistant after a search (#1931). Pure rules plus a sessionStorage record of
// counters only: no query text, no network. The offer is made at most once per session; dismissing it or opening the
// assistant ends it for the session.

export type NudgeState = {
  /** Counted searches this session. */
  searches: number;
  /** Consecutive counted searches since the last product click. */
  unclicked: number;
  /** The offer was made. */
  shown: boolean;
  /** Dismissed, or the assistant was opened: no more offers. */
  done: boolean;
  /** The search id last counted, so showing the same render again (back navigation) does not count twice. */
  lastId: string;
};

export const initialNudgeState: NudgeState = { searches: 0, unclicked: 0, shown: false, done: false, lastId: "" };

/**
 * A search's results were shown. Offer the assistant when the search was corrected (the shopper's words found nothing) or when
 * it is the third search and the two before it led to no product click. A search without results counts but never offers (the
 * empty page carries its own button).
 */
export function nudgeAfterSearch(state: NudgeState, search: { id?: string; corrected: boolean; empty: boolean }): { state: NudgeState; show: boolean } {
  if (state.done || state.shown || (search.id && search.id === state.lastId)) return { state, show: false };
  const show = !search.empty && (search.corrected || (state.searches + 1 >= 3 && state.unclicked >= 2));
  return { state: { ...state, searches: state.searches + 1, unclicked: state.unclicked + 1, shown: state.shown || show, lastId: search.id ?? state.lastId }, show };
}

/** Remembers the last search text counted (in memory): a re-render, a sort or a filter change shows the same search again and must not advance the counters. */
export function createQueryGate() {
  let last = "";
  return (key: string) => {
    if (key === last) return false;
    last = key;
    return true;
  };
}

/** A product was opened from a search result: the run of unclicked searches starts over. */
export const nudgeClicked = (state: NudgeState): NudgeState => state.unclicked === 0 ? state : { ...state, unclicked: 0 };

/** The offer was dismissed or the assistant was opened. */
export const nudgeFinished = (state: NudgeState): NudgeState => state.done ? state : { ...state, done: true };

const key = "gb-assistant-nudge";

function defaultStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

function parseNudgeState(raw: string | null | undefined): NudgeState {
  if (!raw) return initialNudgeState;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return initialNudgeState;
    const { searches, unclicked, shown, done, lastId } = data as Record<string, unknown>;
    const count = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1000 ? value : 0;
    return { searches: count(searches), unclicked: count(unclicked), shown: shown === true, done: done === true, lastId: typeof lastId === "string" ? lastId.slice(0, 64) : "" };
  } catch {
    return initialNudgeState;
  }
}

export function readNudgeState(storage: Storage | undefined = defaultStorage()): NudgeState {
  try {
    return parseNudgeState(storage?.getItem(key));
  } catch {
    return initialNudgeState;
  }
}

/** Applies `change` to the stored state and saves it; returns the new state. */
export function updateNudgeState<T extends { state: NudgeState }>(change: (state: NudgeState) => T, storage: Storage | undefined = defaultStorage()): T {
  const result = change(readNudgeState(storage));
  try {
    storage?.setItem(key, JSON.stringify(result.state));
  } catch {
    // Private mode or a full quota: the offer is a convenience.
  }
  return result;
}
