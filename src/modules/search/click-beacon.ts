// Which search result clicks the browser reports (#1866): at most one per counted search. A search is armed once by
// the id its server render created; showing the same render again (back navigation) does not arm it again.
const seenLimit = 200;

/** The key of a query in the tracker: mode plus the query as typed, case-folded the Turkish way. */
export const searchClickKey = (query: string, mode: "all" | "code") => `${mode}|${query.trim().toLocaleLowerCase("tr")}`;

export function createSearchClickTracker() {
  const seen = new Set<string>();
  const pending = new Set<string>();
  return {
    /** A counted search's results were shown; ignored when this search id was shown before. */
    opened(searchId: string, key: string) {
      if (seen.has(searchId)) return;
      seen.add(searchId);
      if (seen.size > seenLimit) seen.delete(seen.values().next().value as string);
      pending.add(key);
    },
    /** A product was opened from the results of `key`: true the first time after the search was shown. */
    clicked(key: string) {
      return pending.delete(key);
    },
  };
}

export const searchClickTracker = createSearchClickTracker();
