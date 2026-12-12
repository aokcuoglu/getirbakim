// The launcher's open state outside React (#1931): the zero-result button, the search callout and the sign-in return
// open the assistant without owning its code. The prefill (a question seeded from a search) is held here, in memory only.

import { nudgeFinished, updateNudgeState } from "@/modules/search/assistant-nudge";

type Request = { prefill?: string; view?: "menu" | "ai" };
export type Nudge = { query: string; path: string };

let requested = false;
let prefill: string | undefined;
let view: "menu" | "ai" = "ai";
let version = 0;
let nudge: Nudge | null = null;
const listeners = new Set<() => void>();

const emit = () => { for (const listener of listeners) listener(); };

const finishNudge = () => updateNudgeState(state => ({ state: nudgeFinished(state) }));

export function openAssistant(request: Request = {}) {
  nudge = null;
  finishNudge();
  requested = true;
  prefill = request.prefill?.trim() || undefined;
  view = request.view ?? "ai";
  version += 1;
  emit();
}

export function closeAssistant() {
  if (!requested) return;
  requested = false;
  emit();
}

/** The question the last open request seeded; every open request sets it afresh. */
export const assistantPrefill = () => prefill;

/** The view the last open request asked for: "ai" from the search callout, the empty-search button and a sign-in return, "menu" from the launcher. */
export const assistantView = () => view;

export const subscribeAssistant = (callback: () => void) => { listeners.add(callback); return () => { listeners.delete(callback); }; };
export const assistantRequested = () => requested;
/** Changes on every open (not on close), so the panel can start afresh for each request while it animates out. */
export const assistantVersion = () => version;

/** The search callout (#1931): the offer for this search text on this page, held in memory only. */
export const assistantNudge = () => nudge;
export function offerNudge(offer: Nudge) { nudge = offer; emit(); }
/** The visitor left the page the offer was made on: it goes away without ending the session's one offer. */
export function withdrawNudge() { if (nudge) { nudge = null; emit(); } }
/** "Kapat": no more offers this session. */
export function dismissNudge() { if (nudge) { nudge = null; finishNudge(); emit(); } }
