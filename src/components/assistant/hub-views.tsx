"use client";

import Link from "next/link";
import { ChevronRight, CircleHelp, Droplet, LifeBuoy, Mail, Package, Phone, Sparkles, Wrench, type LucideIcon } from "lucide-react";
import { storeButton } from "@/components/store-button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { faqGroups } from "@/content/faq";
import { hubContacts, hubHours, hubMenu, type HubIcon, type HubView } from "@/modules/search/assistant-hub";

const icons: Record<HubIcon, LucideIcon> = { ai: Sparkles, orders: Package, oil: Droplet, kit: Wrench, support: LifeBuoy, faq: CircleHelp };

const rowButton = cn(storeButton({ intent: "outline", size: "lg" }), "w-full justify-start gap-3 whitespace-normal text-left");
const textLink = cn(storeButton({ intent: "link", size: "md" }), "justify-start px-0");

/** The menu (#1934): a greeting and one full-width row per way to get help; rows open a view inside the card or a page. */
export function HubMenu({ ai, onView }: { ai: boolean; onView: (view: Exclude<HubView, "menu">) => void }) {
  return <div className="grid gap-3">
    <p className="m-0 w-fit max-w-full rounded-xl bg-tint px-4 py-3 text-sm leading-5 text-foreground">Merhaba! Sana nasıl yardımcı olabiliriz?</p>
    {hubMenu({ ai }).map(row => {
      const Icon = icons[row.id];
      const content = <>
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-primary"><Icon aria-hidden="true" className="size-5"/></span>
        <span className="min-w-0 flex-1"><strong className="block text-sm leading-5 font-semibold">{row.title}</strong><small className="block text-sm leading-5 font-normal text-muted-foreground">{row.subtitle}</small></span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground"/>
      </>;
      return "href" in row
        ? <Button key={row.id} data-hub-row={row.id} nativeButton={false} variant="outline" className={rowButton} render={<Link href={row.href} prefetch={false}/>}>{content}</Button>
        : <Button key={row.id} data-hub-row={row.id} type="button" variant="outline" className={rowButton} onClick={() => onView(row.view)}>{content}</Button>;
    })}
  </div>;
}

/** Phone and e-mail from the shop's single contact source, the working hours and the full contact page. */
export function HubSupport() {
  const { phone, email } = hubContacts();
  const contact = cn(storeButton({ intent: "outline", size: "lg" }), "w-full justify-start");
  return <div className="grid gap-3">
    <Button nativeButton={false} variant="outline" className={contact} render={<a href={phone.href}/>}><Phone aria-hidden="true" className="size-5 text-primary"/>{phone.label}</Button>
    <Button nativeButton={false} variant="outline" className={contact} render={<a href={email.href}/>}><Mail aria-hidden="true" className="size-5 text-primary"/>{email.label}</Button>
    <p className="m-0 text-sm leading-5 text-muted-foreground">Çalışma saatleri: {hubHours}</p>
    <Button nativeButton={false} variant="link" className={textLink} render={<Link href="/iletisim" prefetch={false}/>}>Tüm iletişim bilgileri</Button>
  </div>;
}

/** The frequently asked questions as accordions (the same content as the help page) with a link to it. */
export function HubFaq() {
  return <div className="grid gap-4">
    {faqGroups.map(group => <section key={group.id} className="grid gap-1">
      <h3 className="m-0 text-sm leading-5 font-semibold">{group.title}</h3>
      <Accordion className="border-t border-border">
        {group.items.map(item => <AccordionItem key={item.question} value={item.question}>
          <AccordionTrigger className="items-center gap-3 rounded-none py-3 hover:no-underline">{item.question}</AccordionTrigger>
          <AccordionContent className="pb-3">
            <p className="m-0 text-sm leading-[22px] text-muted-foreground">{item.answer}</p>
            {item.links?.map(link => <Link key={link.href} href={link.href} prefetch={false} className="mt-2 block text-sm font-semibold text-primary hover:underline">{link.title}</Link>)}
          </AccordionContent>
        </AccordionItem>)}
      </Accordion>
    </section>)}
    <Button nativeButton={false} variant="link" className={textLink} render={<Link href="/bilgi/yardim" prefetch={false}/>}>Tüm yardım sayfası</Button>
  </div>;
}
