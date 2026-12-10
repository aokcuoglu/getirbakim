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
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { clearCatalogVehicle, garageVehicles, removeGarageVehicle, selectCatalogVehicle, switchGarageVehicle, type ShownGarageEntry } from "@/app/(store)/garaj/actions";
import { minSearchLength, searchTooShort } from "@/modules/search/min-length";
import { splitPopularBrands, vehicleModelFamilies, vehicleModelYears, vehicleProductionDates, type CatalogVehicle, type ShownVehicle, type VehicleImage } from "@/modules/store/vehicle-catalog";
import { brandYears, collapseByFitGroups, splitCommercialFamilies, engineRowFuel, engineRows, familiesForYear, fitsModelYear, fuelLabel, maxFitTypes, nextQuestion, remainingTypes, type PickerAnswers, type PickerLevel } from "@/modules/store/vehicle-picker";
import type { GenerationPickNotes } from "@/modules/store/generation-pick";
import { oilCapacity } from "@/modules/store/vehicle-oil";
import { usePathname } from "next/navigation";
import { useVehicleCatalog } from "./use-vehicle-catalog";
import { catalogPath } from "@/modules/seo/paths";
import { storeButton } from "@/components/store-button";

type Tab = "search" | "garage";
const idleRequest = { loading: false, error: undefined, retry: () => undefined };

const summaryBox = "mb-[22px] overflow-hidden rounded-[5px] border border-border bg-white [&>div]:border-t [&>div]:border-border [&>div]:px-[18px] [&>div]:py-3.5 [&_strong]:block [&_strong]:text-base [&_strong]:leading-6 [&_strong]:font-semibold [&_p]:my-0.5 [&_p]:text-[13px] [&_p]:leading-5 [&_small]:block [&_small]:text-xs [&_small]:leading-5 [&_small]:text-muted-foreground";
// The four form fields (#1759): one native select each, so phones open their own picker.
const fieldSelect = "w-full [&>select]:h-12 [&>select]:rounded-[5px] [&>select]:bg-white [&>select]:pl-3.5 [&>select]:text-sm [&>select]:text-foreground";
const fieldLabel = "mb-1.5 block text-[13px] leading-5 font-medium";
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

/** The vehicle picker (#1759): a centred dialog on wide screens, full screen on phones. */
export function VehicleSheet({ open, vehicle, onClose, initialTab = "search", initialQuery, finalFocus, unitCategory, unitNotes, categorySlug }: { open: boolean; vehicle: ShownVehicle | null; onClose: () => void; initialTab?: Tab; initialQuery?: string; finalFocus?: RefObject<HTMLElement | null>; unitCategory?: string; unitNotes?: GenerationPickNotes; categorySlug?: string }) {
  const busyRef = useRef(false);
  const id = useId();
  return <Sheet open={open} onOpenChange={next => { if (!next && !busyRef.current) onClose(); }}>
    <SheetPortal>
      <SheetOverlay className="bg-[rgba(33,43,54,.5)] supports-backdrop-filter:backdrop-blur-none" />
      <SheetPrimitive.Popup finalFocus={finalFocus} aria-labelledby={`${id}-title`}
        className="fixed top-1/2 left-1/2 z-50 flex h-[min(760px,calc(100dvh-48px))] w-[560px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[8px] bg-white text-sm leading-5 text-foreground shadow-[0_16px_48px_#212b3633] outline-none transition-[opacity,scale] duration-[180ms] ease-out data-ending-style:scale-[.97] data-ending-style:opacity-0 data-starting-style:scale-[.97] data-starting-style:opacity-0 max-[600px]:inset-0 max-[600px]:h-dvh max-[600px]:max-h-dvh max-[600px]:w-full max-[600px]:max-w-full max-[600px]:translate-x-0 max-[600px]:translate-y-0 max-[600px]:rounded-none max-[600px]:px-[env(safe-area-inset-left)] motion-reduce:transition-none">
        <VehicleSheetBody id={id} vehicle={vehicle} initialTab={initialTab} initialQuery={initialQuery} unitCategory={unitCategory} unitNotes={unitNotes} categorySlug={categorySlug} onClose={onClose} busyRef={busyRef} />
      </SheetPrimitive.Popup>
    </SheetPortal>
  </Sheet>;
}

