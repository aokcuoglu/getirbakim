"use client";

import Link from "next/link";
import footerBg from "../../public/media/site/images/home-footer-bg.webp";
import footerBgMobile from "../../public/media/site/images/home-footer-bg-mobile.webp";
import {useActionState} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {StoreCheckbox} from "@/components/site/store-checkbox";
import {storeButton} from "@/components/store-button";
import {cn} from "@/lib/utils";
import {subscribeNewsletter} from "@/modules/store/newsletter";
import {newsletterConsentText,type NewsletterState} from "@/modules/store/newsletter-consent";

const initialState:NewsletterState={status:"idle",message:""};

export function NewsletterSignup() {
  const [state,action,pending]=useActionState(subscribeNewsletter,initialState);
  return <section className="relative min-h-[346px] overflow-hidden bg-foreground pt-[65px] pb-20 text-white max-md:min-h-0 max-md:pt-12 max-md:pb-14" aria-labelledby="home-newsletter-title">
    {/* A real lazy <img> instead of a CSS background (#1226): the browser skips it until the footer nears the viewport. */}
    {/* Phones get a centred 640 px crop (#1612): object-cover only ever shows that slice of the 1366 px source there. */}
    <picture className="absolute inset-0">
      <source media="(max-width: 767.98px)" srcSet={footerBgMobile.src} width={footerBgMobile.width} height={footerBgMobile.height}/>
      <img src={footerBg.src} width={footerBg.width} height={footerBg.height} alt="" aria-hidden="true" loading="lazy" decoding="async" className="size-full object-cover object-center"/>
    </picture>
    <div aria-hidden="true" className="absolute inset-0 bg-foreground/70"/>
    <div className="relative mx-auto w-full max-w-[1350px] px-[15px]">
    <h2 id="home-newsletter-title" className="mb-3.5 text-center font-display text-2xl leading-[30px] font-extrabold tracking-[-.02em] italic">Kampanyalardan haberdar ol</h2>
    <form action={action} aria-label="Bülten aboneliği" aria-busy={pending} className="relative mx-auto flex max-w-[400px] flex-col">
      <Input type="email" name="email" placeholder="E-posta" aria-label="Bülten için e-posta adresin" autoComplete="email" maxLength={254} required disabled={pending} className="h-11 min-h-0 rounded-lg border-control-border bg-white px-3 py-2.5 text-base leading-6 text-foreground md:text-base disabled:bg-white focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-white"/>
      <label className="mt-3.5 mb-3 flex min-h-11 items-start gap-2.5 text-left text-xs leading-[18px] text-white"><StoreCheckbox name="consent" value="on" required disabled={pending} className="my-0.5 border-white checked:border-primary checked:bg-primary focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-white"/><span>{newsletterConsentText}</span></label>
      <div className="absolute size-px overflow-hidden [clip-path:inset(50%)]" aria-hidden="true"><label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off"/></label></div>
      <Button type="submit" disabled={pending} className={cn(storeButton({intent:"primary",size:"md"}),"w-full focus-visible:outline-white disabled:cursor-wait")}>{pending?"Kaydediliyor…":"Abone ol"}</Button>
      <p className="mt-2 text-center text-xs leading-[18px] text-white">Verilerini nasıl işlediğimizi ve haklarını öğrenmek için <Link href="/gizlilik-politikasi" className="text-white underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-white">Gizlilik Politikası</Link>’nı incele.</p>
      {state.message&&<p className={cn("mt-3 rounded-[4px] bg-white/93 px-3 py-2.5 text-center text-[13px] leading-[18px]",state.status==="error"?"text-destructive-strong":"text-foreground")} role={state.status==="error"?"alert":"status"}>{state.message}</p>}
    </form>
  </div></section>;
}
