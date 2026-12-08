"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, RotateCcw, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { storeButton } from "@/components/store-button";
import { cn } from "@/lib/utils";

const icons = { truck: Truck, "rotate-ccw": RotateCcw } as const;

/**
 * A quick link of the product page's purchase card (#1757) that opens its text in a dialog on the page instead of
 * leaving it: the delivery and return sections of the reviewed "Teslimat ve İade Koşulları" text, rendered by the server
 * and passed in as `children`. The footer links the whole document.
 */
export function ProductInfoDialog({ label, icon, title, description, href, linkLabel, children }: {
  label: string; icon: keyof typeof icons; title: string; description: string; href: string; linkLabel: string; children: ReactNode;
}) {
  const Icon = icons[icon];
  return <Dialog>
    <DialogTrigger render={<Button variant="ghost" className={cn(storeButton({ intent: "ghost", size: "md" }), "-mx-2 w-[calc(100%+16px)] justify-start gap-3 px-2 text-left whitespace-normal")}/>}>
      <Icon className="size-[18px] shrink-0 text-muted-foreground" aria-hidden="true"/>
      <span className="flex-1">{label}</span>
      <ChevronRight className="size-[15px] shrink-0 text-muted-foreground" aria-hidden="true"/>
    </DialogTrigger>
    <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-48px)] w-[calc(100%-32px)] max-w-[760px] flex-col gap-0 overflow-hidden rounded-xl bg-white p-0 text-foreground ring-0 sm:max-w-[760px] max-[600px]:max-h-[calc(100dvh-24px)]">
      <div className="flex items-start gap-3 border-b border-border bg-primary px-6 py-4 text-primary-foreground max-[600px]:px-4">
        <div className="min-w-0 flex-1">
          <DialogTitle className="text-lg leading-6 font-semibold text-primary-foreground">{title}</DialogTitle>
          <DialogDescription className="mt-1 text-[13px] leading-5 text-primary-foreground/85">{description}</DialogDescription>
        </div>
        <DialogClose render={<Button variant="ghost" size="icon" className={cn(storeButton({ intent: "ghost", size: "icon" }), "-mt-1 -mr-2 shrink-0 text-primary-foreground hover:text-foreground")}/>} aria-label="Kapat"><X className="size-5"/></DialogClose>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5 max-[600px]:px-4" tabIndex={0} role="region" aria-label={title}>{children}</div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-3 max-[600px]:px-4">
        <Link prefetch={false} href={href} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4">{linkLabel}</Link>
        <DialogClose render={<Button className={storeButton({ intent: "primary", size: "md" })}/>}>Anladım</DialogClose>
      </div>
    </DialogContent>
  </Dialog>;
}
