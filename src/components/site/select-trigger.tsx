import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { SiteIcon } from "./site-icon";

// Everything the storefront select shows before its Base UI popup is needed (#1604). This file must not import Base UI:
// lazy-select.tsx renders the placeholder from it while select.tsx (the popup code) is still a separate chunk.

export type SelectOption={value:string;label:string;shortLabel?:string;tinyLabel?:string;icon?:ReactNode};

/** Verbatim copy of the stock SelectTrigger class string in ui/select.tsx; scripts/test-store-client-imports.ts keeps them equal. */
export const selectTriggerBase = "flex w-fit items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground data-[size=default]:h-8 data-[size=sm]:h-7 data-[size=sm]:rounded-[min(var(--radius-md),10px)] *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

/** The storefront's trigger look, merged after `selectTriggerBase`. */
export const siteSelectTriggerClass = "group/select relative flex min-h-[52px] data-[size=default]:h-auto w-full min-w-[120px] max-w-full items-center justify-start gap-0 rounded-lg border border-input bg-white py-[13px] pr-9 pl-3.5 text-left text-sm leading-5 font-normal whitespace-nowrap text-foreground *:data-[slot=select-value]:block hover:border-control-border hover:bg-muted focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand max-[600px]:text-[13px] [&>svg:last-child]:hidden";

/** Verbatim copy of the stock SelectValue class string in ui/select.tsx; scripts/test-store-client-imports.ts keeps them equal. */
export const selectValueBase = "flex flex-1 text-left";

/** The storefront's additions to the stock SelectValue classes (`selectValueBase`). */
export const siteSelectValueClass = "block min-w-0 flex-1 truncate";

/** The selected option as the trigger shows it: full label, or short ones per breakpoint (`tabletShort` adds a tiny tier and the icon). */
export function SelectLabel({option,tabletShort}:{option:SelectOption;tabletShort:boolean}) {
 if(!option.shortLabel)return option.label;
 return tabletShort
  ? <><span className="max-[850.98px]:hidden">{option.label}</span><span className={cn("min-[600px]:hidden",option.icon&&"inline-flex h-5 items-center align-top")}>{option.icon??option.shortLabel}</span><span className="max-[600px]:hidden min-[850.98px]:hidden">{option.tinyLabel??option.shortLabel}</span></>
  : <><span className="max-[600px]:hidden">{option.label}</span><span className="min-[600px]:hidden">{option.shortLabel}</span></>;
}

/** The closed select without Base UI: same classes, label and submitted value, so activation swaps it without a layout shift. */
export function SelectPlaceholder({name,label,current,option,className,tabletShort,busy,...handlers}:{name:string;label:string;current:string;option?:SelectOption;className?:string;tabletShort:boolean;busy:boolean}&Pick<ButtonHTMLAttributes<HTMLButtonElement>,"onPointerEnter"|"onFocus"|"onClick"|"onKeyDown">) {
 return <>
  <button type="button" data-slot="select-trigger" data-size="default" aria-haspopup="listbox" aria-expanded={false} aria-busy={busy||undefined}
   aria-label={option?`${label}: ${option.label}`:label} className={cn(selectTriggerBase,siteSelectTriggerClass,className)} {...handlers}>
   <span data-slot="select-value" className={cn(selectValueBase,siteSelectValueClass)}>{option?<SelectLabel option={option} tabletShort={tabletShort}/>:current}</span>
   <SiteIcon name="chevron" size={16} className="absolute top-[calc(50%-8px)] right-2.5 transition-transform duration-150 group-aria-expanded/select:rotate-180"/>
  </button>
  <input type="hidden" name={name} value={current}/>
 </>;
}
