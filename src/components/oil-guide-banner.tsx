import { IntentLink } from "@/components/intent-link";
import { StoreIcon } from "@/components/site/store-icon";
import { homeOilGuide } from "@/content/home";

/**
 * Home's engine oil guide row under the featured cards (#1930). The link is named by its visible text, not an aria-label
 * (WCAG 2.5.3 Label in Name, #1327). White card on the tint band: the gradient stays reserved for the hero and Bakım Robotu.
 */
export function OilGuideBanner() {
  return <IntentLink href={homeOilGuide.href} className="group flex items-center gap-4 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring border border-border bg-white p-5 max-md:gap-3 max-md:p-4">
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary"><StoreIcon name="droplet" size={20}/></span>
    <span className="min-w-0 flex-1">
      <span className="block text-[13px] leading-5 font-semibold tracking-[.8px] text-primary">{homeOilGuide.eyebrow}</span>
      <h2 className="font-display text-xl leading-[26px] font-extrabold tracking-[-.02em] italic max-md:text-base max-md:leading-5">{homeOilGuide.title}</h2>
      <span className="block text-sm leading-5 text-muted-foreground max-md:hidden">{homeOilGuide.text}</span>
    </span>
    <span className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-accent px-4 text-sm max-md:size-10 max-md:justify-center max-md:px-0 font-semibold text-primary transition-colors group-hover:bg-selected"><span className="max-md:sr-only">{homeOilGuide.cta}</span><StoreIcon name="arrow-right" size={16}/></span>
  </IntentLink>;
}
