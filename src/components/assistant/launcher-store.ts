// The launcher's open state outside React (#1931): the zero-result button, the search callout and the sign-in return
// open the assistant without owning its code. The prefill (a question seeded from a search) is held here, in memory only.

type Request = { prefill?: string };

let requested = false;
let prefill: string | undefined;
let version = 0;
const listeners = new Set<() => void>();

const emit = () => { for (const listener of listeners) listener(); };

export function openAssistant(request: Request = {}) {
  requested = true;
  prefill = request.prefill?.trim() || undefined;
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

export const subscribeAssistant = (callback: () => void) => { listeners.add(callback); return () => { listeners.delete(callback); }; };
export const assistantRequested = () => requested;
/** Changes on every open (not on close), so the panel can start afresh for each request while it animates out. */
export const assistantVersion = () => version;
