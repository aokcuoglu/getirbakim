"use client";

import { useEffect } from "react";
import { productLink } from "@/components/search-click-beacon";
import { createQueryGate, nudgeAfterSearch, nudgeClicked, updateNudgeState } from "@/modules/search/assistant-nudge";
import { offerNudge } from "./launcher-store";

const countsOnce = createQueryGate();

/**
 * Tells the launcher about a search page (#1931): it counts the search and the product clicks in sessionStorage (counters
 * only) and, when the rules say so, offers the assistant. The query text is passed to the in-memory offer, never stored or sent.
 */
export function AssistantSearchSignal({ query, mode, corrected, empty, searchId }: { query: string; mode: "all" | "code"; corrected: boolean; empty: boolean; searchId?: string }) {
  useEffect(() => {
    if (!countsOnce(`${mode}|${query.trim().toLocaleLowerCase("tr")}`)) return;
    const { show } = updateNudgeState(state => nudgeAfterSearch(state, { id: searchId, corrected, empty }));
    if (show) offerNudge({ query, path: window.location.pathname });
  }, [query, mode, corrected, empty, searchId]);
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.type === "auxclick" && event.button !== 1) return;
      if (event.target instanceof Element && event.target.closest(productLink)) updateNudgeState(state => ({ state: nudgeClicked(state) }));
    };
    document.addEventListener("click", onClick);
    document.addEventListener("auxclick", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("auxclick", onClick);
    };
  }, []);
  return null;
}
