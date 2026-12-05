"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState, useTransition, type RefObject } from "react";
import Link from "next/link";
import heroCar from "../../../public/hero-car.jpg";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { ArrowLeft, CarFront, Check, ChevronRight, Search, Trash2, X } from "lucide-react";
import { VehicleHeroImage } from "./vehicle-image";
import { Sheet, SheetClose, SheetTitle } from "@/components/ui/sheet";
import { DialogOverlay as SheetOverlay, DialogPortal as SheetPortal } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { clearCatalogVehicle, garageVehicles, removeGarageVehicle, selectCatalogVehicle, switchGarageVehicle, type ShownGarageEntry } from "@/app/(store)/garaj/actions";
import { minSearchLength, searchTooShort } from "@/modules/search/min-length";
import { splitPopularBrands, vehicleModelFamilies, vehicleModelFamilyKey, vehicleProductionDates, type CatalogVehicle, type ShownVehicle } from "@/modules/store/vehicle-catalog";
import type { GenerationPickNotes } from "@/modules/store/generation-pick";
import { oilCapacity } from "@/modules/store/vehicle-oil";
import { useVehicleCatalog } from "./use-vehicle-catalog";
import { catalogPath } from "@/modules/seo/paths";
import { storeButton } from "@/components/store-button";

type Step = "brand" | "family" | "unit" | "model" | "fuel" | "engine" | "confirm";
type Tab = "search" | "garage";
const titles: Record<Step, string> = { brand: "Marka seç", family: "Model seç", unit: "Nesil seç", model: "Kasa / nesil seç", fuel: "Yakıt türü seç", engine: "Motor seç", confirm: "Aracını onayla" };

