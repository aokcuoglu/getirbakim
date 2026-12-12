"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { askAssistant } from "@/app/(store)/asistan/actions";
import { HomeProductCardView } from "@/components/home-product-card-view";
import { checkoutCheckbox, checkoutTextarea } from "@/components/checkout-field-classes";
import { storeErrorBox } from "@/components/store-alert-classes";
import { storeButton } from "@/components/store-button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { type AssistantState, assistantMessages, consentRefusal, initialAssistantState } from "@/modules/search/assistant-state";

/** The garage line over the assistant: the saved vehicle, or the way to pick one. */
export function AssistantVehicleHint({ vehicleLabel, className }: { vehicleLabel: string | null; className?: string }) {
  return <p className={cn("text-sm leading-[22px] text-muted-foreground", className)}>
    {vehicleLabel ? <>Garajındaki araç: <strong className="text-foreground">{vehicleLabel}</strong>. “Aracım için…” diye sorabilirsin.</>
      : <>Aracına uyan ürünleri görmek için <Link href="/garaj" className="font-semibold text-primary hover:underline">araç seç</Link>.</>}
  </p>;
}

/**
 * The question box and the answer of the part assistant (#1868); every answer text is finished on the server.
 * `compact` (the launcher's panel) lays the result cards two across.
 */
export function AssistantForm({ compact, initialQuestion = "" }: { compact?: boolean; initialQuestion?: string }) {
  const [state, action, pending] = useActionState(askAssistant, initialAssistantState);
  const [question, setQuestion] = useState(initialQuestion);
  // Consent is per question: it is tied to the state it was ticked under, so every new result unticks the box (the question text stays).
  const [consentState, setConsentState] = useState<AssistantState | null>(null);
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const answer = state.status === "answer" ? state.answer : null;
  const error = state.status === "error" ? state.message : "";
  const consentError = error === consentRefusal;
  const status = error || (answer?.kind === "message" ? assistantMessages[answer.key]
    : answer ? `${answer.sections.reduce((sum, section) => sum + section.cards.length, 0)} ürün bulundu.` : "");
  // A new answer's heading takes focus, so a keyboard or screen-reader user lands on the results.
  useEffect(() => { if (answer) heading.current?.focus(); }, [answer]);
  return <div className="grid gap-6">
    <form action={action} aria-busy={pending} noValidate className="grid gap-3">
      <label htmlFor={`${id}-question`} className="text-sm leading-5 font-semibold">Ne arıyorsun?</label>
      <Textarea id={`${id}-question`} name="question" rows={3} maxLength={300} value={question} onChange={event => setQuestion(event.target.value)}
        aria-invalid={error && !consentError ? true : undefined} aria-describedby={`${id}-notice`} className={cn(checkoutTextarea, "min-h-24")}
        placeholder="Örnek: 2015 Passat 1.6 TDI için ön fren balatası"/>
      <p id={`${id}-notice`} className="text-[13px] leading-5 text-muted-foreground">Kişisel bilgi yazma.</p>
      <Field orientation="horizontal" className="items-start gap-2.5">
        <Checkbox id={`${id}-consent`} name="consent" checked={consentState === state} onCheckedChange={value => setConsentState(value === true ? state : null)} className={checkoutCheckbox}
          aria-invalid={consentError ? true : undefined} aria-describedby={`${id}-risk`}/>
        <FieldLabel htmlFor={`${id}-consent`} className="block text-sm leading-[22px] font-normal">Sorumun aramaya çevrilmesi için yurt dışındaki yapay zekâ hizmetine (Anthropic, ABD) aktarılmasına <Link href="/gizlilik-politikasi" target="_blank" rel="noopener" className="text-primary underline-offset-4 hover:underline">gizlilik politikasında</Link> açıklandığı üzere açık rıza veriyorum.
          <span id={`${id}-risk`} className="block text-[13px] leading-5 text-muted-foreground">ABD’de Türkiye’deki koruma düzeyine eşdeğer güvence bulunmayabilir.</span></FieldLabel>
      </Field>
      <Button type="submit" disabled={pending} className={cn(storeButton({ intent: "primary", size: "lg" }), compact ? "w-full disabled:cursor-wait" : "w-full disabled:cursor-wait sm:w-fit")}>{pending ? "Aranıyor…" : "Asistana sor"}</Button>
    </form>
    <p aria-live="polite" role="status" className={error ? cn(storeErrorBox, "mb-0") : answer?.kind === "message" ? "rounded-xl bg-tint p-4 text-sm leading-6" : "sr-only"}>{status}</p>
    {answer?.kind === "results" && <div className="grid gap-6">
      <h2 ref={heading} tabIndex={-1} className="text-xl leading-7 font-semibold outline-none">Sonuçlar</h2>
      {answer.sections.map((section, index) => <section key={index} aria-labelledby={`${id}-s${index}`} className="grid gap-3">
        <h3 id={`${id}-s${index}`} className="text-lg leading-7 font-semibold wrap-anywhere">{section.title}</h3>
        {!section.fitted && <p className="text-sm leading-5 text-muted-foreground">Aracına uygunluğu ürün sayfasından kontrol et.</p>}
        <div className={cn("grid grid-cols-2 gap-3", !compact && "md:grid-cols-3 lg:grid-cols-4")}>{section.cards.map(card => <HomeProductCardView key={card.href} model={card}/>)}</div>
        <Link href={section.allHref} aria-label={`${section.title} için tüm sonuçları gör`} className="inline-flex min-h-11 w-fit items-center font-semibold text-primary hover:underline">Tüm sonuçları gör</Link>
      </section>)}
    </div>}
  </div>;
}
