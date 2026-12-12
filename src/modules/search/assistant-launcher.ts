// The floating part assistant launcher (#1931): where it hides, how a guest returns with the assistant open, and the
// guest's draft question, which lives only in this tab's sessionStorage (never in a URL, request or log).

const hiddenExact = ["/sepet", "/siparis-olustur", "/asistan", "/giris", "/sifre-yenile", "/e-posta-dogrula"];

/** Routes without the launcher: cart and checkout (nothing may compete with the purchase), the assistant's own page and the auth pages. */
export function launcherHidden(pathname: string): boolean {
  return hiddenExact.includes(pathname) || pathname === "/siparis" || pathname.startsWith("/siparis/");
}

/** The query parameter that reopens the assistant after a sign-in; a constant, never the question. */
export const assistantMarker = "asistan";

/** The page the visitor comes back to after signing in, with the marker added. */
export function assistantReturnPath(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.set(assistantMarker, "1");
  return `${pathname}?${params}`;
}

/** The query string without the marker ("" or starting with "?"), and whether it was there. */
export function stripAssistantMarker(search: string): { search: string; marked: boolean } {
  const params = new URLSearchParams(search);
  const marked = params.get(assistantMarker) === "1";
  params.delete(assistantMarker);
  const rest = params.toString();
  return { search: rest ? `?${rest}` : "", marked };
}

const draftKey = "gb-assistant-draft";
const draftLimit = 300;

function defaultStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Keeps the guest's question for the sign-in round trip; an empty text clears it. */
export function saveAssistantDraft(question: string, storage: Storage | undefined = defaultStorage()): void {
  try {
    const text = question.slice(0, draftLimit);
    if (text.trim()) storage?.setItem(draftKey, text);
    else storage?.removeItem(draftKey);
  } catch {
    // Private mode or a full quota: the draft is a convenience.
  }
}

/** The saved question, once: reading removes it. */
export function takeAssistantDraft(storage: Storage | undefined = defaultStorage()): string {
  try {
    const text = storage?.getItem(draftKey) ?? "";
    if (text) storage?.removeItem(draftKey);
    return text.slice(0, draftLimit);
  } catch {
    return "";
  }
}
