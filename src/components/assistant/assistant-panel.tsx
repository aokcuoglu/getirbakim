"use client";

import { useRef, useState, type RefObject } from "react";
import { X } from "lucide-react";
import { AssistantForm, AssistantVehicleHint } from "@/components/assistant-form";
import { AuthModal, type AuthMode } from "@/components/auth/auth-modal";
import { storeDialogOverlay } from "@/components/store-dialog-classes";
import { storeButton } from "@/components/store-button";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { checkoutTextarea } from "@/components/checkout-field-classes";
import { cn } from "@/lib/utils";
import { assistantReturnPath, saveAssistantDraft, takeAssistantDraft } from "@/modules/search/assistant-launcher";
import { closeAssistant, openAssistant } from "./launcher-store";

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

/** The launcher's side panel (#1931): the question form for a signed-in shopper, the sign-in step for a guest. */
export function AssistantPanel({ open, prefill, signedIn, accountEmail, vehicleLabel, returnFocus }: {
  open: boolean; prefill: string | undefined; signedIn: boolean; accountEmail: boolean; vehicleLabel: string | null; returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const modal = useRef<{ open: (mode: AuthMode) => void }>(null);
  const draft = useRef("");
  const startPath = useRef("");
  const body = useRef<HTMLDivElement>(null);
  // While the sign-in dialog is up it owns focus: the sheet must not pull it back to the launcher.
  const [authFlow, setAuthFlow] = useState(false);

  function startAuth(mode: AuthMode, question: string) {
    draft.current = question;
    startPath.current = window.location.pathname;
    saveAssistantDraft(question);
    setAuthFlow(true);
    closeAssistant();
    modal.current?.open(mode);
  }

  return <>
    <Sheet open={open} onOpenChange={next => { if (!next) closeAssistant(); }}>
      <SheetContent side="right" showCloseButton={false} finalFocus={authFlow ? false : returnFocus} initialFocus={() => body.current?.querySelector("textarea") ?? true} overlayClassName={storeDialogOverlay}
        className="gap-0 overflow-y-auto overscroll-contain border-0 bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-foreground data-[side=right]:w-full data-[side=right]:sm:max-w-[440px]">
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <SheetTitle className="text-xl leading-7 font-semibold">Parça Asistanı</SheetTitle>
          <SheetClose render={<Button type="button" variant="ghost" className={storeButton({ intent: "ghost", size: "icon" })} aria-label="Parça Asistanı'nı kapat" />}><X className="size-5"/></SheetClose>
        </div>
        <div ref={body} className="grid gap-4 px-5 pb-6" onClick={event => {
          // A plain click on a link in the panel ends it; a new-tab click (modifier key, middle button) leaves it open.
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          if (event.target instanceof Element && event.target.closest("a[href]:not([target])")) closeAssistant();
        }}>
          <AssistantVehicleHint vehicleLabel={vehicleLabel}/>
          {signedIn ? <AssistantForm compact initialQuestion={prefill}/> : <AssistantGuestStep initialQuestion={prefill ?? ""} accountEmail={accountEmail} onAuth={startAuth}/>}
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
