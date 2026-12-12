import { assistantEnabled } from "@/modules/search/assistant";
import { AssistantAskButton } from "./assistant/assistant-ask-button";

/** The empty search result's way to the part assistant (#1868, #1931); nothing while the assistant is off. */
export function AssistantAskLink({ query }: { query: string }) {
  if (!assistantEnabled()) return null;
  return <p className="mt-5 text-sm leading-[22px] text-muted-foreground">Aradığını bulamadın mı? <AssistantAskButton query={query}/></p>;
}