const summaryBox = "mb-[22px] overflow-hidden rounded-[5px] border border-border bg-white [&>div]:border-t [&>div]:border-border [&>div]:px-[18px] [&>div]:py-3.5 [&_strong]:block [&_strong]:text-base [&_strong]:leading-6 [&_strong]:font-semibold [&_p]:my-0.5 [&_p]:text-[13px] [&_p]:leading-5 [&_small]:block [&_small]:text-xs [&_small]:leading-5 [&_small]:text-muted-foreground";
// The saved vehicle's technical data, REPXPERT's where it has the type; missing values leave their row out.
function vehicleSpecRows(vehicle: CatalogVehicle): [string, string][] {
  const specs = vehicle.specs;
  const cylinders = specs?.cylinders ? `${specs.cylinders} silindir${specs.valves ? ` · ${specs.cylinders * specs.valves} supap` : ""}` : null;
  const rows: [string, string | null | undefined][] = [
    ["Üretim", vehicleProductionDates(vehicle.dateFrom, vehicle.dateTo)],
    ["Kasa tipi", specs?.bodyType],
    ["Çekiş", specs?.driveType],
    ["Motor kodu", specs?.engineCodes.join(", ")],
    ["Motor hacmi", vehicle.cc ? `${vehicle.cc.toLocaleString("tr-TR")} cm³` : null],
    ["Silindir", cylinders],
    ["Yakıt sistemi", specs?.fuelMixture],
  ];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

const emptyBox = "py-9 text-center text-muted-foreground [&>svg]:mx-auto [&>svg]:mb-4 [&>p]:mt-0 [&>p]:mb-2 [&>p]:text-sm [&>p]:leading-[22px] [&>p]:text-foreground [&>small]:text-xs [&>small]:leading-5";

export function VehicleSheet({ open, vehicle, onClose, initialTab = "search", finalFocus, unitCategory, unitNotes }: { open: boolean; vehicle: ShownVehicle | null; onClose: () => void; initialTab?: Tab; finalFocus?: RefObject<HTMLElement | null>; unitCategory?: string; unitNotes?: GenerationPickNotes }) {
  const busyRef = useRef(false);
  const id = useId();
  return <Sheet open={open} onOpenChange={next => { if (!next && !busyRef.current) onClose(); }}>
    <SheetPortal>
      <SheetOverlay className="bg-[rgba(33,43,54,.5)] supports-backdrop-filter:backdrop-blur-none" />
      <SheetPrimitive.Popup finalFocus={finalFocus} aria-labelledby={`${id}-title`}
        className="fixed inset-y-0 right-0 z-50 flex h-dvh max-h-dvh w-[420px] max-w-[100vw] flex-col overflow-hidden bg-white text-sm leading-5 text-foreground shadow-[-8px_0_32px_#212b3614] outline-none transition-transform duration-[220ms] ease-out data-ending-style:translate-x-full data-starting-style:translate-x-full max-[600px]:w-full pr-[env(safe-area-inset-right)] max-[600px]:pl-[env(safe-area-inset-left)] motion-reduce:transition-none">
        <VehicleSheetBody id={id} vehicle={vehicle} initialTab={initialTab} unitCategory={unitCategory} unitNotes={unitNotes} onClose={onClose} busyRef={busyRef} />
      </SheetPrimitive.Popup>
    </SheetPortal>
  </Sheet>;
}

function VehicleSheetBody({ id, vehicle, onClose, initialTab, unitCategory, unitNotes, busyRef }: { id: string; vehicle: ShownVehicle | null; onClose: () => void; initialTab: Tab; unitCategory?: string; unitNotes?: GenerationPickNotes; busyRef: RefObject<boolean> }) {
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [step, setStep] = useState<Step>("brand");
  const [brandId, setBrandId] = useState("");
  const [familyKey, setFamilyKey] = useState("");
  const [modelId, setModelId] = useState("");
  const [fuel, setFuel] = useState("");
  const [selected, setSelected] = useState<CatalogVehicle | null>(null);
  const [year, setYear] = useState(0);
  const [query, setQuery] = useState("");
  const [searchOffset, setSearchOffset] = useState(0);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [garage, setGarage] = useState<{ signedIn: boolean; vehicles: ShownGarageEntry[]; activeKey: string | null } | null>(null);
  const brandsRequest = useVehicleCatalog("/api/vehicles");
  const modelsRequest = useVehicleCatalog(brandId ? `/api/vehicles?brandId=${encodeURIComponent(brandId)}${unitCategory ? `&category=${encodeURIComponent(unitCategory)}` : ""}` : null);
  const typesRequest = useVehicleCatalog(modelId ? `/api/vehicles?modelId=${encodeURIComponent(modelId)}` : null);
  const tooShort = searchTooShort(query);
  const searchRequest = useVehicleCatalog(query.trim() && !tooShort ? `/api/vehicles?q=${encodeURIComponent(query.trim())}&offset=${searchOffset}` : null, 250);
  // The saved vehicle only carries ids; its series photograph is looked up when the garage tab shows it.
  const savedRequest = useVehicleCatalog(tab === "garage" && vehicle?.vehicleId ? `/api/vehicles?vehicleId=${encodeURIComponent(vehicle.vehicleId)}` : null);
  const savedVehicle = savedRequest.data?.vehicles?.[0];
  const savedImage = savedVehicle?.image;
  const savedOil = savedVehicle?.oil;
  const savedSpecs = savedVehicle ? vehicleSpecRows(savedVehicle) : [];
  const vehicleBrands = brandsRequest.data?.brands ?? [];
  const brandGroups = useMemo(() => splitPopularBrands(brandsRequest.data?.brands ?? []), [brandsRequest.data]);
  const vehicleModels = modelsRequest.data?.models ?? [];
  const variants = typesRequest.data?.vehicles ?? [];
  const families = useMemo(() => vehicleModelFamilies(modelsRequest.data?.models ?? []), [modelsRequest.data]);
  const family = families.find(f => f.key === familyKey);
  // The generation-pick categories (#1702, #1705): the family's generation units that list products, linked instead of asking series, fuel and engine.
  const units = modelsRequest.data?.units;
  const unitsOf = (f: { models: { id: string }[] }) => units?.filter(u => u.modelIds.some(modelId => f.models.some(m => m.id === modelId))) ?? [];
  const familyUnits = family ? unitsOf(family) : [];
  // Where the series list, or for a single-series family the family list, sits relative to the unit step.
  const beforeSeries: Step = familyUnits.length ? "unit" : "family";
  const brand = vehicleBrands.find(b => b.id === brandId);
  const model = vehicleModels.find(m => m.id === modelId);
  const searchResults = searchRequest.data?.vehicles ?? [];
  const searchTotal = searchRequest.data?.total ?? 0;
  const activeRequest = query.trim() ? searchRequest : step === "brand" ? brandsRequest : step === "family" || step === "unit" || step === "model" ? modelsRequest : typesRequest;

  useEffect(() => { busyRef.current = pending; }, [busyRef, pending]);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    content.current?.scrollTo(0, 0); heading.current?.focus();
  }, [step]);
  useEffect(() => { content.current?.scrollTo(0, 0); }, [tab]);
  // Saved vehicles load when the garage tab opens; the active vehicle itself comes from the page.
  useEffect(() => {
    if (tab !== "garage") return;
    let current = true;
    garageVehicles().then(result => { if (current) setGarage(result); }).catch(() => { if (current) setError("Kayıtlı araçlar yüklenemedi."); });
    return () => { current = false; };
  }, [tab]);
  const others = garage?.vehicles.filter(entry => entry.key !== garage.activeKey) ?? [];
  function switchTo(key: string) {
    startTransition(async () => {
      try { const result = await switchGarageVehicle(key); if (result.error) setError(result.error); else onClose(); }
      catch { setError("Araç seçilemedi. Lütfen tekrar dene."); }
    });
  }
  function forget(key: string) {
    startTransition(async () => {
      try { await removeGarageVehicle(key); setGarage(await garageVehicles()); }
      catch { setError("Araç kaldırılamadı. Lütfen tekrar dene."); }
    });
  }

  function go(next: Step) { setStep(next); setQuery(""); setSearchOffset(0); setError(""); }
  function pick(v: CatalogVehicle) {
    setBrandId(v.brandId); setFamilyKey(vehicleModelFamilyKey(v.model)); setModelId(v.modelId); setFuel(v.fuel);
    setSelected(v); setYear(v.to); go("confirm");
  }
  function back() {
    // A family with a single series skipped the series list, so going back skips it too.
    const previous: Record<Step, Step> = { brand: "brand", family: "brand", unit: "family", model: beforeSeries, fuel: family?.models.length === 1 ? beforeSeries : "model", engine: "fuel", confirm: "engine" };
    go(previous[step]);
  }
  function save() {
    if (!selected) return;
    startTransition(async () => {
      try { const result = await selectCatalogVehicle(selected.id, year); if (result.error) setError(result.error); else onClose(); }
      catch { setError("Araç kaydedilemedi. Lütfen tekrar dene."); }
    });
  }
  function remove() {
    startTransition(async () => {
      try { await clearCatalogVehicle(); setTab("search"); go("brand"); }
      catch { setError("Araç kaldırılamadı. Lütfen tekrar dene."); }
    });
  }
  function rows(items: { key: string; label: string; action?: () => void; href?: string; detail?: string }[]) {
    const detailed = items.some(item => item.detail);
    const rowClass = cn(storeButton({ intent: "ghost", size: "md" }), "-mx-2 w-full justify-between gap-3 px-2 text-left font-normal whitespace-normal [&>svg]:shrink-0");
    return <ul className="m-0 list-none p-0">{items.map(({ key, label, action, href, detail }) => {
      const content = <><span>{label}{detail && <small className="mt-[3px] block text-xs leading-[18px] text-muted-foreground">{detail}</small>}</span><ChevronRight size={14} aria-hidden="true" /></>;
      return <li key={key} className={detailed ? "border-b border-[#f1f3f5]" : undefined}>
        {href ? <Button nativeButton={false} render={<Link href={href} onClick={onClose} />} className={rowClass}>{content}</Button>
          : <Button type="button" onClick={action} className={rowClass}>{content}</Button>}
      </li>;
    })}</ul>;
  }
  const stepHeading = "m-0 text-base leading-6 font-semibold outline-none";

  return <Tabs value={tab} onValueChange={value => { setTab(value as Tab); setError(""); }} className="flex min-h-0 flex-1 flex-col gap-0">
    <div style={{backgroundImage:`linear-gradient(90deg,rgba(20,25,33,.8),rgba(20,25,33,.4)),url(${heroCar.src})`}} className="relative shrink-0 bg-cover bg-[center_55%] px-5 text-white pt-[max(20px,env(safe-area-inset-top))]">
      <SheetTitle id={`${id}-title`} className="mt-0 mr-12 mb-5 text-xl leading-7 font-semibold text-white">Araç seçimi</SheetTitle>
      <SheetClose aria-label="Araç seçimini kapat" disabled={pending} className="absolute top-[max(8px,env(safe-area-inset-top))] right-2 grid size-11 min-h-11 place-items-center rounded-[4px] border-0 bg-white/15 p-0 text-white hover:bg-white/25 disabled:bg-white/15 disabled:text-white"><X size={18} /></SheetClose>
      <TabsList aria-label="Araç seçimi sekmeleri" className="h-auto! gap-6 rounded-none bg-transparent p-0">
        {([["search", "Ara"], ["garage", "Garajım"]] as const).map(([value, label]) => <TabsTrigger key={value} value={value}
          className="h-auto! min-h-11 flex-none rounded-none border-0 border-b-2 border-transparent bg-transparent px-0 pt-0 pb-2.5 text-sm font-normal text-white/70 after:hidden hover:bg-transparent hover:text-white focus-visible:ring-white/60 data-active:border-white data-active:bg-transparent data-active:text-white data-active:shadow-none">{label}</TabsTrigger>)}
      </TabsList>
    </div>
    <div ref={content} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
      <TabsContent value="search">
        <div className="p-5">
          <label className="mb-8 flex h-[46px] items-center gap-3 rounded-[5px] border border-input px-3 text-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand [&>svg]:shrink-0">
            <Search size={19} aria-hidden="true" />
            <input aria-label="Marka, model veya yakıt türü ara" placeholder="Marka, model, yakıt türü ara" value={query} maxLength={120} onChange={event => { setQuery(event.target.value); setSearchOffset(0); }}
              className="h-11 w-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-sm text-foreground outline-none placeholder:text-sm placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none" />
            {query && <Button type="button" aria-label="Aramayı temizle" onClick={() => { setQuery(""); setSearchOffset(0); }} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-mr-2.5 shrink-0 text-muted-foreground")}><X size={16} /></Button>}
          </label>
          <div className="mb-[18px] flex items-center gap-3">
            {step !== "brand" && !query.trim() && <Button type="button" aria-label="Önceki seçim adımına dön" onClick={back} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-ml-2.5")}><ArrowLeft size={18} className="size-[18px]" /></Button>}
            <h3 ref={heading} tabIndex={-1} className={stepHeading}>{query.trim() ? "Arama sonuçları" : titles[step]}</h3>
          </div>
          {!query.trim() && step !== "brand" && <nav className="mb-[22px] flex flex-wrap items-center gap-x-1.5 gap-y-0 text-muted-foreground" aria-label="Araç seçim adımları">
            <Button type="button" className={cn(storeButton({ intent: "link", size: "md" }), "max-w-full px-0 text-left whitespace-normal")} onClick={() => go("brand")}>{brand?.label ?? brand?.name}</Button>
            {family && step !== "family" && <><ChevronRight size={12} /><Button type="button" className={cn(storeButton({ intent: "link", size: "md" }), "max-w-full px-0 text-left whitespace-normal")} onClick={() => go("family")}>{family.label}</Button></>}
            {model && !["family", "unit", "model"].includes(step) && <><ChevronRight size={12} /><Button type="button" className={cn(storeButton({ intent: "link", size: "md" }), "max-w-full px-0 text-left whitespace-normal")} onClick={() => go(family?.models.length === 1 ? beforeSeries : "model")}>{model.label ?? model.name}</Button></>}
            {fuel && ["engine", "confirm"].includes(step) && <><ChevronRight size={12} /><Button type="button" className={cn(storeButton({ intent: "link", size: "md" }), "max-w-full px-0 text-left whitespace-normal")} onClick={() => go("fuel")}>{fuel}</Button></>}
          </nav>}
          {query.trim() && tooShort ? <p className="mt-0 mb-3 text-xs text-muted-foreground" role="status">Aramak için en az {minSearchLength} harf veya rakam yaz.</p>
            : activeRequest.loading ? <p className="mt-0 mb-3 text-xs text-muted-foreground" role="status">Araç verileri yükleniyor…</p>
            : activeRequest.error ? <div className={emptyBox}><p role="alert">{activeRequest.error}</p><Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "mt-3 w-full")} onClick={activeRequest.retry}>Tekrar dene</Button></div>
            : query.trim() ? <>
              <p className="mt-0 mb-3 text-xs text-muted-foreground">{searchTotal} araç seçeneği{searchTotal > 60 && ` · ${searchOffset + 1}–${Math.min(searchOffset + 60, searchTotal)} gösteriliyor`}</p>
              {searchRequest.data?.correctedQuery && <p className="mt-0 mb-3 text-xs text-muted-foreground" role="status">“{query.trim()}” bulunamadı, “{searchRequest.data.correctedQuery}” için sonuçlar gösteriliyor.</p>}
              {searchResults.length ? rows(searchResults.map(v => ({ key: v.id, label: `${v.makeLabel} ${v.modelLabel}`, action: () => pick(v), detail: `${v.engine} · ${v.fuel} · ${v.power} · ${vehicleProductionDates(v.dateFrom, v.dateTo)}` })))
                : <div className={emptyBox}><Search size={28} /><p>Aradığın araç bulunamadı.</p><small>Başka bir marka, model veya yakıt türü dene.</small></div>}
              {searchTotal > 60 && <div className="mt-4 flex gap-3">
                <Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "w-full")} disabled={searchOffset === 0} onClick={() => { setSearchOffset(value => Math.max(0, value - 60)); content.current?.scrollTo(0, 0); }}>Önceki</Button>
                <Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "w-full")} disabled={searchOffset + 60 >= searchTotal} onClick={() => { setSearchOffset(value => value + 60); content.current?.scrollTo(0, 0); }}>Sonraki</Button>
              </div>}
            </> : <>
              {step === "brand" && ([[true, brandGroups.popular], [false, brandGroups.others]] as const).filter(([popular, group]) => !popular || group.length > 0).map(([popular, group]) => <div className="border-[#dfe3e8] [&+&]:mt-[22px] [&+&]:border-t [&+&]:pt-[22px]" key={String(popular)}>
                <h4 className="mt-0 mb-2 text-[11px] leading-4 font-semibold tracking-[.3px] text-[#54626e]">{popular ? "POPÜLER MARKALAR" : "TÜM MARKALAR"}</h4>
                {rows(group.map(b => ({ key: b.id, label: b.label ?? b.name, action: () => { setBrandId(b.id); setFamilyKey(""); setModelId(""); setFuel(""); go("family"); } })))}
              </div>)}
              {step === "family" && rows(families.map(f => ({ key: f.key, label: f.label, action: () => {
                setFamilyKey(f.key); setFuel("");
                if (unitsOf(f).length) { setModelId(""); go("unit"); }
                else if (f.models.length === 1) { setModelId(f.models[0].id); go("fuel"); } else { setModelId(""); go("model"); }
              }, detail: `${f.models.length > 1 ? `${unitsOf(f).length ? `${unitsOf(f).length} nesil` : `${f.models.length} kasa / nesil`} · ` : ""}${vehicleProductionDates(f.dateFrom, f.dateTo)}` })))}
              {step === "unit" && familyUnits.length > 0 && <>
                {unitNotes?.lead && <p className="mt-0 mb-3 text-xs leading-5 text-muted-foreground">{unitNotes.lead}</p>}
                {rows(familyUnits.map(u => ({ key: u.slug, label: u.label, href: u.href, detail: [u.years, u.modelIds.length > 1 && `${u.modelIds.length} kasa tipi`].filter(Boolean).join(" · ") })))}
                <Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "mt-5 w-full whitespace-normal text-center")}
                  onClick={() => { if (family?.models.length === 1) { setModelId(family.models[0].id); setFuel(""); go("fuel"); } else go("model"); }}>Motorunu seçip aracını garajına kaydet</Button>
                {unitNotes?.caution && <p className="mt-3 mb-0 text-xs leading-5 text-muted-foreground">{unitNotes.caution}</p>}
              </>}
              {(step === "model" || (step === "unit" && !familyUnits.length)) && rows((family?.models ?? []).map(m => ({ key: m.id, label: m.label ?? m.name, action: () => { setModelId(m.id); setFuel(""); go("fuel"); }, detail: vehicleProductionDates(m.dateFrom, m.dateTo) })))}
              {step === "fuel" && rows([...new Set(variants.map(v => v.fuel))].map(name => ({ key: name, label: name, action: () => { setFuel(name); go("engine"); } })))}
              {step === "engine" && rows(variants.filter(v => v.fuel === fuel).map(v => ({ key: v.id, label: v.engine, action: () => pick(v), detail: `${v.power}${v.cc ? ` · ${v.cc} cm³` : ""} · ${vehicleProductionDates(v.dateFrom, v.dateTo)}` })))}
              {step === "confirm" && selected && <div>
                <div className={summaryBox}><VehicleHeroImage image={selected.image} alt={`${selected.makeLabel} ${selected.modelLabel}`} /><div className="min-w-0"><strong>{selected.makeLabel} {selected.modelLabel}</strong><p>{vehicleProductionDates(selected.dateFrom, selected.dateTo)}</p><small>{selected.engine} · {selected.fuel}<br />{selected.power}{selected.cc ? ` · ${selected.cc} cm³` : ""}</small></div></div>
                <label className="mb-2 block text-[13px] font-medium" htmlFor={`${id}-year`}>Model yılı</label>
                <NativeSelect id={`${id}-year`} value={year} onChange={event => setYear(Number(event.target.value))} className="mb-5 w-full [&>select]:h-[52px] [&>select]:rounded-[5px] [&>select]:bg-white [&>select]:pl-3.5 [&>select]:text-sm [&>select]:text-foreground">
                  {Array.from({ length: selected.to - selected.from + 1 }, (_, index) => selected.to - index).map(value => <NativeSelectOption key={value} value={value}>{value}</NativeSelectOption>)}
                </NativeSelect>
                <Button className={cn(storeButton({ intent: "primary", size: "lg" }), "mt-4 w-full gap-2.5")} type="button" disabled={pending} onClick={save}><Check size={18} />{pending ? "Kaydediliyor…" : "Aracımı seç"}</Button>
                <p className="mt-[18px] mb-0 text-xs leading-5 text-muted-foreground">Parça uyumluluğunu OEM kodu ve araç özellikleriyle ayrıca kontrol et.</p>
              </div>}
            </>}
        </div>
      </TabsContent>
      <TabsContent value="garage" className="p-5">
        <h3 ref={tab === "garage" ? heading : undefined} tabIndex={-1} className={cn(stepHeading, "mt-1 mb-6")}>{vehicle ? "Seçili aracın" : others.length ? "Garajındaki araçlar" : garage ? "Garajın henüz boş" : "Garajım"}</h3>
        {vehicle ? <>
          <div className={summaryBox}><VehicleHeroImage image={savedImage} alt={`${vehicle.makeLabel} ${vehicle.modelLabel}`} /><div className="min-w-0"><strong>{vehicle.makeLabel} {vehicle.modelLabel}</strong><p>{vehicle.year}{vehicle.generation && vehicle.generation !== vehicle.model && ` · ${vehicle.generation}`}</p>{vehicle.engine && <small>{vehicle.engine} · {vehicle.fuel}<br />{vehicle.power}</small>}</div></div>
          {(savedSpecs.length > 0 || savedOil) && <div className="-mt-2.5 mb-[22px] grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-[5px] border border-border px-[18px] text-[13px] leading-5 [&>dl]:col-span-2 [&>dl]:grid [&>dl]:grid-cols-subgrid [&>dl]:gap-y-1 [&>dl]:py-3.5 [&>dl+dl]:border-t [&>dl+dl]:border-border [&_dt]:text-muted-foreground [&_dd]:m-0 [&_dd]:wrap-anywhere">
            {savedSpecs.length > 0 && <dl aria-label="Araç özellikleri">
              {savedSpecs.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}
            </dl>}
            {savedOil && <dl aria-label="Önerilen motor yağı">
              {oilCapacity(savedOil) && <><dt>Yağ miktarı</dt><dd className="font-semibold">{oilCapacity(savedOil)}</dd></>}
              {savedOil.viscosities.length > 0 && <><dt>Viskozite</dt><dd>SAE {savedOil.viscosities.join(", ")}</dd></>}
              {savedOil.acea.length > 0 && <><dt>ACEA</dt><dd>{savedOil.acea.join(", ")}</dd></>}
              {savedOil.api.length > 0 && <><dt>API</dt><dd>{savedOil.api.join(", ")}</dd></>}
              {savedOil.approvals.length > 0 && <><dt>Üretici onayı</dt><dd>{savedOil.approvals.join(", ")}</dd></>}
            </dl>}
          </div>}
          <Button className={cn(storeButton({ intent: "primary", size: "lg" }), "mt-4 w-full gap-2.5")} type="button" onClick={onClose}>Bu araçla devam et <ChevronRight size={16} /></Button>
          <Button className={cn(storeButton({ intent: "outline", size: "lg" }), "mt-3 w-full")} type="button" disabled={pending} onClick={() => { setTab("search"); go("brand"); }}>Başka araç seç</Button>
          <Button className={cn(storeButton({ intent: "ghost", size: "md" }), "mx-auto mt-4 flex w-fit text-muted-foreground hover:text-destructive")} type="button" disabled={pending} onClick={remove}><Trash2 size={15} />{pending ? "Kaldırılıyor…" : "Aracı garajımdan kaldır"}</Button>
        </> : garage && !others.length && <div className={emptyBox}><CarFront size={52} strokeWidth={1.3} /><p>Aracın her zaman elinin altında olsun.</p><small>Marka ve model seçerek aracını garajına ekle.</small><Button className={cn(storeButton({ intent: "primary", size: "lg" }), "mt-4 w-full gap-2.5")} type="button" onClick={() => { setTab("search"); go("brand"); }}>Araç seç <ChevronRight size={16} /></Button></div>}
        {others.length > 0 && <div className="mt-6"><h4 className="mb-2 text-[11px] leading-[18px] font-medium tracking-[1.2px] text-muted-foreground">{vehicle ? "DİĞER KAYITLI ARAÇLAR" : "KAYITLI ARAÇLAR"}</h4>
          <ul className="m-0 list-none p-0">{others.map(entry => <li key={entry.key} className="flex items-center gap-2 border-b border-[#f1f3f5]">
            <Button type="button" disabled={pending} onClick={() => switchTo(entry.key)} className={cn(storeButton({ intent: "ghost", size: "md" }), "-mx-2 flex-1 justify-between gap-3 px-2 text-left font-normal whitespace-normal [&>svg]:shrink-0")}><span>{entry.makeLabel} {entry.modelLabel}<small className="block text-xs text-muted-foreground">{[entry.year, entry.engine, entry.fuel].filter(Boolean).join(" · ")}</small></span><ChevronRight size={14} aria-hidden="true" /></Button>
            <Button type="button" variant="ghost" size="icon" disabled={pending} className={cn(storeButton({ intent: "ghost", size: "icon" }), "text-muted-foreground hover:text-destructive")} aria-label={`${entry.makeLabel} ${entry.modelLabel} aracını garajdan kaldır`} onClick={() => forget(entry.key)}><Trash2 size={15} /></Button>
          </li>)}</ul></div>}
        {!vehicle && !others.length && !garage && <p className="text-xs text-muted-foreground" role="status">Kayıtlı araçlar yükleniyor…</p>}
        {garage && !garage.signedIn && <p className="mt-[18px] mb-0 text-xs leading-5 text-muted-foreground">Araçların bu tarayıcıda saklanır (en çok 5). Giriş yaparsan hesabına kaydedilir ve her cihazda görünür.</p>}
      </TabsContent>
      {error && <p className="mx-5 mt-0 mb-5 rounded-[5px] bg-destructive-subtle p-3 text-[13px] leading-5 text-destructive-strong" role="alert">{error}</p>}
    </div>
    <div className="shrink-0 border-t border-border bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
      <Button nativeButton={false} render={<Link href={catalogPath} onClick={onClose} />}
        className={cn(storeButton({ intent: "outline", size: "md" }), "w-full")}>Araç seçmeden alışveriş yap</Button>
    </div>
  </Tabs>;
}
