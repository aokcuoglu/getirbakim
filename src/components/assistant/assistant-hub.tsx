"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from "react";
import { ArrowLeft, Sparkles, X } from "lucide-react";
import { AssistantForm, AssistantVehicleHint } from "@/components/assistant-form";
import { AuthModal, type AuthMode } from "@/components/auth/auth-modal";
import { storeDialogOverlay } from "@/components/store-dialog-classes";
import { storeButton } from "@/components/store-button";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { checkoutTextarea } from "@/components/checkout-field-classes";
import { cn } from "@/lib/utils";
import { assistantReturnPath, saveAssistantDraft, takeAssistantDraft } from "@/modules/search/assistant-launcher";
import { hubClosesOnLink, tabWrapTarget, type HubView } from "@/modules/search/assistant-hub";
import { closeAssistant, openAssistant } from "./launcher-store";
import { HubFaq, HubMenu, HubSupport } from "./hub-views";

/** What a guest sees: the question box (kept on this device only) and the way to sign in; nothing is sent anywhere. */
function AssistantGuestStep({ initialQuestion, accountEmail, onAuth }: { initialQuestion: string; accountEmail: boolean; onAuth: (mode: AuthMode, question: string) => void }) {
  const [question, setQuestion] = useState(initialQuestion);
  return <div className="grid gap-3">
    <label htmlFor="assistant-guest-question" className="text-sm leading-5 font-semibold">Ne arıyorsun?</label>
    <Textarea id="assistant-guest-question" rows={3} maxLength={300} value={question} onChange={event => setQuestion(event.target.value)}
      className={cn(checkoutTextarea, "min-h-24")} placeholder="Örnek: 2015 Passat 1.6 TDI için ön fren balatası"/>
    <p className="text-sm leading-[22px] text-muted-foreground">Asistanı kullanmak için giriş yap. Sorun bu sekmede saklanır, giriş yapınca seni bekliyor olur.</p>
    <Button type="button" className={cn(storeButton({ intent: "primary", size: "lg" }), "w-full")} onClick={() => onAuth("login", question)}>Giriş yap</Button>
    {accountEmail && <Button type="button" variant="outline" className={cn(storeButton({ intent: "outline", size: "lg" }), "w-full")} onClick={() => onAuth("register", question)}>Üye ol</Button>}
  </div>;
}

const tabbable = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"]):not([data-type])';
const phoneQuery = "(max-width: 600px), (max-height: 559px)";
const subscribePhone = (callback: () => void) => {
  const list = window.matchMedia(phoneQuery);
  list.addEventListener("change", callback);
  return () => list.removeEventListener("change", callback);
};
const phoneNow = () => window.matchMedia(phoneQuery).matches;

const viewTitles: Record<Exclude<HubView, "menu">, string> = { ai: "Parça sor", support: "Destek / İletişim", faq: "Sık Sorulanlar" };

/**
 * The launcher's help card (#1931, #1934): a menu of ways to get help, and inside it the question form for a signed-in
 * shopper or the sign-in step for a guest, the contact rows and the frequently asked questions. A floating card from 601px
 * (the page stays usable, focus is kept in the card), a full-screen sheet on phones.
 */
