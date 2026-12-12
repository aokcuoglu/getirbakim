"use client";
import { useEffect } from "react";
import { searchClickKey, searchClickTracker } from "@/modules/search/click-beacon";

/** A product link in the results of a search page. */
export const productLink = "[data-catalog-page] a[href^='/urun/']";

/**
 * Reports the first product opened from a counted search's results (#1866). Not consent-gated: the server keeps only a
 * per-query aggregate count, with no identifier and nothing stored on the device.
 */
export function SearchClickBeacon({ query, mode, searchId }: { query: string; mode: "all" | "code"; searchId?: string }) {
  useEffect(() => {
    const key = searchClickKey(query, mode);
    if (searchId) searchClickTracker.opened(searchId, key);
    const onClick = (event: MouseEvent) => {
      if (event.type === "auxclick" && event.button !== 1) return;
      if (!(event.target instanceof Element) || !event.target.closest(productLink) || !searchClickTracker.clicked(key)) return;
      const body = JSON.stringify({ q: query.slice(0, 120), mode });
      if (!navigator.sendBeacon?.("/api/search/click", body)) {
        fetch("/api/search/click", { method: "POST", body, keepalive: true }).catch(() => undefined);
      }
    };
    document.addEventListener("click", onClick);
    document.addEventListener("auxclick", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("auxclick", onClick);
    };
  }, [query, mode, searchId]);
  return null;
}
