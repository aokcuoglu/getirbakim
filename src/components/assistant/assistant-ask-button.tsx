"use client";

import { Button } from "@/components/ui/button";
import { storeButton } from "@/components/store-button";
import { cn } from "@/lib/utils";
import { openAssistant } from "./launcher-store";

/** Opens the launcher's panel with the search text as the question's start; the text stays in the page, never in a request. */
export function AssistantAskButton({ query }: { query: string }) {
  return <Button type="button" variant="link" className={cn(storeButton({ intent: "link", size: "md" }), "px-0")} aria-haspopup="dialog" onClick={() => openAssistant({ prefill: query })}>Parça Asistanı&apos;na sor</Button>;
}
