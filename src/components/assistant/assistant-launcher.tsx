"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { storeButton } from "@/components/store-button";
import { lazyModule } from "@/lib/lazy-module";
import { cn } from "@/lib/utils";
import { launcherHidden, stripAssistantMarker, takeAssistantDraft } from "@/modules/search/assistant-launcher";
import { assistantPrefill, assistantRequested, assistantVersion, closeAssistant, openAssistant, subscribeAssistant } from "./launcher-store";

// The panel (Base UI dialog, checkbox, the form and the sign-in modal) comes on the first hover, focus or click (#1931);
// only this button is on every page.
const assistantPanel = lazyModule(() => import("./assistant-panel"));

/**
 * The floating "Parça Asistanı" button on every storefront page except the purchase and auth routes. It opens the panel
 * from anywhere: its own click, the empty-search button and the search callout (launcher-store), or a sign-in return
 * carrying the `asistan=1` marker, which is removed from the address again.
 */
export function AssistantLauncher({ signedIn, accountEmail, vehicleLabel }: { signedIn: boolean; accountEmail: boolean; vehicleLabel: string | null }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const button = useRef<HTMLButtonElement>(null);
  const panel = assistantPanel.useModule();
  const requested = useSyncExternalStore(subscribeAssistant, assistantRequested, () => false);
  const version = useSyncExternalStore(subscribeAssistant, assistantVersion, () => 0);
  const hidden = launcherHidden(pathname);
  const search = searchParams.toString();

  useEffect(() => {
    if (!requested) return;
    // Opened from elsewhere (search button, sign-in return): fetch the panel; a failed download closes the request, the next click retries.
    assistantPanel.preload().catch(closeAssistant);
  }, [requested]);

  useEffect(() => {
    if (hidden) return;
    const { search: rest, marked } = stripAssistantMarker(`?${search}`);
    if (!marked) return;
    window.history.replaceState(null, "", `${pathname}${rest}${window.location.hash}`);
    // The question a guest wrote before signing in comes back once (sessionStorage, this tab only).
    openAssistant({ prefill: takeAssistantDraft() });
  }, [hidden, pathname, search]);

  if (hidden) return null;

  return <>
    <Button ref={button} type="button" aria-label="Parça Asistanı'nı aç" aria-haspopup="dialog" aria-busy={requested && !panel ? true : undefined}
      className={cn(storeButton({ intent: "primary", size: "lg" }), "assistant-launcher rounded-full")}
      onPointerEnter={assistantPanel.preload} onFocus={assistantPanel.preload} onClick={() => openAssistant()}>
      <Wrench aria-hidden="true" className="size-5"/>
      <span className="max-[600px]:hidden">Parça Asistanı</span>
    </Button>
    {panel && version > 0 && <panel.AssistantPanel key={version} open={requested} prefill={assistantPrefill()} signedIn={signedIn} accountEmail={accountEmail} vehicleLabel={vehicleLabel} returnFocus={button}/>}
  </>;
}
