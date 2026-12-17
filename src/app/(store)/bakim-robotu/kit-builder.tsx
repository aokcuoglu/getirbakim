"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { Award, Check, CircleAlert, CircleCheck, Download, Loader2, Plus, ShoppingCart, SlidersHorizontal, Wallet, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PartArtImage } from "@/components/part-art-image";
import { cn } from "@/lib/utils";
import { initialKitSlots, kitBrandClassNote, kitBuilderSlotKeys, kitContentLine, kitDefaultCandidateId, kitImageHref, kitName, kitSlot, kitTiers, nextKitSlot, orderSlotKeys, type KitSlotKey, type KitTier } from "@/modules/store/maintenance-kit";
import type { KitCandidate, KitSlotOptions } from "@/modules/store/maintenance-kit.server";
import { addKitToCart, type KitCartResult } from "./actions";
import { cartCount } from "@/modules/store/cart-count";
import { storeButton } from "@/components/store-button";
import { KitProductThumb } from "./kit-product-thumb";
import { KitProductDialog } from "./kit-product-dialog";

type Choice = { brand: string; productId: string; quantity: number };
const money = (kurus: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(kurus / 100);
const pressed = "aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:ring-1 aria-pressed:ring-primary";

const tierIcons: Record<KitTier, typeof Wallet> = { economy: Wallet, choice: Wrench, premium: Award };
const tierLabels = Object.fromEntries(kitTiers.map(tier => [tier.key, tier.label])) as Record<KitTier, string>;
const ownChoiceLabel = "Sizin Tercihiniz";
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const headingClass = "mb-1 flex items-center gap-2.5 text-[23px] leading-[29px] font-semibold tracking-[-.5px] max-[768px]:text-xl";
const stepBadge = "grid size-7 place-items-center rounded-full bg-brand text-sm font-semibold text-white";

/** The slot's recommended products in tier order, resolved against its candidates (a tier whose product is gone is skipped). */
function tierCandidates(slot: KitSlotOptions) {
  const byId = new Map(slot.candidates.map(candidate => [candidate.id, candidate]));
  return slot.tiers.flatMap(({ tier, productId }) => { const candidate = byId.get(productId); return candidate ? [{ tier, candidate }] : []; });
}

/** Default of a slot: its "Ustaların Tercihi" product, else the first tier's, else the cheapest. */
function defaultChoice(slot: KitSlotOptions): Choice | null {
  const picks = tierCandidates(slot);
  const id = kitDefaultCandidateId(picks);
  const candidate = picks.find(pick => pick.candidate.id === id)?.candidate ?? slot.candidates[0];
  return candidate ? { brand: candidate.brand, productId: candidate.id, quantity: candidate.suggestedQuantity } : null;
}

/** The brand's logo (or its name) at the size the cards use. */
function BrandMark({ candidate }: { candidate: KitCandidate }) {
  return candidate.logo ? <Image src={candidate.logo.src} width={candidate.logo.width} height={candidate.logo.height} alt={candidate.brand} style={{ width: 72, height: 24, objectFit: "contain" }} unoptimized/> : <span>{candidate.brand}</span>;
}

/** The slot toggles over the slots the vehicle has products for; `compact` is the smaller row of the sticky bar. */
function SlotChips({ compact, keys, enabled, onToggle }: { compact: boolean; keys: KitSlotKey[]; enabled: Set<KitSlotKey>; onToggle: (key: KitSlotKey) => void }) {
  return <>{keys.map(key => { const on = enabled.has(key); return <Button key={key} type="button" variant="outline" aria-pressed={on} onClick={() => onToggle(key)}
    className={cn(storeButton({ intent: "outline", size: compact ? "compact" : "md" }), compact ? "shrink-0 whitespace-nowrap" : "whitespace-normal", pressed)}>
    {on ? <Check size={15} aria-hidden="true"/> : <Plus size={15} aria-hidden="true"/>}{kitSlot(key).name}</Button>; })}</>;
}

export function KitBuilder({ slots, vehicleName, oilCapacityLabel, oilViscosities, initialSize }: { slots: KitSlotOptions[]; vehicleName: string; oilCapacityLabel: string | null; oilViscosities: string[]; initialSize?: 3 | 4 | 5 }) {
  const byKey = useMemo(() => new Map(slots.filter(slot => slot.candidates.length && kitBuilderSlotKeys.includes(slot.key)).map(slot => [slot.key, slot])), [slots]);
  const availableKeys = useMemo(() => orderSlotKeys(byKey.keys()), [byKey]);
  const [enabled, setEnabled] = useState<Set<KitSlotKey>>(() => new Set(initialKitSlots(availableKeys, initialSize)));
  const [choices, setChoices] = useState<Partial<Record<KitSlotKey, Choice>>>(() => Object.fromEntries([...byKey.values()].flatMap(slot => { const choice = defaultChoice(slot); return choice ? [[slot.key, choice]] : []; })));
  // The accordion: the slot whose products show, the slots the shopper has settled, and the slot whose product dialog is open.
  const [openKey, setOpenKey] = useState<KitSlotKey | null>(() => orderSlotKeys(initialKitSlots(availableKeys, initialSize))[0] ?? null);
  const [confirmed, setConfirmed] = useState<Set<KitSlotKey>>(() => new Set());
  // The dialog keeps its slot while it animates out; a pick advances the accordion only once it is gone (after Base UI releases the scroll lock).
  const [dialogKey, setDialogKey] = useState<KitSlotKey | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const pendingPick = useRef<KitSlotKey | null>(null);
  const [result, setResult] = useState<KitCartResult | null>(null);
  const [pending, startTransition] = useTransition();
  // The compact bar appears once step 1 has scrolled above the viewport (checked on scroll, not by an observer, so a jump cannot miss it).
  const stepOne = useRef<HTMLElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const node = stepOne.current;
    if (!node) return;
    let frame = 0;
    const update = () => { frame = 0; setStuck(node.getBoundingClientRect().bottom < 0); };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => { window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); if (frame) cancelAnimationFrame(frame); };
  }, []);
  // A newly opened slot comes to the top of the page and takes focus; when every slot is settled the summary does instead.
  const summary = useRef<HTMLElement>(null);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const otherTrigger = useRef<HTMLElement | null>(null);
  const shownKey = useRef(openKey);
  const quiet = useRef(false);
  useEffect(() => {
    // Only a change of the open slot moves the page: not the first render, and not a repeated effect run (StrictMode).
    if (shownKey.current === openKey) return;
    shownKey.current = openKey;
    if (quiet.current) { quiet.current = false; return; }
    const frame = requestAnimationFrame(() => {
      const behavior = reducedMotion() ? "auto" : "smooth";
      if (openKey) {
        const header = document.getElementById(`slot-${openKey}`);
        header?.closest("section")?.scrollIntoView({ behavior, block: "start" });
        header?.focus({ preventScroll: true });
      } else {
        // Beside the list the summary is sticky and already in view; below it, the summary is further down the page.
        if (matchMedia("(max-width: 1000px)").matches) summary.current?.scrollIntoView({ behavior, block: "start" });
        summaryHeading.current?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [openKey]);

  // A slot whose products are gone after a refresh of the props drops out of the kit.
  const activeKeys = orderSlotKeys(enabled).filter(key => byKey.has(key));
  // Pieces: enabled slots that have a chosen, still-listed product.
  const pieces = activeKeys.flatMap(key => {
    const choice = choices[key], slot = byKey.get(key);
    const candidate = slot?.candidates.find(item => item.id === choice?.productId);
    return candidate && choice ? [{ key, candidate, quantity: choice.quantity }] : [];
  });
  const missing = activeKeys.filter(key => !pieces.some(piece => piece.key === key));
  const total = pieces.reduce((sum, piece) => sum + piece.candidate.priceKurus * piece.quantity, 0);
  const kitKeys = pieces.map(piece => piece.key);
  const title = kitName(vehicleName, kitKeys);
  const imageHref = pieces.length ? kitImageHref(pieces.map(piece => piece.candidate.id)) : null;

  const toggle = (key: KitSlotKey) => {
    setResult(null);
    const next = new Set(activeKeys);
    if (next.has(key)) {
      next.delete(key);
      const rest = new Set(confirmed); rest.delete(key);
      setConfirmed(rest);
      if (openKey === key) setOpenKey(nextKitSlot(orderSlotKeys(next), rest, key));
    } else { next.add(key); setOpenKey(key); }
    setEnabled(next);
  };
  const choose = (key: KitSlotKey, update: Partial<Choice>) => { setResult(null); setChoices(current => ({ ...current, [key]: { ...(current[key] ?? { brand: "", productId: "", quantity: 1 }), ...update } })); };
  const confirm = (key: KitSlotKey) => {
    const settled = new Set(confirmed).add(key);
    setConfirmed(settled);
    setOpenKey(nextKitSlot(activeKeys, settled, key));
  };
  const pickCandidate = (key: KitSlotKey, candidate: KitCandidate) => { choose(key, { brand: candidate.brand, productId: candidate.id, quantity: candidate.suggestedQuantity }); confirm(key); };
  const submit = () => startTransition(async () => {
    const added = await addKitToCart(pieces.map(piece => ({ productId: piece.candidate.offerId, quantity: piece.quantity, name: piece.candidate.name })));
    if (added.cartCount !== undefined) cartCount.set(added.cartCount);
    setResult(added);
  });
  const dialogSlot = dialogKey ? byKey.get(dialogKey) ?? null : null;
  const openDialog = (key: KitSlotKey, trigger: HTMLElement) => { otherTrigger.current = trigger; setDialogKey(key); setDialogOpen(true); };

  return <div className="grid grid-cols-[minmax(0,1fr)_420px] items-start gap-8 min-[1001px]:max-[1179px]:grid-cols-[minmax(0,1fr)_340px] max-[1000px]:grid-cols-1 max-[1000px]:gap-6">
    <div className="min-w-0">
      <section ref={stepOne} aria-labelledby="kit-parts" className="mb-6">
        <h2 id="kit-parts" className={headingClass}><span className={stepBadge}>1</span>Parçaları belirle</h2>
        <p className="mb-4 text-[13px] leading-[18px] text-muted-foreground"><strong className="font-medium text-foreground">{vehicleName}</strong> için setine girecek parçaları seç.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Set yuvaları">
          <SlotChips compact={false} keys={availableKeys} enabled={enabled} onToggle={toggle}/>
        </div>
      </section>
      <div className="sticky top-0 z-20 h-0 motion-safe:transition-[top] motion-safe:duration-200 max-[599.98px]:in-data-[header-pin=shown]:top-(--header-pin-h)">
        <div role="group" aria-label="Set parçaları (kısayol)" hidden={!stuck} inert={!stuck} className="absolute inset-x-0 top-0 flex flex-nowrap items-center gap-2 overflow-x-auto scroll-px-[15px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-border bg-white py-2 shadow-[0_4px_16px_rgb(33_43_54/0.08)] max-[1000px]:-mx-[15px] max-[1000px]:px-[15px]">
          <SlotChips compact keys={availableKeys} enabled={enabled} onToggle={toggle}/>
          <span aria-hidden="true" className="pointer-events-none sticky right-0 ml-auto h-10 w-10 shrink-0 bg-linear-to-l from-white"/>
        </div>
      </div>
      <h2 className={cn(headingClass, "mb-3")}><span className={stepBadge}>2</span>Ürünleri seç</h2>
      {!activeKeys.length && <p className="mb-3 text-[13px] leading-5 text-muted-foreground">Setine en az bir parça ekle.</p>}
      <div className="grid gap-3">
        {activeKeys.map(key => { const slot = byKey.get(key)!, choice = choices[key], meta = kitSlot(key), tiers = tierCandidates(slot), open = openKey === key, done = confirmed.has(key);
          const selected = slot.candidates.find(candidate => candidate.id === choice?.productId) ?? null;
          const selectedTier = tiers.find(tier => tier.candidate.id === selected?.id)?.tier ?? null;
          const quantity = choice?.quantity ?? 1;
          const others = slot.candidates.length - tiers.length;
          const cardClass = cn(storeButton({ intent: "outline", size: "lg" }), "group w-full flex-col items-start justify-start gap-1 text-left whitespace-normal", pressed);
          return <section key={key} aria-labelledby={`slot-${key}`} className="scroll-mt-28 rounded-xl border border-border bg-white max-[599.98px]:scroll-mt-32">
            <div className="flex items-center gap-2 pr-2">
              <h3 className="m-0 min-w-0 flex-1 text-lg leading-7 font-semibold"><Button id={`slot-${key}`} type="button" aria-expanded={open} aria-controls={`slot-panel-${key}`}
                onClick={() => { if (open) { quiet.current = true; setOpenKey(null); } else setOpenKey(key); }}
                className={cn(storeButton({ intent: "ghost", size: "lg" }), "w-full justify-between text-left whitespace-normal")}>
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted"><PartArtImage kind={meta.art} className="size-7 object-contain"/></span>
                  <span className="min-w-0"><span className="block">{meta.name}</span>
                    {!open && selected && <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] leading-5 font-normal text-muted-foreground">
                      {selected.logo ? <Image src={selected.logo.src} width={selected.logo.width} height={selected.logo.height} alt={selected.brand} style={{ width: 56, height: 18, objectFit: "contain" }} unoptimized/> : <span className="font-medium text-foreground">{selected.brand}</span>}
                      <span className="max-w-[16rem] truncate" title={selected.name}>{selected.name}</span>
                      <span className="rounded-full bg-muted px-2 text-xs leading-[18px]">{selectedTier ? tierLabels[selectedTier] : ownChoiceLabel}</span>
                      {quantity > 1 && <span className="tabular-nums">× {quantity}</span>}
                      <strong className="font-semibold text-foreground tabular-nums">{money(selected.priceKurus * quantity)}</strong></span>}</span>
                </span>
                {done && !open && <Check size={18} className="shrink-0 text-success" aria-hidden="true"/>}
              </Button></h3>
              {!open && <Button type="button" variant="outline" aria-label={`${meta.name} seçimini değiştir`} onClick={() => setOpenKey(key)} className={cn(storeButton({ intent: "outline", size: "compact" }), "shrink-0")}>Değiştir</Button>}
            </div>
            <div id={`slot-panel-${key}`} role="region" aria-labelledby={`slot-${key}`} hidden={!open} className="px-5 pb-5 max-[600px]:px-4 max-[600px]:pb-4">
              {open && <>
                {key === "engineOil" && oilCapacityLabel && <p className="mb-3 text-[13px] leading-5 text-muted-foreground">Önerilen miktar {oilCapacityLabel}{oilViscosities.length ? ` · SAE ${oilViscosities.join(" / ")}` : ""}</p>}
                {key === "engineOil" && slot.oilMatch === "viscosity" && <p className="mb-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-subtle px-3.5 py-2.5 text-[13px] leading-5"><CircleAlert size={18} className="mt-px shrink-0 fill-warning text-white" aria-hidden="true"/>Bu yağlar aracının viskozitesine uyar; üretici onayını ürün sayfasından kontrol et.</p>}
                <div role="group" aria-label={`${meta.name} önerileri`} className="mb-4 grid grid-cols-4 gap-2.5 max-[600px]:grid-cols-2">
                  {tiers.map(({ tier, candidate }) => { const Icon = tierIcons[tier];
                    return <Button key={tier} type="button" variant="outline" aria-pressed={choice?.productId === candidate.id} onClick={() => pickCandidate(key, candidate)} className={cardClass}>
                      <span className={cn("inline-flex items-center gap-1.5 text-[13px] leading-5 font-semibold", tier === "choice" ? "text-primary" : "text-muted-foreground", "group-aria-pressed:text-accent-foreground")}><Icon size={14} aria-hidden="true"/>{tierLabels[tier]}</span>
                      <KitProductThumb candidate={candidate} art={meta.art} className="my-1 size-16 self-center max-[600px]:size-14"/>
                      <BrandMark candidate={candidate}/>
                      <span className="text-base leading-6 font-semibold tabular-nums">{money(candidate.priceKurus * candidate.suggestedQuantity)}</span></Button>; })}
                  {others > 0 && <Button type="button" variant="outline" aria-haspopup="dialog" aria-pressed={selected !== null && !selectedTier} onClick={event => openDialog(key, event.currentTarget)} className={cardClass}>
                    <span className="inline-flex items-center gap-1.5 text-[13px] leading-5 font-semibold text-muted-foreground group-aria-pressed:text-accent-foreground"><SlidersHorizontal size={14} aria-hidden="true"/>{ownChoiceLabel}</span>
                    {selected && !selectedTier ? <>
                      <KitProductThumb candidate={selected} art={meta.art} className="my-1 size-16 self-center max-[600px]:size-14"/>
                      <BrandMark candidate={selected}/>
                      <span className="text-base leading-6 font-semibold tabular-nums">{money(selected.priceKurus * quantity)}</span></>
                      : <span className="text-[13px] leading-5 font-normal text-muted-foreground">{slot.candidates.length} ürün arasından seç</span>}</Button>}
                </div>
                {selected && <div className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-4 max-[600px]:grid-cols-[56px_minmax(0,1fr)]">
                  <Link href={selected.href} className="grid size-[72px] place-items-center rounded-lg border border-border bg-white max-[600px]:size-14" aria-label={`${selected.brand} ${selected.name} ürün sayfası`}>
                    {selected.image ? <Image src={selected.image.src} width={64} height={64} alt="" className="size-16 object-contain max-[600px]:size-12"/> : <PartArtImage kind={meta.art} className="size-12"/>}</Link>
                  <div className="min-w-0">
                    {!selectedTier && <p className="mb-0.5 text-xs leading-4 font-semibold tracking-[.6px] text-muted-foreground uppercase">Seçimin</p>}
                    <p className="m-0 truncate text-sm leading-5 font-medium" title={selected.name}>{selected.name}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-muted-foreground"><strong className="font-semibold text-foreground">{money(selected.priceKurus)}</strong><span>{selected.stockLabel}</span>
                      {selectedTier && kitBrandClassNote(selectedTier, selected.brandClass) && <span>{kitBrandClassNote(selectedTier, selected.brandClass)}</span>}
                      {key === "engineOil" && <label className="inline-flex items-center gap-1.5">Adet <select value={choice!.quantity} onChange={event => choose(key, { quantity: Number(event.target.value) })} aria-label="Motor yağı adedi"
                        className="min-h-11 min-w-[72px] rounded-md border border-input bg-white px-2 text-sm text-foreground">{Array.from({ length: Math.max(1, Math.min(selected.maxQuantity, 10)) }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select>
                        {selected.packLitres ? <span>× {selected.packLitres.toLocaleString("tr-TR")} L</span> : null}</label>}</p>
                  </div>
                </div>}
                <Button type="button" onClick={() => confirm(key)} className={cn(storeButton({ intent: "secondary", size: "md" }), "mt-4 w-full min-[601px]:w-fit")}>Bu ürünle devam et</Button>
              </>}
            </div>
          </section>; })}
      </div>
      {dialogSlot && dialogKey && <KitProductDialog open={dialogOpen} onClose={() => setDialogOpen(false)} slotName={kitSlot(dialogKey).name} candidates={dialogSlot.candidates} tierByProductId={new Map(tierCandidates(dialogSlot).map(tier => [tier.candidate.id, tier.tier]))}
        selectedId={choices[dialogKey]?.productId ?? null} isOil={dialogKey === "engineOil"} art={kitSlot(dialogKey).art}
        // After a pick the card the dialog came from is about to collapse: focus goes to the next slot instead.
        finalFocus={() => pendingPick.current ? false : otherTrigger.current}
        onClosed={() => { const key = pendingPick.current; pendingPick.current = null; if (key) confirm(key); }}
        onPick={candidate => { choose(dialogKey, { brand: candidate.brand, productId: candidate.id, quantity: candidate.suggestedQuantity }); pendingPick.current = dialogKey; setDialogOpen(false); }}/>}
    </div>
    <aside ref={summary} className="sticky top-6 rounded-xl border border-border bg-white p-5 shadow-[0_8px_30px_rgb(33_43_54/0.08)] max-[1000px]:static max-[600px]:p-4" aria-label="Set özeti">
      <KitImage href={imageHref} title={title}/>
      <h2 ref={summaryHeading} tabIndex={-1} className="mt-4 text-lg leading-7 font-semibold wrap-anywhere outline-none">{title}</h2>
      {kitKeys.length > 0 && <p className="mt-0.5 text-xs leading-[18px] tracking-[.6px] text-muted-foreground uppercase">{kitContentLine(kitKeys)}</p>}
      <ul className="mt-4 divide-y divide-border border-y border-border">
        {pieces.map(piece => <li key={piece.key} className="flex items-center justify-between gap-3 py-2.5 text-[13px] leading-5"><span className="min-w-0"><span className="block font-medium">{kitSlot(piece.key).name}</span><span className="block truncate text-muted-foreground">{piece.candidate.name}{piece.quantity > 1 ? ` × ${piece.quantity}` : ""}</span></span><span className="shrink-0 font-semibold tabular-nums">{money(piece.candidate.priceKurus * piece.quantity)}</span></li>)}
        {missing.map(key => <li key={key} className="flex items-center justify-between gap-3 py-2.5 text-[13px] leading-5 text-muted-foreground"><span>{kitSlot(key).name}</span><span>Ürün yok</span></li>)}
      </ul>
      <p className="mt-4 flex items-baseline justify-between gap-3"><span className="text-sm leading-5 text-muted-foreground">Set toplamı · KDV dahil</span><strong className="text-[22px] leading-7 font-semibold tabular-nums">{money(total)}</strong></p>
      <p className="mt-0.5 text-xs leading-[18px] text-muted-foreground">{pieces.length} parça · Kargo hariç · Parçalar sepete tek tek girer.</p>
      <Button type="button" onClick={submit} disabled={!pieces.length || pending} className={cn(storeButton({ intent: "primary", size: "lg" }), "mt-4 w-full")}>
        {pending ? <Loader2 size={18} className="animate-spin" aria-hidden="true"/> : <ShoppingCart size={18} aria-hidden="true"/>}{pending ? "Ekleniyor…" : "Seti sepete ekle"}</Button>
      {result && (result.error ? <p role="alert" className="mt-3 text-[13px] leading-5 text-destructive">{result.error}</p>
        : <div role="status" className={cn("mt-3 rounded-lg px-3.5 py-3 text-[13px] leading-5", result.failed.length ? "border border-warning/30 bg-warning-subtle" : "bg-success-subtle")}>
          <p className="m-0 flex items-start gap-2">{result.failed.length ? <CircleAlert size={18} className="mt-px shrink-0 fill-warning text-white" aria-hidden="true"/> : <CircleCheck size={18} className="mt-px shrink-0 text-success" aria-hidden="true"/>}
            <span>{result.added} parça sepetine eklendi.{result.failed.length ? ` Eklenemeyen: ${result.failed.join(", ")} (stok veya fiyat uygun değil).` : ""}</span></p>
          <Link href="/sepet" className="mt-2 inline-block font-semibold text-primary underline-offset-4 hover:underline">Sepete git</Link></div>)}
      {imageHref && <a href={imageHref} download className="mt-3 inline-flex items-center gap-1.5 text-[13px] leading-5 font-medium text-primary underline-offset-4 hover:underline"><Download size={15} aria-hidden="true"/>Set görselini indir</a>}
      <p className="mt-3 text-[11px] leading-4 text-muted-foreground">Görsel temsilidir; set, seçtiğin ürünlerden oluşur. Siparişten önce ürün sayfalarındaki araç uyumluluğunu kontrol et.</p>
    </aside>
  </div>;
}

/** The composite picture: the previous one stays while the next renders, so brand changes never flash an empty box. */
function KitImage({ href, title }: { href: string | null; title: string }) {
  const [loaded, setLoaded] = useState<string | null>(href);
  const [failed, setFailed] = useState(false);
  // Without pieces there is nothing to show; otherwise the last loaded picture stays until the next one arrives.
  const shown = href ? loaded : null;
  const loading = Boolean(href) && href !== shown;
  return <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-border bg-white">
    {shown ? <Image key={shown} src={shown} alt={title} width={1200} height={1200} className="size-full object-contain" unoptimized/>
      : <div className="grid size-full place-items-center text-[13px] text-muted-foreground">{href ? "Set görseli hazırlanıyor…" : "Setine parça ekle"}</div>}
    {href && href !== shown && <Image key={href} src={href} alt="" width={1200} height={1200} className="absolute inset-0 size-full object-contain opacity-0" unoptimized onLoad={() => { setLoaded(href); setFailed(false); }} onError={() => setFailed(true)}/>}
    {loading && !failed && <div className="absolute inset-0 grid place-items-center bg-white/60"><Loader2 size={28} className="animate-spin text-primary" aria-hidden="true"/><span className="sr-only">Set görseli güncelleniyor</span></div>}
    {failed && <p className="absolute inset-x-0 bottom-0 m-0 bg-destructive-subtle px-3 py-2 text-center text-xs text-destructive-strong">Görsel şu an oluşturulamadı; seçimin yine de geçerli.</p>}
  </div>;
}
