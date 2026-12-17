"use client";
import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import { KitProductThumb } from "./kit-product-thumb";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { storeButton } from "@/components/store-button";
import { storePickerOverlay, storePickerPopup } from "@/components/store-dialog-classes";
import { cn } from "@/lib/utils";
import { filterKitCandidates, kitTiers, type KitTier } from "@/modules/store/maintenance-kit";
import type { KitCandidate } from "@/modules/store/maintenance-kit.server";

const money = (kurus: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(kurus / 100);
const tierLabels = Object.fromEntries(kitTiers.map(tier => [tier.key, tier.label])) as Record<KitTier, string>;

type Props = {
  open: boolean; onClose: () => void; onClosed: () => void; slotName: string; candidates: KitCandidate[];
  tierByProductId: Map<string, KitTier>; selectedId: string | null; isOil: boolean; art: string;
  finalFocus: () => HTMLElement | null | false; onPick: (candidate: KitCandidate) => void;
};

/** Every product of the vehicle for one slot, searchable by brand or name; picking one sets the slot. */
export function KitProductDialog({ open, onClose, onClosed, ...rest }: Props) {
  return <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }} onOpenChangeComplete={done => { if (!done) onClosed(); }}>
    <DialogPortal>
      <DialogOverlay className={storePickerOverlay} />
      <KitProductPopup onClose={onClose} {...rest} />
    </DialogPortal>
  </Dialog>;
}

function KitProductPopup({ onClose, slotName, candidates, tierByProductId, selectedId, isOil, art, finalFocus, onPick }: Omit<Props, "open" | "onClosed">) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const shown = useMemo(() => filterKitCandidates(candidates, query), [candidates, query]);
  const trimmed = query.trim();
  return <DialogPrimitive.Popup // On a phone the keyboard would cover the list, so the search field is not focused at once.
    initialFocus={() => matchMedia("(max-width: 600px)").matches ? closeButton.current : input.current} finalFocus={finalFocus} className={storePickerPopup}>
    <header className="flex shrink-0 items-start justify-between gap-3 px-6 pt-5 max-[600px]:pt-[max(20px,env(safe-area-inset-top))]">
      <div className="min-w-0">
        <DialogTitle className="m-0 text-lg leading-7 font-semibold">{slotName} seç</DialogTitle>
        <DialogDescription className="mt-1 mb-0 text-[13px] leading-5 text-muted-foreground">Yalnız aracına uyan ürünler listelenir.</DialogDescription>
      </div>
      <Button ref={closeButton} type="button" aria-label="Kapat" onClick={onClose} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-mt-1 -mr-3 shrink-0 text-muted-foreground")}><X size={20} aria-hidden="true" /></Button>
    </header>
    <div className="shrink-0 px-6 pt-4 pb-2">
      <label className="flex h-11 items-center gap-2.5 rounded-xl border border-input bg-white px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand [&>svg]:shrink-0">
        <Search size={17} aria-hidden="true" className="text-muted-foreground" />
        <input ref={input} aria-label={`${slotName} ara`} placeholder="Marka ya da ürün adı ara" value={query} maxLength={80} onChange={event => setQuery(event.target.value)}
          className="h-10 w-full min-w-0 border-0 bg-transparent p-0 text-sm text-foreground outline-none max-[600px]:text-base placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none" />
        {query && <Button type="button" aria-label="Aramayı temizle" onClick={() => { setQuery(""); input.current?.focus(); }} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-mr-3 shrink-0 text-muted-foreground")}><X size={16} aria-hidden="true" /></Button>}
      </label>
      <p role="status" aria-live="polite" className="mt-2 mb-0 text-xs leading-[18px] text-muted-foreground">{shown.length} ürün</p>
    </div>
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-6 pb-6 [scrollbar-width:thin] max-[600px]:pb-[max(24px,env(safe-area-inset-bottom))]">
      {shown.length ? <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {shown.map(candidate => { const tier = tierByProductId.get(candidate.id), selected = candidate.id === selectedId, label = `${candidate.brand} ${candidate.name}`;
          return <li key={candidate.id} aria-current={selected || undefined} className="flex items-center gap-3 rounded-xl bg-muted/60 p-3">
            <KitProductThumb candidate={candidate} art={art} className="size-16 max-[600px]:size-14"/>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {candidate.logo ? <Image src={candidate.logo.src} width={candidate.logo.width} height={candidate.logo.height} alt={candidate.brand} style={{ width: 72, height: 24, objectFit: "contain" }} unoptimized /> : <span className="text-sm font-semibold">{candidate.brand}</span>}
                {tier && <span className="rounded-full bg-accent px-2 py-0.5 text-xs leading-[18px] font-medium text-accent-foreground">{tierLabels[tier]}</span>}
              </div>
              <p className="mt-1 mb-0 line-clamp-2 text-sm leading-5 font-medium" title={candidate.name}>{candidate.name}</p>
              <p className="mt-1 mb-0 flex flex-wrap items-center gap-x-3 text-[13px] leading-5 text-muted-foreground"><strong className="font-semibold text-foreground tabular-nums">{money(candidate.priceKurus * candidate.suggestedQuantity)}</strong>
                {isOil && candidate.packLitres ? <span>{candidate.suggestedQuantity} × {candidate.packLitres.toLocaleString("tr-TR")} L</span> : null}<span>{candidate.stockLabel}</span></p>
            </div>
            <Button type="button" disabled={selected} aria-label={`${label} ${selected ? "seçili" : "seç"}`} onClick={() => onPick(candidate)} className={cn(storeButton({ intent: "secondary", size: "md" }), "shrink-0")}>{selected ? "Seçili" : "Seç"}</Button>
          </li>; })}
      </ul> : <div className="py-9 text-center">
        <p className="m-0 text-sm leading-[22px]">“{trimmed}” için bu araca uygun ürün bulunamadı.</p>
        <p className="mt-1 mb-3 text-xs leading-5 text-muted-foreground">Marka ya da ürün adını kontrol et.</p>
        <Button type="button" onClick={() => { setQuery(""); input.current?.focus(); }} className={storeButton({ intent: "link", size: "md" })}>Aramayı temizle</Button>
      </div>}
    </div>
  </DialogPrimitive.Popup>;
}
