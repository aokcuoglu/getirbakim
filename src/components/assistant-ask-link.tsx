import Link from "next/link";
import { currentAccount } from "@/modules/auth/session";
import { assistantEnabled } from "@/modules/search/assistant";

/** The empty search result's way to the part assistant (#1868); nothing while the assistant is off. */
export async function AssistantAskLink() {
  if (!assistantEnabled()) return null;
  const signedIn = Boolean((await currentAccount())?.approved);
  return <p className="mt-5 text-sm leading-[22px] text-muted-foreground">Aradığını bulamadın mı? <Link href="/asistan" className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline">Asistana sor{signedIn ? "" : " (giriş gerekir)"}</Link></p>;
}
