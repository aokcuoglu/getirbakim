import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Storefront button scale and colour roles (DESIGN.md "Buttons and controls", #1091; #1779: 12px corners, 600/700
 * weights, the primary's blue glow and 1px hover lift). Use on ui/button as
 * `<Button className={cn(storeButton({intent,size}),extras)}>`: ui/button stays the registry's (admin uses it as is),
 * and the storefront look lives here instead of in per-file class lists. Every size is at least 44px tall on phones;
 * from md up (#1970) `lg` drops to 44px and `compact` to 40px (drawn; `.tap-44` keeps a 44px hit area), `hero` stays 48px. The `extras` after the call are layout only (width, flex, margin,
 * position, gap, px-0/px-2 on text links, text-left, whitespace-normal, justify-between, responsive hidden): never
 * height, size, font size or brand colours, which belong to the size and intent here.
 */
export const storeButtonSizes = {
  hero: "min-h-12 px-7 py-2.5 text-base leading-6 md:px-6 md:text-[15px]",
  lg: "min-h-12 px-5 py-2.5 text-base leading-6 md:min-h-11 md:py-2 md:text-[15px]",
  md: "min-h-11 px-4 py-2.5",
  compact: "tap-44 min-h-11 px-3 py-2 md:min-h-10",
  icon: "size-11 min-h-11 p-0",
} as const;

export const storeButtonIntents = {
  primary: "border-primary bg-primary font-bold text-primary-foreground shadow-cta motion-safe:hover:enabled:-translate-y-px hover:border-brand-strong hover:bg-brand-strong hover:text-primary-foreground  disabled:border-border disabled:bg-border disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none",
  secondary: "border-transparent bg-accent font-semibold text-accent-foreground hover:bg-selected hover:text-accent-foreground",
  outline: "border-control-border bg-white text-foreground hover:bg-muted hover:text-foreground",
  ghost: "border-transparent bg-transparent text-foreground hover:bg-muted hover:text-foreground",
  link: "border-transparent bg-transparent text-primary underline-offset-4 hover:bg-transparent hover:underline",
  danger: "border-transparent bg-destructive/10 text-destructive hover:bg-destructive/20 hover:text-destructive",
} as const;

const variants = cva(
  "h-auto gap-2 rounded-lg text-sm leading-5 font-semibold focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
  { variants: { intent: storeButtonIntents, size: storeButtonSizes }, defaultVariants: { intent: "primary", size: "md" } },
);

export type StoreButtonOptions = VariantProps<typeof variants>;

/** The merged class list (later classes win), so it also works on a plain element without ui/button. */
export function storeButton(options: StoreButtonOptions = {}) {
  return cn(variants(options));
}