export function AssistantHub({ open, view: startView, prefill, ai, signedIn, accountEmail, vehicleLabel, returnFocus }: {
  open: boolean; view: HubView; prefill: string | undefined; ai: boolean; signedIn: boolean; accountEmail: boolean; vehicleLabel: string | null; returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const modal = useRef<{ open: (mode: AuthMode) => void }>(null);
  const draft = useRef("");
  const startPath = useRef("");
  const body = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState(startView);
  const lastView = useRef<HubView>("menu");
  // While the sign-in dialog is up it owns focus: the sheet must not pull it back to the launcher.
  const [authFlow, setAuthFlow] = useState(false);
  // Phones (and a landscape phone, too short for the card) get a full-screen modal sheet, wider screens a card that leaves the page usable; follows a resize or rotation.
  const phone = useSyncExternalStore(subscribePhone, phoneNow, () => false);
  const first = useRef(true);

  // The question box comes first (the vehicle hint's link must not take focus), then the first control.
  const firstControl = () => body.current?.querySelector<HTMLElement>("textarea") ?? body.current?.querySelector<HTMLElement>("a[href], button");

  useEffect(() => {
    // Moving to another view: into a sub-view the back button takes focus (so the view name is read), back in the menu the row that opened it.
    // The opening focus is the sheet's initialFocus.
    if (first.current) { first.current = false; return; }
    if (view === "menu") body.current?.querySelector<HTMLElement>(`[data-hub-row="${lastView.current}"]`)?.focus();
    else if (view === "ai") firstControl()?.focus();
    else back.current?.focus();
  }, [view]);

  // Base UI's own trap lets Tab through to the page on the floating card, so the loop is kept here: Tab on the last control goes to the first, Shift+Tab on the first to the last.
  function keepFocus(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Tab") return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(tabbable)).filter(element => element.getClientRects().length > 0);
    const target = tabWrapTarget(controls.length, controls.indexOf(document.activeElement as HTMLElement), event.shiftKey);
    if (target === null) return;
    event.preventDefault();
    controls[target].focus();
  }

  function show(next: HubView) {
    if (view !== "menu") lastView.current = view;
    setView(next);
  }

  function startAuth(mode: AuthMode, question: string) {
    draft.current = question;
    startPath.current = window.location.pathname;
    saveAssistantDraft(question);
    setAuthFlow(true);
    closeAssistant();
    modal.current?.open(mode);
  }

  const sub = view === "menu" ? null : view;
  return <>
    <Sheet open={open} modal={phone ? true : "trap-focus"} disablePointerDismissal={!phone} onOpenChange={next => { if (!next) closeAssistant(); }}>
      <SheetContent side="bottom" onKeyDown={keepFocus} showCloseButton={false} finalFocus={authFlow ? false : returnFocus} initialFocus={() => firstControl() ?? true}
        overlayClassName={cn(storeDialogOverlay, !phone && "hidden")}
        className={cn("assistant-hub gap-0 overflow-hidden border-0 bg-white text-foreground motion-reduce:transition-none",
          phone ? "pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] data-[side=bottom]:inset-0 data-[side=bottom]:h-dvh"
            : "rounded-2xl border border-border shadow-popover data-[side=bottom]:inset-auto data-[side=bottom]:right-[max(16px,env(safe-area-inset-right))] data-[side=bottom]:bottom-[76px] data-[side=bottom]:h-auto data-[side=bottom]:max-h-[min(640px,calc(100dvh-108px))] data-[side=bottom]:w-[400px]")}>
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          {sub
            ? <Button ref={back} type="button" variant="ghost" className={storeButton({ intent: "ghost", size: "icon" })} aria-label="Menüye dön" onClick={() => show("menu")}><ArrowLeft aria-hidden="true" className="size-5"/></Button>
            : <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-primary"><Sparkles aria-hidden="true" className="size-5"/></span>}
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-base leading-6 font-semibold">{sub ? viewTitles[sub] : "getirbakim Asistanı"}</SheetTitle>
            {!sub && <SheetDescription className="text-sm leading-5 text-muted-foreground">Soruların için buradayız</SheetDescription>}
          </div>
          <span role="status" aria-live="polite" className="sr-only">{sub ? viewTitles[sub] : "Menü"}</span>
          <SheetClose render={<Button type="button" variant="ghost" className={storeButton({ intent: "ghost", size: "icon" })} aria-label="Asistanı kapat" />}><X aria-hidden="true" className="size-5"/></SheetClose>
        </div>
        <div ref={body} className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain p-4" onClick={event => {
          // A plain click on a same-site link ends the card; a new-tab click (modifier key, middle button), tel:, mailto: and other sites leave it open.
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          const link = event.target instanceof Element ? event.target.closest("a[href]:not([target])") : null;
          if (link && hubClosesOnLink(link.getAttribute("href") ?? "")) closeAssistant();
        }}>
          {view === "menu" && <HubMenu ai={ai} onView={next => { lastView.current = next; show(next); }}/>}
          {view === "ai" && <>
            <AssistantVehicleHint vehicleLabel={vehicleLabel}/>
            {signedIn ? <AssistantForm compact initialQuestion={prefill}/> : <AssistantGuestStep initialQuestion={prefill ?? ""} accountEmail={accountEmail} onAuth={startAuth}/>}
          </>}
          {view === "support" && <HubSupport/>}
          {view === "faq" && <HubFaq/>}
        </div>
      </SheetContent>
    </Sheet>
    {!signedIn && <AuthModal ref={modal} accountEmail={accountEmail} next={assistantReturnPath(window.location.pathname, window.location.search)}
      onClosed={() => {
        // Dismissed without signing in: the question comes back in the panel, unless a link in the dialog moved the visitor on.
        setAuthFlow(false);
        takeAssistantDraft();
        if (window.location.pathname === startPath.current) openAssistant({ prefill: draft.current });
      }}/>}
  </>;
}
