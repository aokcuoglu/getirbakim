"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { storeButton } from "@/components/store-button";
import { lazyModule } from "@/lib/lazy-module";
import { cn } from "@/lib/utils";
import { hubStartView } from "@/modules/search/assistant-hub";
import { launcherHidden, stripAssistantMarker, takeAssistantDraft } from "@/modules/search/assistant-launcher";
import { assistantNudge, assistantPrefill, assistantRequested, assistantView, assistantVersion, closeAssistant, dismissNudge, openAssistant, subscribeAssistant, withdrawNudge } from "./launcher-store";

// The card (Base UI dialog, accordion, the form and the sign-in modal) comes on the first hover, focus or click (#1931, #1934);
// only this button is on every page.
const assistantHub = lazyModule(() => import("./assistant-hub"));

/**
 * The floating "Asistan" button on every storefront page except the purchase and auth routes; it opens the help hub card
 * (menu first, the part question inside when `ai` is on) and turns into a close button while the card is open. The card
 * also opens from elsewhere: the empty-search button and the search callout (launcher-store), or a sign-in return
 * carrying the `asistan=1` marker, which is removed from the address again.
 */
export function AssistantLauncher({ ai, signedIn, accountEmail, vehicleLabel }: { ai: boolean; signedIn: boolean; accountEmail: boolean; vehicleLabel: string | null }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const button = useRef<HTMLButtonElement>(null);
  const hub = assistantHub.useModule();
  const requested = useSyncExternalStore(subscribeAssistant, assistantRequested, () => false);
  const version = useSyncExternalStore(subscribeAssistant, assistantVersion, () => 0);
  const nudge = useSyncExternalStore(subscribeAssistant, assistantNudge, () => null);
  const hidden = launcherHidden(pathname);
  const search = searchParams.toString();

  useEffect(() => {
    if (!requested) return;
    // Opened from elsewhere (search button, sign-in return): fetch the card; a failed download closes the request, the next click retries.
    assistantHub.preload().catch(closeAssistant);
  }, [requested]);

  useEffect(() => {
    if (hidden) return;
    // The address is read here, not from the render's copy: a second run (strict mode) must see the marker already gone, or the draft is lost.
    const { search: rest, marked } = stripAssistantMarker(window.location.search);
    if (!marked) return;
    window.history.replaceState(null, "", `${pathname}${rest}${window.location.hash}`);
    // The question a guest wrote before signing in comes back once (sessionStorage, this tab only).
    openAssistant({ prefill: takeAssistantDraft() });
  }, [hidden, pathname, search]);

  // A new page ends an open card (a link in the sign-in dialog, a link in an answer): it never stays over the page it was not opened on.
  const openedOn = useRef(pathname);
  useEffect(() => {
    if (openedOn.current !== pathname) closeAssistant();
    openedOn.current = pathname;
  }, [pathname]);

  // The search callout belongs to the page it was offered on.
  useEffect(() => {
    if (nudge && nudge.path !== pathname) withdrawNudge();
  }, [nudge, pathname]);

  if (hidden) return null;

  return <>
    <div className="assistant-launcher">
      {/* A polite live region that is always there, so the offer is announced when it appears; focus is never moved. Escape dismisses it from inside. */}
      <div role="status" aria-live="polite" onKeyDown={event => { if (event.key === "Escape" && nudge) dismissNudge(); }}>
        {nudge && !requested && <div className="grid w-64 max-w-[calc(100vw-32px)] gap-3 rounded-xl border border-border bg-white p-4 text-sm leading-5 text-foreground shadow-popover">
          <p className="font-semibold">Aradığını bulamadın mı?</p>
          <Button type="button" className={cn(storeButton({ intent: "secondary", size: "md" }), "w-full")} onClick={() => openAssistant({ prefill: nudge.query })}>Parça Asistanı&apos;na sor</Button>
          <Button type="button" className={cn(storeButton({ intent: "ghost", size: "md" }), "w-full")} onClick={dismissNudge}>Kapat</Button>
        </div>}
      </div>
      <Button ref={button} type="button" aria-label={requested ? "Asistanı kapat" : "getirbakim Asistanı'nı aç"} aria-haspopup="dialog" aria-expanded={requested} aria-busy={requested && !hub ? true : undefined}
        className={cn(storeButton({ intent: "primary", size: "lg" }), "assistant-launcher-button rounded-full")}
        onPointerEnter={assistantHub.preload} onFocus={assistantHub.preload} onClick={() => requested ? closeAssistant() : openAssistant({ view: "menu" })}>
        {requested ? <X aria-hidden="true" className="size-5"/> : <MessageCircle aria-hidden="true" className="size-5"/>}
        <span className="max-[600px]:hidden">Asistan</span>
      </Button>
    </div>
    {hub && version > 0 && <hub.AssistantHub key={version} open={requested} view={hubStartView(assistantView(), ai)} prefill={assistantPrefill()} ai={ai} signedIn={signedIn} accountEmail={accountEmail} vehicleLabel={vehicleLabel} returnFocus={button}/>}
  </>;
}
