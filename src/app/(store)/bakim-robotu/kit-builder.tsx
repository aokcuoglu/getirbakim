"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { Award, Check, CircleAlert, CircleCheck, Download, Loader2, Minus, Plus, ShoppingCart, Wallet, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PartArtImage } from "@/components/part-art-image";
import { cn } from "@/lib/utils";
import { kitBrandClassNote, kitContentLine, kitCountLabel, kitDefaultCandidateId, kitImageHref, kitKindLabel, kitName, kitPackages, kitSlot, kitSlots, kitTiers, matchingPackage, orderSlotKeys, type KitSlotKey, type KitTier } from "@/modules/store/maintenance-kit";
import type { KitCandidate, KitSlotOptions } from "@/modules/store/maintenance-kit.server";
import { addKitToCart, type KitCartResult } from "./actions";
import { cartCount } from "@/modules/store/cart-count";
import { storeButton } from "@/components/store-button";

type Choice = { brand: string; productId: string; quantity: number };
const money = (kurus: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(kurus / 100);
const pressed = "aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:ring-1 aria-pressed:ring-primary";
const brandOrder = (candidates: KitCandidate[]) => [...new Set(candidates.map(candidate => candidate.brand))];

const tierIcons: Record<KitTier, typeof Wallet> = { economy: Wallet, choice: Wrench, premium: Award };
const tierLabels = Object.fromEntries(kitTiers.map(tier => [tier.key, tier.label])) as Record<KitTier, string>;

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

/** The slot toggles; `compact` is the smaller row of the sticky bar. */
function SlotChips({ compact, enabled, byKey, onToggle }: { compact: boolean; enabled: Set<KitSlotKey>; byKey: Map<KitSlotKey, KitSlotOptions>; onToggle: (key: KitSlotKey) => void }) {
  return <>{kitSlots.map(slot => { const on = enabled.has(slot.key), count = byKey.get(slot.key)?.candidates.length ?? 0; return <Button key={slot.key} type="button" variant="outline" aria-pressed={on} onClick={() => onToggle(slot.key)} disabled={!count && !on}
    className={cn(storeButton({ intent: "outline", size: compact ? "compact" : "md" }), compact ? "shrink-0 whitespace-nowrap" : "whitespace-normal", pressed)}>
    {on ? <Check size={15} aria-hidden="true"/> : count ? <Plus size={15} aria-hidden="true"/> : <Minus size={15} aria-hidden="true"/>}{slot.name}{!count && !compact && <span className="font-normal">(ürün yok)</span>}</Button>; })}</>;
}

export function KitBuilder({ slots, vehicleName, oilCapacityLabel, oilViscosities, initialSize }: { slots: KitSlotOptions[]; vehicleName: string; oilCapacityLabel: string | null; oilViscosities: string[]; initialSize?: 3 | 4 | 5 }) {
  const byKey = useMemo(() => new Map(slots.map(slot => [slot.key, slot])), [slots]);
  const [enabled, setEnabled] = useState<Set<KitSlotKey>>(() => new Set((kitPackages.find(pack => pack.size === initialSize) ?? kitPackages[0]).slots));
  const [choices, setChoices] = useState<Partial<Record<KitSlotKey, Choice>>>(() => Object.fromEntries(slots.flatMap(slot => { const choice = defaultChoice(slot); return choice ? [[slot.key, choice]] : []; })));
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

  const activeKeys = orderSlotKeys(enabled);
  // Pieces: enabled slots that have a chosen, still-listed product.
  const pieces = activeKeys.flatMap(key => {
    const choice = choices[key], slot = byKey.get(key);
    const candidate = slot?.candidates.find(item => item.id === choice?.productId);
    return candidate && choice ? [{ key, candidate, quantity: choice.quantity }] : [];
  });
  const missing = activeKeys.filter(key => !pieces.some(piece => piece.key === key));
  const total = pieces.reduce((sum, piece) => sum + piece.candidate.priceKurus * piece.quantity, 0);
  const pack = matchingPackage(activeKeys);
  const kitKeys = pieces.map(piece => piece.key);
  const title = kitName(vehicleName, kitKeys);
  const imageHref = pieces.length ? kitImageHref(pieces.map(piece => piece.candidate.id)) : null;

  const toggle = (key: KitSlotKey) => { setResult(null); setEnabled(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; }); };
  const choosePackage = (keys: readonly KitSlotKey[]) => { setResult(null); setEnabled(new Set(keys)); };
  const choose = (key: KitSlotKey, update: Partial<Choice>) => { setResult(null); setChoices(current => ({ ...current, [key]: { ...(current[key] ?? { brand: "", productId: "", quantity: 1 }), ...update } })); };
  const chooseBrand = (slot: KitSlotOptions, brand: string) => {
    const first = slot.candidates.find(candidate => candidate.brand === brand);
    if (first) choose(slot.key, { brand, productId: first.id, quantity: first.suggestedQuantity });
  };
  const submit = () => startTransition(async () => {
    const added = await addKitToCart(pieces.map(piece => ({ productId: piece.candidate.offerId, quantity: piece.quantity, name: piece.candidate.name })));
    if (added.cartCount !== undefined) cartCount.set(added.cartCount);
    setResult(added);
  });

  return <div className="grid grid-cols-[minmax(0,1fr)_420px] items-start gap-8 max-[1000px]:grid-cols-1 max-[1000px]:gap-6">
    <div className="min-w-0">
      <section ref={stepOne} aria-labelledby="kit-package" className="mb-6">
        <h2 id="kit-package" className="mb-1 flex items-center gap-2.5 text-[23px] leading-[29px] font-semibold tracking-[-.5px] max-[768px]:text-xl"><span className="grid size-7 place-items-center rounded-full bg-brand text-sm font-semibold text-white">1</span>Paketini seç</h2>
        <p className="mb-4 text-[13px] leading-[18px] text-muted-foreground"><strong className="font-medium text-foreground">{vehicleName}</strong> için hazır paketlerden başla; yuvaları ekleyip çıkararak setini özelleştir.</p>
        <div className="flex flex-wrap gap-2.5" role="group" aria-label="Hazır paketler">
          {kitPackages.map(option => { const active = pack?.size === option.size; return <button key={option.size} type="button" aria-pressed={active} onClick={() => choosePackage(option.slots)}
            className={cn("relative flex min-h-[72px] min-w-[220px] items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-[600px]:min-w-full", active ? "border-primary bg-accent ring-1 ring-primary" : "border-border bg-white hover:border-primary")}>
            <span className={cn("grid size-11 shrink-0 place-items-center rounded-lg text-[15px] leading-none font-bold transition-colors", active ? "bg-brand text-white" : "bg-muted text-muted-foreground")}>{kitCountLabel(option.size, true)}</span>
            <span className="min-w-0"><span className="block text-base leading-6 font-semibold">{kitCountLabel(option.size)} {kitKindLabel(option.slots)}</span><span className="block text-xs leading-[18px] text-muted-foreground">{option.description}</span></span>
            {active && <CircleCheck size={18} className="absolute top-2 right-2 fill-brand text-white" aria-hidden="true"/>}</button>; })}
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Set yuvaları">
          <SlotChips compact={false} enabled={enabled} byKey={byKey} onToggle={toggle}/>
        </div>
      </section>
      <div className="sticky top-0 z-20 h-0 motion-safe:transition-[top] motion-safe:duration-200 max-[599.98px]:in-data-[header-pin=shown]:top-(--header-pin-h)">
        <div role="group" aria-label="Paket ve yuvalar (kısayol)" hidden={!stuck} inert={!stuck} className="absolute inset-x-0 top-0 flex flex-nowrap items-center gap-2 overflow-x-auto scroll-px-[15px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-border bg-white py-2 shadow-[0_4px_16px_rgb(33_43_54/0.08)] max-[1000px]:-mx-[15px] max-[1000px]:px-[15px]">
          {kitPackages.map(option => { const active = pack?.size === option.size; return <Button key={option.size} type="button" variant="outline" aria-pressed={active} aria-label={`${kitCountLabel(option.size)} ${kitKindLabel(option.slots)}`} onClick={() => choosePackage(option.slots)}
            className={cn(storeButton({ intent: "outline", size: "compact" }), "shrink-0", pressed)}>{kitCountLabel(option.size)}</Button>; })}
          <span aria-hidden="true" className="h-6 w-px shrink-0 bg-border"/>
          <SlotChips compact enabled={enabled} byKey={byKey} onToggle={toggle}/>
          <span aria-hidden="true" className="pointer-events-none sticky right-0 ml-auto h-10 w-10 shrink-0 bg-linear-to-l from-white"/>
        </div>
      </div>
      <h2 className="mb-3 flex items-center gap-2.5 text-[23px] leading-[29px] font-semibold tracking-[-.5px] max-[768px]:text-xl"><span className="grid size-7 place-items-center rounded-full bg-brand text-sm font-semibold text-white">2</span>Ürünleri seç</h2>
      <div className="grid gap-4 [&_a]:scroll-mt-32 [&_button]:scroll-mt-32 [&_select]:scroll-mt-32">
        {activeKeys.map(key => { const slot = byKey.get(key)!, choice = choices[key], meta = kitSlot(key), tiers = tierCandidates(slot), tierBrands = new Set(tiers.map(tier => tier.candidate.brand)), brands = brandOrder(slot.candidates).filter(brand => !tierBrands.has(brand));
          const selected = slot.candidates.find(candidate => candidate.id === choice?.productId) ?? null;
          const inBrand = slot.candidates.filter(candidate => candidate.brand === choice?.brand);
          return <section key={key} aria-labelledby={`slot-${key}`} className="scroll-mt-28 rounded-xl border border-border bg-white p-5 max-[600px]:p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3 id={`slot-${key}`} className="flex items-center gap-3 text-lg leading-7 font-semibold"><span className="grid size-10 place-items-center rounded-lg bg-muted"><PartArtImage kind={meta.art} className="size-7 object-contain"/></span>{meta.name}
              {selected && <span className="inline-flex items-center gap-1 rounded-full bg-success-subtle px-2 py-0.5 text-xs leading-[18px] font-medium text-foreground"><Check size={13} className="text-success" aria-hidden="true"/>{selected.brand}</span>}</h3>
              {key === "engineOil" && oilCapacityLabel && <span className="text-[13px] leading-5 text-muted-foreground">Önerilen miktar {oilCapacityLabel}{oilViscosities.length ? ` · SAE ${oilViscosities.join(" / ")}` : ""}</span>}</div>
            {!slot.candidates.length ? <p className="rounded-lg bg-muted px-3.5 py-3 text-[13px] leading-5 text-muted-foreground">{key === "engineOil"
                ? "Bu araç için yağ önerisi bulunamadı. Yağı katalogdan seçebilirsin."
                : "Bu araca bağlı " + meta.name.toLocaleLowerCase("tr") + " bulunamadı. Katalogda OEM numarasıyla arayabilirsin."}</p>
              : <>
              {key === "engineOil" && slot.oilMatch === "viscosity" && <p className="mb-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-subtle px-3.5 py-2.5 text-[13px] leading-5"><CircleAlert size={18} className="mt-px shrink-0 fill-warning text-white" aria-hidden="true"/>Bu yağlar aracının viskozitesine uyar; üretici onayını ürün sayfasından kontrol et.</p>}
              {tiers.length > 0 && <div role="group" aria-label={`${meta.name} önerileri`} className="mb-4 grid grid-cols-1 gap-2.5 min-[601px]:max-[1000px]:grid-cols-3 min-[1180px]:grid-cols-3">
                {tiers.map(({ tier, candidate }) => { const Icon = tierIcons[tier], brandNote = kitBrandClassNote(tier, candidate.brandClass);
                  return <Button key={tier} type="button" variant="outline" aria-pressed={choice?.productId === candidate.id} onClick={() => choose(key, { brand: candidate.brand, productId: candidate.id, quantity: candidate.suggestedQuantity })}
                    className={cn(storeButton({ intent: "outline", size: "lg" }), "group w-full flex-row items-center justify-between gap-1 text-left whitespace-normal min-[601px]:max-[1000px]:flex-col min-[601px]:max-[1000px]:items-start min-[1180px]:flex-col min-[1180px]:items-start", pressed)}>
                    <span className="flex flex-col items-start gap-1">
                      <span className={cn("inline-flex items-center gap-1.5 text-xs leading-[18px] font-semibold tracking-[.6px] uppercase", tier === "choice" ? "text-primary" : "text-muted-foreground", "group-aria-pressed:text-accent-foreground")}><Icon size={14} aria-hidden="true"/>{tierLabels[tier]}</span>
                      {candidate.logo ? <Image src={candidate.logo.src} width={candidate.logo.width} height={candidate.logo.height} alt={candidate.brand} style={{ width: 72, height: 24, objectFit: "contain" }} unoptimized/> : <span>{candidate.brand}</span>}
                      {brandNote && <span className="text-xs font-normal text-muted-foreground group-aria-pressed:text-accent-foreground">{brandNote}</span>}
                    </span>
                    <span className="flex flex-col items-start gap-0.5 max-[600px]:items-end min-[601px]:max-[1000px]:items-start"><span className="text-base leading-6 font-semibold tabular-nums">{money(candidate.priceKurus * candidate.suggestedQuantity)}</span>
                      {key === "engineOil" && candidate.packLitres && <span className="text-xs font-normal text-muted-foreground group-aria-pressed:text-accent-foreground">{candidate.suggestedQuantity} × {candidate.packLitres.toLocaleString("tr-TR")} L</span>}</span></Button>; })}
              </div>}
              {brands.length > 0 && <>
              <p id={`brands-${key}`} className="mb-2 text-xs leading-[18px] font-semibold tracking-[.6px] text-muted-foreground uppercase">Diğer markalar</p>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`brands-${key}`}>
                {brands.map(brand => { const active = choice?.brand === brand, logo = slot.candidates.find(candidate => candidate.brand === brand)?.logo, cheapest = slot.candidates.find(candidate => candidate.brand === brand)!;
                  return <Button key={brand} type="button" variant="outline" aria-pressed={active} onClick={() => chooseBrand(slot, brand)} title={brand}
                    className={cn(storeButton({ intent: "outline", size: "lg" }), "max-w-full whitespace-normal", pressed)}>
                    {active && <Check size={15} aria-hidden="true"/>}{logo ? <Image src={logo.src} width={logo.width} height={logo.height} alt={brand} style={{ width: 72, height: 24, objectFit: "contain" }} unoptimized/> : <span>{brand}</span>}
                    <span className="text-sm font-normal text-muted-foreground">{money(cheapest.priceKurus * cheapest.suggestedQuantity)}{inBrand.length > 1 && active ? "+" : ""}</span></Button>; })}
              </div></>}
              {selected && <div className="mt-4 grid grid-cols-[72px_minmax(0,1fr)] items-center gap-4 max-[600px]:grid-cols-[56px_minmax(0,1fr)]">
                <Link href={selected.href} className="grid size-[72px] place-items-center rounded-lg border border-border bg-white max-[600px]:size-14" aria-label={`${selected.brand} ${selected.name} ürün sayfası`}>
                  {selected.image ? <Image src={selected.image.src} width={64} height={64} alt="" className="size-16 object-contain max-[600px]:size-12"/> : <PartArtImage kind={meta.art} className="size-12"/>}</Link>
                <div className="min-w-0">
                  {inBrand.length > 1 ? <label className="block"><span className="mb-1 block text-xs leading-4 text-muted-foreground">{selected.brand} ürünü</span>
                      <select value={selected.id} onChange={event => { const next = inBrand.find(candidate => candidate.id === event.target.value); if (next) choose(key, { productId: next.id, quantity: next.suggestedQuantity }); }}
                        className="h-11 w-full max-w-[520px] rounded-lg border border-input bg-white px-3 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
                        {inBrand.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name} · {money(candidate.priceKurus)}</option>)}</select></label>
                    : <p className="m-0 truncate text-sm leading-5 font-medium" title={selected.name}>{selected.name}</p>}
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-muted-foreground"><strong className="font-semibold text-foreground">{money(selected.priceKurus)}</strong><span>{selected.stockLabel}</span>
                    {key === "engineOil" && <label className="inline-flex items-center gap-1.5">Adet <select value={choice!.quantity} onChange={event => choose(key, { quantity: Number(event.target.value) })} aria-label="Motor yağı adedi"
                      className="h-8 min-w-[72px] rounded-md border border-input bg-white px-2 text-sm text-foreground">{Array.from({ length: Math.max(1, Math.min(selected.maxQuantity, 10)) }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select>
                      {selected.packLitres ? <span>× {selected.packLitres.toLocaleString("tr-TR")} L</span> : null}</label>}</p>
                </div>
              </div>}
            </>}
          </section>; })}
      </div>
    </div>
    <aside className="sticky top-6 rounded-xl border border-border bg-white p-5 shadow-[0_8px_30px_rgb(33_43_54/0.08)] max-[1000px]:static max-[600px]:p-4" aria-label="Set özeti">
      <KitImage href={imageHref} title={title}/>
      <h2 className="mt-4 text-lg leading-7 font-semibold wrap-anywhere">{title}</h2>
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
