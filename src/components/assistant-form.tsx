"use client";

import Link from "next/link";
import { useActionState, useId } from "react";
import { askAssistant } from "@/app/(store)/asistan/actions";
import { Button } from "@/components/ui/button";
import { HomeProductCardView } from "@/components/home-product-card-view";
import { storeButton } from "@/components/store-button";
import { storeErrorBox } from "@/components/store-alert-classes";
import { cn } from "@/lib/utils";
import { assistantMessages, initialAssistantState } from "@/modules/search/assistant-state";

/** The question box and the answer of the part assistant (#1868); all answer texts come from the server. */
export function AssistantForm() {
  const [state, action, pending] = useActionState(askAssistant, initialAssistantState);
  const id = useId();
  const answer = state.status === "answer" ? state.answer : null;
  return <div className="grid gap-6">
    <form action={action} aria-busy={pending} className="grid gap-3">
      <label htmlFor={`${id}-question`} className="text-sm leading-5 font-semibold">Ne arıyorsun?</label>
      <textarea id={`${id}-question`} name="question" rows={3} maxLength={300} required minLength={5}
        className="w-full rounded-lg border border-control-border bg-white px-3.5 py-3 text-base leading-6 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        placeholder="Örnek: 2015 Passat 1.6 TDI için ön fren balatası"/>
      <Button type="submit" disabled={pending} className={cn(storeButton({ intent: "primary", size: "lg" }), "w-full disabled:cursor-wait sm:w-fit")}>{pending ? "Aranıyor…" : "Asistana sor"}</Button>
    </form>
    <div aria-live="polite" className="grid gap-6">
      {state.status === "error" && <p className={storeErrorBox} role="alert">{state.message}</p>}
      {answer?.kind === "message" && <p className="rounded-xl bg-tint p-4 text-sm leading-6">{assistantMessages[answer.key]}</p>}
      {answer?.kind === "results" && answer.sections.map(section => <section key={section.title} className="grid gap-3">
        <h2 className="text-lg leading-7 font-semibold wrap-anywhere">{section.fitted ? "Aracına uyan ürünler" : section.title}</h2>
        {!section.fitted && <p className="text-sm leading-5 text-muted-foreground">Aracına uygunluğu ürün sayfasından kontrol et.</p>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">{section.cards.map(card => <HomeProductCardView key={card.href} model={card}/>)}</div>
        <Link href={section.allHref} className="inline-flex min-h-11 w-fit items-center font-semibold text-primary hover:underline">Tüm sonuçları gör</Link>
      </section>)}
    </div>
  </div>;
}