function VehicleSheetBody({ id, vehicle, onClose, initialTab, initialQuery, unitCategory, unitNotes, categorySlug, busyRef }: { id: string; vehicle: ShownVehicle | null; onClose: () => void; initialTab: Tab; initialQuery?: string; unitCategory?: string; unitNotes?: GenerationPickNotes; categorySlug?: string; busyRef: RefObject<boolean> }) {
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLHeadingElement>(null);
  const [tab, setTab] = useState<Tab>(initialTab);
  // The form: brand → model year → model family → engine row; later questions (kind, generation, body, version) follow.
  const [brandId, setBrandId] = useState("");
  const [chosenYear, setChosenYear] = useState(0);
  const [chosenFamily, setChosenFamily] = useState("");
  const [chosenEngine, setChosenEngine] = useState("");
  const [answers, setAnswers] = useState<{ level: PickerLevel; key: string }[]>([]);
  // The vehicle a search result named; a vehicle the form resolved is read from the catalog (chosenRequest).
  const [picked, setPicked] = useState<CatalogVehicle | null>(null);
  const [pickedYear, setPickedYear] = useState(0);
  const [showAll, setShowAll] = useState(false);
  // "Motorumu bilmiyorum" (#1756): the model-year listing links instead of an engine.
  const [unknownEngine, setUnknownEngine] = useState(false);
  // In a generation-pick category the engine field waits until the customer asks to save the exact vehicle (#1823).
  const [wantEngine, setWantEngine] = useState(false);
  const [query, setQuery] = useState(initialQuery ?? "");
  const [searchOffset, setSearchOffset] = useState(0);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [garage, setGarage] = useState<{ signedIn: boolean; vehicles: ShownGarageEntry[]; activeKey: string | null } | null>(null);
  const now = new Date().getFullYear();
  const brandsRequest = useVehicleCatalog("/api/vehicles");
  // The header's garage button passes no category: a category page's own address names it, and the server ignores a
  // category that is not a generation-pick one (#1823).
  const pathname = usePathname();
  const listingCategory = categorySlug ?? unitCategory ?? /^\/kategori\/([a-z0-9-]+)/.exec(pathname ?? "")?.[1];
  const modelsRequest = useVehicleCatalog(brandId ? `/api/vehicles?brandId=${encodeURIComponent(brandId)}${unitCategory || listingCategory ? `&category=${encodeURIComponent(unitCategory ?? listingCategory ?? "")}` : ""}` : null);
  const notes = unitNotes ?? modelsRequest.data?.unitNotes;
  const models = modelsRequest.data?.models;
  const years = useMemo(() => brandYears(models ?? [], now), [models, now]);
  // A field with a single option needs no choice: it reads as chosen.
  const year = chosenYear || (years.length === 1 ? years[0] : 0);
  const families = useMemo(() => vehicleModelFamilies(models ?? []), [models]);
  const yearFamilies = useMemo(() => year ? familiesForYear(families, year, now) : [], [families, year, now]);
  const familyGroups = useMemo(() => splitCommercialFamilies(yearFamilies), [yearFamilies]);
  const familyKey = yearFamilies.some(f => f.key === chosenFamily) ? chosenFamily : yearFamilies.length === 1 ? yearFamilies[0].key : "";
  const familyRequest = useVehicleCatalog(brandId && familyKey ? `/api/vehicles?brandId=${encodeURIComponent(brandId)}&family=${encodeURIComponent(familyKey)}` : null);
  const types = familyRequest.data?.family?.types;
  const series = familyRequest.data?.family?.series;
  const engines = useMemo(() => types && year ? engineRows(types.filter(type => fitsModelYear(type, year, now))) : [], [types, year, now]);
  const engineKey = engines.some(row => row.key === chosenEngine) ? chosenEngine : engines.length === 1 ? engines[0].key : "";
  const engine = engines.find(row => row.key === engineKey);
  const engineFuels = useMemo(() => [...new Set(engines.map(row => engineRowFuel(row.key)))], [engines]);
  const answerMap = useMemo(() => ({ ...(engineKey && { fuel: engineRowFuel(engineKey), engine: engineKey }), ...Object.fromEntries(answers.map(answer => [answer.level, answer.key])) }) as PickerAnswers, [engineKey, answers]);
  const tooShort = searchTooShort(query);
  const searchRequest = useVehicleCatalog(query.trim() && !tooShort ? `/api/vehicles?q=${encodeURIComponent(query.trim())}&offset=${searchOffset}` : null, 250);
  // The saved vehicle only carries ids; its series photograph is looked up when the garage tab shows it.
  const savedRequest = useVehicleCatalog(tab === "garage" && vehicle?.vehicleId ? `/api/vehicles?vehicleId=${encodeURIComponent(vehicle.vehicleId)}` : null);
  const savedVehicle = savedRequest.data?.vehicles?.[0];
  const savedImage = savedVehicle?.image;
  const savedOil = savedVehicle?.oil;
  const savedSpecs = savedVehicle ? vehicleSpecRows(savedVehicle) : [];
  const brandGroups = useMemo(() => splitPopularBrands(brandsRequest.data?.brands ?? []), [brandsRequest.data]);
  // The generation-pick categories (#1702, #1705): the generation units that list products and have a type for the model
  // year, linked as an alternative to choosing the engine.
  const yearModelIds = new Set((types ?? []).filter(type => fitsModelYear(type, year, now)).map(type => type.modelId));
  const yearUnits = modelsRequest.data?.units?.filter(u => u.modelIds.some(modelId => yearModelIds.has(modelId))) ?? [];
  // The generation decides these categories' products (their fits are not engine-bound): ask it before the engine (#1823).
  const generationFirst = !engineKey && yearUnits.length > 0 && !wantEngine;
  const yearRequest = useVehicleCatalog(unknownEngine && brandId && familyKey && year ? `/api/vehicles?brandId=${encodeURIComponent(brandId)}&family=${encodeURIComponent(familyKey)}&yearListing=${year}${listingCategory ? `&category=${encodeURIComponent(listingCategory)}` : ""}` : null);
  const yearLinks = yearRequest.data?.yearUnits ?? [];
  const searchResults = searchRequest.data?.vehicles ?? [];
  const searchTotal = searchRequest.data?.total ?? 0;

  // The next question after the engine, or the one type left. When the category cannot tell the remaining types apart
  // (they fit the same products), the server groups them and one type per group stands for the group (#1741).
  const asked = engineKey && types && series ? nextQuestion(types, series, answerMap, year, now) : null;
  const askedMore = asked !== null && "level" in asked;
  const stage = useMemo(() => types && series && engineKey ? remainingTypes(types, series, { fuel: engineRowFuel(engineKey), engine: engineKey }, year, now) : [], [types, series, engineKey, year, now]);
  const collapsible = Boolean(categorySlug) && !showAll && askedMore && stage.length > 1 && stage.length <= maxFitTypes;
  const fitRequest = useVehicleCatalog(collapsible ? `/api/vehicles?fitGroups=${stage.map(type => type.id).join(",")}&category=${encodeURIComponent(categorySlug ?? "")}` : null);
  const fitGroups = collapsible ? fitRequest.data?.fitGroups : undefined;
  const fitLoading = collapsible && fitRequest.loading;
  const pool = useMemo(() => {
    if (!types || !series || !fitGroups) return types;
    const kept = new Set(collapseByFitGroups(stage, fitGroups, series, year).map(type => type.id)), staged = new Set(stage.map(type => type.id));
    return types.filter(type => !staged.has(type.id) || kept.has(type.id));
  }, [types, series, fitGroups, stage, year]);
  const question = fitGroups && pool && series ? nextQuestion(pool, series, answerMap, year, now) : asked;
  const pendingQuestion = !fitLoading && question && "level" in question ? question : null;
  const resolvedTypeId = !fitLoading && question && "typeId" in question ? question.typeId : null;
  const skipped = Boolean(fitGroups && resolvedTypeId && asked && "level" in asked);
  const chosenRequest = useVehicleCatalog(resolvedTypeId && !picked ? `/api/vehicles?vehicleId=${encodeURIComponent(resolvedTypeId)}` : null);
  const selected = picked ?? (resolvedTypeId ? chosenRequest.data?.vehicles?.[0] ?? null : null);
  const savedYear = picked ? pickedYear : year;
  const seriesImages = new Map<string, VehicleImage | undefined>((models ?? []).map(m => [m.id, m.image]));
  // The request whose loading or failure the form shows: the deepest one the current choices wait for.
  const activeRequest = query.trim() ? searchRequest : picked ? idleRequest : !brandId ? brandsRequest : !familyKey ? modelsRequest
    : resolvedTypeId ? chosenRequest : familyRequest;
  // What below the form changed: a new question or the resolved vehicle takes focus, so it is read out.
  const resultKey = picked ? `picked:${picked.id}` : pendingQuestion ? `q:${pendingQuestion.level}:${answers.length}` : selected ? `v:${selected.id}` : "";

  useEffect(() => { busyRef.current = pending; }, [busyRef, pending]);
  // Only a choice of the customer changes the result, so focus follows it (and scrolls it into view on a phone).
  // The question or vehicle is brought to the top of the scroll area so its options and the save button show.
  useEffect(() => {
    const target = result.current, scroller = content.current;
    if (!resultKey || !target) return;
    target.focus({ preventScroll: true });
    if (scroller) scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [resultKey]);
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

  // Each field starts the ones after it over; a model year keeps the model when that model was built in the new year.
  function clearQuestions() { setAnswers([]); setShowAll(false); setPicked(null); setError(""); setUnknownEngine(false); }
  function chooseBrand(value: string) { setBrandId(value); setChosenYear(0); setChosenFamily(""); setChosenEngine(""); setWantEngine(false); clearQuestions(); }
  function chooseYear(value: number) { setChosenYear(value); setChosenEngine(""); setWantEngine(false); clearQuestions(); }
  function chooseFamily(value: string) { setChosenFamily(value); setChosenEngine(""); setWantEngine(false); clearQuestions(); }
  function chooseEngine(value: string) { setChosenEngine(value); clearQuestions(); }
  function startOver() { chooseBrand(""); setQuery(""); setSearchOffset(0); }
  function pick(v: CatalogVehicle) { setPicked(v); setPickedYear(v.to); setQuery(""); setSearchOffset(0); setError(""); }
  function answer(level: PickerLevel, key: string) { setAnswers(list => [...list, { level, key }]); }
  function save() {
    if (!selected) return;
    startTransition(async () => {
      try { const result = await selectCatalogVehicle(selected.id, savedYear); if (result.error) setError(result.error); else onClose(); }
      catch { setError("Araç kaydedilemedi. Lütfen tekrar dene."); }
    });
  }
  function remove() {
    startTransition(async () => {
      try { await clearCatalogVehicle(); setTab("search"); startOver(); }
      catch { setError("Araç kaldırılamadı. Lütfen tekrar dene."); }
    });
  }
  function rows(items: { key: string; label: string; action?: () => void; href?: string; detail?: string; image?: VehicleImage; picture?: boolean }[]) {
    const detailed = items.some(item => item.detail);
    const pictured = items.some(item => item.picture);
    const rowClass = cn(storeButton({ intent: "ghost", size: "md" }), "-mx-2 w-full justify-between gap-3 px-2 text-left font-normal whitespace-normal [&>svg]:shrink-0", pictured && "max-[600px]:flex-wrap");
    return <ul className="m-0 list-none p-0">{items.map(({ key, label, action, href, detail, image }) => {
      const content = <>{pictured && <span className="block w-28 shrink-0 max-[600px]:w-full"><VehicleHeroImage image={image} thumbnail alt="" /></span>}<span className="min-w-0 flex-1">{label}{detail && <small className="mt-[3px] block text-xs leading-[18px] text-muted-foreground">{detail}</small>}</span><ChevronRight size={14} aria-hidden="true" /></>;
      return <li key={key} className={detailed ? "border-b border-border" : undefined}>
        {href ? <Button nativeButton={false} render={<Link href={href} onClick={onClose} />} className={rowClass}>{content}</Button>
          : <Button type="button" onClick={action} className={rowClass}>{content}</Button>}
      </li>;
    })}</ul>;
  }
  const stepHeading = "m-0 text-base leading-6 font-semibold outline-none";
  const loadingNote = <p className="mt-0 mb-3 text-xs text-muted-foreground" role="status">Araç verileri yükleniyor…</p>;
  const placeholder = (ready: boolean, loading: boolean, text: string) => loading ? "Yükleniyor…" : ready ? text : "Önce üstteki alanı seç";

  return <Tabs value={tab} onValueChange={value => { setTab(value as Tab); setError(""); }} className="flex min-h-0 flex-1 flex-col gap-0">
    <div style={{backgroundImage:`linear-gradient(90deg,rgba(20,25,33,.8),rgba(20,25,33,.4)),url(${heroCar.src})`}} className="relative shrink-0 bg-cover bg-[center_55%] px-5 text-white pt-[max(20px,env(safe-area-inset-top))]">
      <SheetTitle id={`${id}-title`} className="mt-0 mr-12 mb-4 text-xl leading-7 font-semibold text-white">Araç seçimi</SheetTitle>
      <SheetClose aria-label="Araç seçimini kapat" disabled={pending} className="absolute top-[max(8px,env(safe-area-inset-top))] right-2 grid size-11 min-h-11 place-items-center rounded-[4px] border-0 bg-white/15 p-0 text-white hover:bg-white/25 disabled:bg-white/15 disabled:text-white"><X size={18} /></SheetClose>
      <TabsList aria-label="Araç seçimi sekmeleri" className="h-auto! gap-6 rounded-none bg-transparent p-0">
        {([["search", "Araç seç"], ["garage", "Garajım"]] as const).map(([value, label]) => <TabsTrigger key={value} value={value}
          className="h-auto! min-h-11 flex-none rounded-none border-0 border-b-2 border-transparent bg-transparent px-0 pt-0 pb-2.5 text-sm font-normal text-white/70 after:hidden hover:bg-transparent hover:text-white focus-visible:ring-white/60 data-active:border-white data-active:bg-transparent data-active:text-white data-active:shadow-none">{label}</TabsTrigger>)}
      </TabsList>
    </div>
    <div ref={content} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
      <TabsContent value="search">
        <div className="p-5" aria-busy={fitLoading || undefined}>
          {picked ? <div>
            <div className="mb-[18px] flex items-center gap-3">
              <Button type="button" aria-label="Forma dön" onClick={() => setPicked(null)} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-ml-2.5")}><ArrowLeft size={18} className="size-[18px]" /></Button>
              <h3 ref={result} tabIndex={-1} className={stepHeading}>Aracını onayla</h3>
            </div>
            <div className={summaryBox}><VehicleHeroImage image={picked.image} alt={`${picked.makeLabel} ${picked.modelLabel}`} /><div className="min-w-0"><strong>{picked.makeLabel} {picked.modelLabel}</strong><p>{vehicleProductionDates(picked.dateFrom, picked.dateTo)}</p><small>{picked.engine} · {picked.fuel}<br />{picked.power}{picked.cc ? ` · ${picked.cc} cm³` : ""}</small></div></div>
            <label className={fieldLabel} htmlFor={`${id}-picked-year`}>Model yılı</label>
            <NativeSelect id={`${id}-picked-year`} value={pickedYear} onChange={event => setPickedYear(Number(event.target.value))} className={cn(fieldSelect, "mb-5")}>
              {vehicleModelYears(picked).map(value => <NativeSelectOption key={value} value={value}>{value}</NativeSelectOption>)}
            </NativeSelect>
            <Button className={cn(storeButton({ intent: "primary", size: "lg" }), "mt-2 w-full gap-2.5")} type="button" disabled={pending} onClick={save}><Check size={18} />{pending ? "Kaydediliyor…" : "Aracımı seç"}</Button>
            <p className="mt-[18px] mb-0 text-xs leading-5 text-muted-foreground">Parça uyumluluğunu OEM kodu ve araç özellikleriyle ayrıca kontrol et.</p>
          </div> : <>
          <label className="mb-6 flex h-[46px] items-center gap-3 rounded-[5px] border border-input px-3 text-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand [&>svg]:shrink-0">
            <Search size={19} aria-hidden="true" />
            <input aria-label="Marka, model veya motor ara" placeholder="Hızlı ara: ör. Clio 1.5 dCi" value={query} maxLength={120} onChange={event => { setQuery(event.target.value); setSearchOffset(0); }}
              className="h-11 w-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-sm text-foreground outline-none placeholder:text-sm placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none" />
            {query && <Button type="button" aria-label="Aramayı temizle" onClick={() => { setQuery(""); setSearchOffset(0); }} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-mr-2.5 shrink-0 text-muted-foreground")}><X size={16} /></Button>}
          </label>
          {query.trim() ? <>
            <h3 ref={heading} tabIndex={-1} className={cn(stepHeading, "mb-3")}>Arama sonuçları</h3>
            {tooShort ? <p className="mt-0 mb-3 text-xs text-muted-foreground" role="status">Aramak için en az {minSearchLength} harf veya rakam yaz.</p>
              : searchRequest.loading ? loadingNote
              : searchRequest.error ? <div className={emptyBox}><p role="alert">{searchRequest.error}</p><Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "mt-3 w-full")} onClick={searchRequest.retry}>Tekrar dene</Button></div>
              : <>
                <p className="mt-0 mb-3 text-xs text-muted-foreground">{searchTotal} araç seçeneği{searchTotal > 60 && ` · ${searchOffset + 1}–${Math.min(searchOffset + 60, searchTotal)} gösteriliyor`}</p>
                {searchRequest.data?.correctedQuery && <p className="mt-0 mb-3 text-xs text-muted-foreground" role="status">“{query.trim()}” bulunamadı, “{searchRequest.data.correctedQuery}” için sonuçlar gösteriliyor.</p>}
                {searchResults.length ? rows(searchResults.map(v => ({ key: v.id, label: `${v.makeLabel} ${v.modelLabel}`, action: () => pick(v), detail: `${v.engine} · ${v.fuel} · ${v.power} · ${vehicleProductionDates(v.dateFrom, v.dateTo)}` })))
                  : <div className={emptyBox}><Search size={28} /><p>Aradığın araç bulunamadı.</p><small>Başka bir marka, model veya motor dene.</small></div>}
                {searchTotal > 60 && <div className="mt-4 flex gap-3">
                  <Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "w-full")} disabled={searchOffset === 0} onClick={() => { setSearchOffset(value => Math.max(0, value - 60)); content.current?.scrollTo(0, 0); }}>Önceki</Button>
                  <Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "w-full")} disabled={searchOffset + 60 >= searchTotal} onClick={() => { setSearchOffset(value => value + 60); content.current?.scrollTo(0, 0); }}>Sonraki</Button>
                </div>}
              </>}
          </> : <>
            <h3 ref={heading} tabIndex={-1} className={cn(stepHeading, "mb-1")}>Aracını seç</h3>
            <p className="mt-0 mb-5 text-xs leading-5 text-muted-foreground">Bilgiler ruhsatında yazar: Model yılı, Silindir hacmi ve Motor gücü (kW).</p>
            <div className="grid gap-4 min-[601px]:grid-cols-2">
              <div>
                <label className={fieldLabel} htmlFor={`${id}-brand`}>Marka</label>
                <NativeSelect id={`${id}-brand`} value={brandId} disabled={brandsRequest.loading} onChange={event => chooseBrand(event.target.value)} className={fieldSelect}>
                  <NativeSelectOption value="" disabled>{brandsRequest.loading ? "Yükleniyor…" : "Marka seç"}</NativeSelectOption>
                  {brandGroups.popular.length > 0 && <NativeSelectOptGroup label="Popüler markalar">{brandGroups.popular.map(b => <NativeSelectOption key={b.id} value={b.id}>{b.label ?? b.name}</NativeSelectOption>)}</NativeSelectOptGroup>}
                  <NativeSelectOptGroup label="Tüm markalar">{brandGroups.others.map(b => <NativeSelectOption key={b.id} value={b.id}>{b.label ?? b.name}</NativeSelectOption>)}</NativeSelectOptGroup>
                </NativeSelect>
              </div>
              <div>
                <label className={fieldLabel} htmlFor={`${id}-year`}>Model yılı</label>
                <NativeSelect id={`${id}-year`} value={year || ""} disabled={!years.length} onChange={event => chooseYear(Number(event.target.value))} className={fieldSelect}>
                  <NativeSelectOption value="" disabled>{placeholder(Boolean(brandId), modelsRequest.loading, "Yıl seç")}</NativeSelectOption>
                  {years.map(value => <NativeSelectOption key={value} value={value}>{value}</NativeSelectOption>)}
                </NativeSelect>
              </div>
              <div className="min-[601px]:col-span-2">
                <label className={fieldLabel} htmlFor={`${id}-model`}>Model</label>
                <NativeSelect id={`${id}-model`} value={familyKey} disabled={!yearFamilies.length} onChange={event => chooseFamily(event.target.value)} className={fieldSelect}>
                  <NativeSelectOption value="" disabled>{placeholder(year > 0, false, "Model seç")}</NativeSelectOption>
                  {familyGroups.commercial.length && familyGroups.passenger.length ? <>
                    <NativeSelectOptGroup label="Otomobiller">{familyGroups.passenger.map(f => <NativeSelectOption key={f.key} value={f.key}>{f.label}</NativeSelectOption>)}</NativeSelectOptGroup>
                    <NativeSelectOptGroup label="Ticari araçlar">{familyGroups.commercial.map(f => <NativeSelectOption key={f.key} value={f.key}>{f.label}</NativeSelectOption>)}</NativeSelectOptGroup>
                  </> : yearFamilies.map(f => <NativeSelectOption key={f.key} value={f.key}>{f.label}</NativeSelectOption>)}
                </NativeSelect>
              </div>
              {!generationFirst && <div className="min-[601px]:col-span-2">
                <label className={fieldLabel} htmlFor={`${id}-engine`}>Motor <span className="font-normal text-muted-foreground">(silindir hacmi · güç)</span></label>
                <NativeSelect id={`${id}-engine`} value={engineKey} disabled={!engines.length} onChange={event => chooseEngine(event.target.value)} aria-describedby={engine?.detail ? `${id}-engine-detail` : undefined} className={fieldSelect}>
                  <NativeSelectOption value="" disabled>{placeholder(Boolean(familyKey), familyRequest.loading, "Motor seç")}</NativeSelectOption>
                  {engineFuels.length > 1 ? engineFuels.map(fuel => <NativeSelectOptGroup key={fuel} label={fuelLabel(fuel)}>
                    {engines.filter(row => engineRowFuel(row.key) === fuel).map(row => <NativeSelectOption key={row.key} value={row.key}>{row.label}</NativeSelectOption>)}
                  </NativeSelectOptGroup>) : engines.map(row => <NativeSelectOption key={row.key} value={row.key}>{row.label}</NativeSelectOption>)}
                </NativeSelect>
                {engine?.detail && <p id={`${id}-engine-detail`} className="mt-1.5 mb-0 text-xs leading-5 text-muted-foreground">{engine.detail}</p>}
              </div>}
            </div>
            <div className="mt-6" aria-live="polite">
              {activeRequest.loading || fitLoading ? loadingNote
                : activeRequest.error ? <div className={emptyBox}><p role="alert">{activeRequest.error}</p><Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "mt-3 w-full")} onClick={activeRequest.retry}>Tekrar dene</Button></div>
                : <>
                  {year > 0 && models && !yearFamilies.length && <div className={emptyBox}><CarFront size={28} /><p>Bu markanın {year} model yılı için aracı yok.</p><small>Başka bir model yılı seç.</small></div>}
                  {familyKey && types && !engines.length && <div className={emptyBox}><CarFront size={28} /><p>Bu model için {year} model yılında motor bulunamadı.</p><small>Başka bir model yılı dene.</small></div>}
                  {!engineKey && engines.length > 1 && !yearUnits.length && <div className="border-t border-border pt-5">
                    {!unknownEngine ? <>
                      <p className="mt-0 mb-3 text-xs leading-5 text-muted-foreground">Ruhsatında silindir hacmini ve motor gücünü bulamadın mı? {year} model yılının parçalarını hangi motora uyduklarıyla birlikte listeleyebiliriz.</p>
                      <Button type="button" onClick={() => setUnknownEngine(true)} className={cn(storeButton({ intent: "outline", size: "lg" }), "w-full")}>Motorumu bilmiyorum</Button>
                    </> : yearRequest.loading ? loadingNote
                      : yearRequest.error ? <div className={emptyBox}><p role="alert">{yearRequest.error}</p><Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "mt-3 w-full")} onClick={yearRequest.retry}>Tekrar dene</Button></div>
                      : yearLinks.length ? <>
                        <h4 className="mt-0 mb-2 text-sm leading-5 font-semibold">Motorumu bilmiyorum</h4>
                        <p className="mt-0 mb-3 text-xs leading-5 text-muted-foreground">{yearLinks.length > 1 ? "Bu model yılında birden çok kasa var; aracınınkini seç. " : ""}Listede her ürünün hangi motora uyduğu yazar.</p>
                        {rows(yearLinks.map(u => ({ key: u.slug, label: `${u.label} · ${year} model yılı`, href: u.href, detail: u.years ?? undefined })))}
                      </>
                      : <div className={emptyBox}><CarFront size={28} /><p>Bu model yılı için listelenecek ürün bulunamadı.</p><small>Motorunu seçerek tekrar dene.</small></div>}
                  </div>}
                  {!engineKey && yearUnits.length > 0 && <div className="border-t border-border pt-5">
                    <h4 className="mt-0 mb-2 text-sm leading-5 font-semibold">Nesil seç</h4>
                    {notes?.lead && <p className="mt-0 mb-3 text-xs leading-5 text-muted-foreground">{notes.lead}</p>}
                    {rows(yearUnits.map(u => ({ key: u.slug, label: u.label, href: u.href, detail: [u.years, u.modelIds.length > 1 && `${u.modelIds.length} gövde tipi`].filter(Boolean).join(" · ") })))}
                    {notes?.caution && <p className="mt-3 mb-0 text-xs leading-5 text-muted-foreground">{notes.caution}</p>}
                    {generationFirst ? <Button type="button" className={cn(storeButton({ intent: "link", size: "md" }), "mt-2 flex w-fit px-0 text-left whitespace-normal")} onClick={() => setWantEngine(true)}>Motorumu seçip aracımı garaja kaydet</Button>
                      : <p className="mt-3 mb-0 text-xs leading-5 text-muted-foreground">Aracını garajına kaydetmek için yukarıdan motorunu seç.</p>}
                  </div>}
                  {pendingQuestion && <div className="border-t border-border pt-5">
                    <div className="mb-2 flex items-center gap-3">
                      {answers.length > 0 && <Button type="button" aria-label="Önceki soruya dön" onClick={() => { setAnswers(list => list.slice(0, -1)); setShowAll(false); }} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-ml-2.5")}><ArrowLeft size={18} className="size-[18px]" /></Button>}
                      <h3 ref={result} tabIndex={-1} className={stepHeading}>{pendingQuestion.title}</h3>
                    </div>
                    {pendingQuestion.hint && <p className="mt-0 mb-3 text-xs leading-5 text-muted-foreground">{pendingQuestion.hint}</p>}
                    {rows(pendingQuestion.options.map(option => ({ key: option.key, label: option.label, detail: option.detail, picture: pendingQuestion.options.some(item => item.seriesId), ...(option.seriesId && { image: seriesImages.get(option.seriesId) }), action: () => answer(pendingQuestion.level, option.key) })))}
                  </div>}
                  {resolvedTypeId && selected && <div className="border-t border-border pt-5">
                    <div className="mb-3 flex items-center gap-3">
                      {answers.length > 0 && <Button type="button" aria-label="Önceki soruya dön" onClick={() => { setAnswers(list => list.slice(0, -1)); setShowAll(false); }} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-ml-2.5")}><ArrowLeft size={18} className="size-[18px]" /></Button>}
                      <h3 ref={result} tabIndex={-1} className={stepHeading}>Aracın</h3>
                    </div>
                    <div className={summaryBox}><VehicleHeroImage image={selected.image} alt={`${selected.makeLabel} ${selected.modelLabel}`} /><div className="min-w-0"><strong>{selected.makeLabel} {selected.modelLabel}</strong><p>Model yılı {year} · {vehicleProductionDates(selected.dateFrom, selected.dateTo)}</p><small>{selected.engine} · {selected.fuel}<br />{selected.power}{selected.cc ? ` · ${selected.cc} cm³` : ""}</small></div></div>
                    <Button className={cn(storeButton({ intent: "primary", size: "lg" }), "w-full gap-2.5")} type="button" disabled={pending} onClick={save}><Check size={18} />{pending ? "Kaydediliyor…" : "Aracımı seç"}</Button>
                    {skipped && <><p className="mt-[18px] mb-0 text-xs leading-5 text-muted-foreground">Bu kategoride bu seçim ürünleri değiştirmediği için kasa veya nesil sormadık; gösterilen araç örnektir.</p>
                      <Button type="button" className={cn(storeButton({ intent: "link", size: "md" }), "flex w-fit px-0 text-left whitespace-normal")} onClick={() => setShowAll(true)}>Kasa ve nesli kendim seçeyim</Button></>}
                    <p className="mt-[18px] mb-0 text-xs leading-5 text-muted-foreground">Parça uyumluluğunu OEM kodu ve araç özellikleriyle ayrıca kontrol et.</p>
                  </div>}
                </>}
            </div>
          </>}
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
          <Button className={cn(storeButton({ intent: "outline", size: "lg" }), "mt-3 w-full")} type="button" disabled={pending} onClick={() => { setTab("search"); startOver(); }}>Başka araç seç</Button>
          <Button className={cn(storeButton({ intent: "ghost", size: "md" }), "mx-auto mt-4 flex w-fit text-muted-foreground hover:text-destructive")} type="button" disabled={pending} onClick={remove}><Trash2 size={15} />{pending ? "Kaldırılıyor…" : "Aracı garajımdan kaldır"}</Button>
        </> : garage && !others.length && <div className={emptyBox}><CarFront size={52} strokeWidth={1.3} /><p>Aracın her zaman elinin altında olsun.</p><small>Marka ve model seçerek aracını garajına ekle.</small><Button className={cn(storeButton({ intent: "primary", size: "lg" }), "mt-4 w-full gap-2.5")} type="button" onClick={() => { setTab("search"); startOver(); }}>Araç seç <ChevronRight size={16} /></Button></div>}
        {others.length > 0 && <div className="mt-6"><h4 className="mb-2 text-[11px] leading-[18px] font-medium tracking-[1.2px] text-muted-foreground">{vehicle ? "DİĞER KAYITLI ARAÇLAR" : "KAYITLI ARAÇLAR"}</h4>
          <ul className="m-0 list-none p-0">{others.map(entry => <li key={entry.key} className="flex items-center gap-2 border-b border-border">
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
