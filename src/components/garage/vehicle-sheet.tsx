"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { ArrowLeft, CarFront, Check, ChevronRight, LoaderCircle, Search, Trash2, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { VehicleHeroImage } from "./vehicle-image";
import { Sheet, SheetClose, SheetTitle } from "@/components/ui/sheet";
import { DialogOverlay as SheetOverlay, DialogPortal as SheetPortal } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { clearCatalogVehicle, garageVehicles, removeGarageVehicle, selectCatalogVehicle, selectFamilyVehicle, switchGarageVehicle, type ShownGarageEntry } from "@/app/(store)/garaj/actions";
import { minSearchLength, searchTooShort } from "@/modules/search/min-length";
import { splitPopularBrands, vehicleModelFamilies, vehicleModelYears, vehicleProductionDates, type CatalogVehicle, type ShownVehicle, type VehicleBrand, type VehicleImage } from "@/modules/store/vehicle-catalog";
import { brandYears, collapseByFitGroups, maxFitTypes, remainingTypes, splitCommercialFamilies, engineRowFuel, engineRows, familiesForYear, fitsModelYear, fuelLabel, nextQuestion, type PickerAnswers, type PickerLevel } from "@/modules/store/vehicle-picker";
import type { GenerationPickNotes } from "@/modules/store/generation-pick";
import { oilCapacity } from "@/modules/store/vehicle-oil";
import { useVehicleCatalog } from "./use-vehicle-catalog";
import { catalogPath, listingPathParts } from "@/modules/seo/paths";
import { storeButton } from "@/components/store-button";
import { storePickerPopup } from "@/components/store-dialog-classes";

type Tab = "search" | "garage";
/** The modal's pages: each choice slides the next one in; the back button slides the previous one back. */
type Step = "home" | "brand" | "year" | "model" | "engine" | "detail" | "picked" | "garage";

const summaryBox = "mb-[22px] overflow-hidden rounded-[12px] border border-border bg-white [&>div]:border-t [&>div]:border-border [&>div]:px-[18px] [&>div]:py-3.5 [&_strong]:block [&_strong]:text-base [&_strong]:leading-6 [&_strong]:font-semibold [&_p]:my-0.5 [&_p]:text-[13px] [&_p]:leading-5 [&_small]:block [&_small]:text-xs [&_small]:leading-5 [&_small]:text-muted-foreground";
const emptyBox = "py-9 text-center text-muted-foreground [&>svg]:mx-auto [&>svg]:mb-4 [&>p]:mt-0 [&>p]:mb-2 [&>p]:text-sm [&>p]:leading-[22px] [&>p]:text-foreground [&>small]:text-xs [&>small]:leading-5";
// Brand and model tiles: rich selectable cards (a picture above a label), not chips, so they are plain buttons.
const tileClass = "flex min-h-11 w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-0 bg-muted/60 text-center transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const stepHeading = "m-0 text-lg leading-7 font-semibold outline-none";
const stepLead = "mt-1 mb-5 text-[13px] leading-5 text-muted-foreground";
const zoomedPicture = "block overflow-hidden rounded-xl [&>span]:px-0 [&_img]:scale-[1.15] [&_img]:transition-transform";
const groupLabel = "mt-5 mb-2 text-[11px] leading-[18px] font-semibold tracking-[1.2px] text-muted-foreground uppercase first:mt-0";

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

/** A make's logo in a fixed square, or its initial when the catalog has no logo for it. */
function BrandMark({ brand, size = "md" }: { brand: VehicleBrand; size?: "md" | "lg" }) {
  const box = size === "lg" ? "size-12" : "size-10 rounded-full bg-muted";
  return <span className={cn("grid shrink-0 place-items-center", box)} aria-hidden="true">
    {brand.logo
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={brand.logo.src} width={brand.logo.width} height={brand.logo.height} alt="" loading="lazy" className={cn("h-auto w-auto object-contain", size === "lg" ? "max-h-10 max-w-12" : "max-h-6 max-w-7")} />
      : <span className="text-base font-semibold text-muted-foreground">{(brand.label ?? brand.name).charAt(0)}</span>}
  </span>;
}

/** The vehicle picker: a centred modal on wide screens, full screen on phones; its pages slide inside it. */
/** Where an engine-first picker starts: the saved vehicle's brand, model family and year, so only the engine is left to choose. */
export type EngineStart = { brandId: string; familyKey: string; year: number };

export function VehicleSheet({ open, vehicle, onClose, initialTab = "search", initialQuery, finalFocus, unitCategory, unitNotes, categorySlug, requireEngine = false, engineStart }: { requireEngine?: boolean; engineStart?: EngineStart; open: boolean; vehicle: ShownVehicle | null; onClose: () => void; initialTab?: Tab; initialQuery?: string; finalFocus?: RefObject<HTMLElement | null>; unitCategory?: string; unitNotes?: GenerationPickNotes; categorySlug?: string }) {
  const busyRef = useRef(false);
  const id = useId();
  return <Sheet open={open} onOpenChange={next => { if (!next && !busyRef.current) onClose(); }}>
    <SheetPortal>
      <SheetOverlay className="bg-[rgba(33,43,54,.5)] supports-backdrop-filter:backdrop-blur-none" />
      <SheetPrimitive.Popup finalFocus={finalFocus} aria-labelledby={`${id}-title`}
        className={storePickerPopup}>
        <VehicleSheetBody id={id} vehicle={vehicle} initialTab={initialTab} initialQuery={initialQuery} unitCategory={unitCategory} unitNotes={unitNotes} categorySlug={categorySlug} requireEngine={requireEngine} engineStart={engineStart} onClose={onClose} busyRef={busyRef} />
      </SheetPrimitive.Popup>
    </SheetPortal>
  </Sheet>;
}

function VehicleSheetBody({ id, vehicle, onClose, initialTab, initialQuery, unitCategory, unitNotes, categorySlug, busyRef, requireEngine, engineStart }: { requireEngine: boolean; engineStart?: EngineStart; id: string; vehicle: ShownVehicle | null; onClose: () => void; initialTab: Tab; initialQuery?: string; unitCategory?: string; unitNotes?: GenerationPickNotes; categorySlug?: string; busyRef: RefObject<boolean> }) {
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The pages walked so far; the last one shows. `forward` picks the side the page slides in from.
  const [trail, setTrail] = useState<Step[]>(engineStart ? ["home", "brand", "year", "model", "engine"] : [initialTab === "garage" ? "garage" : "home"]);
  const [forward, setForward] = useState(true);
  const step = trail[trail.length - 1];
  const [brandId, setBrandId] = useState(engineStart?.brandId ?? "");
  const [brandFilter, setBrandFilter] = useState("");
  const [year, setYear] = useState(engineStart?.year ?? 0);
  const [familyKey, setFamilyKey] = useState(engineStart?.familyKey ?? "");
  const [engineKey, setEngineKey] = useState("");
  const [answers, setAnswers] = useState<{ level: PickerLevel; key: string }[]>([]);
  const [picked, setPicked] = useState<CatalogVehicle | null>(null);
  const [pickedYear, setPickedYear] = useState(0);
  // Category pages (#1702, #1741, #1823): "Motorumu bilmiyorum" lists the year's generation pages, the generation can be asked before the engine,
  // and "Kasa ve nesli kendim seçeyim" turns the category's grouping of look-alike types off.
  const [unknownEngine, setUnknownEngine] = useState(false);
  const [wantEngine, setWantEngine] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState(initialQuery ?? "");
  const [searchOffset, setSearchOffset] = useState(0);
  const [error, setError] = useState("");
  // The vehicle being removed ("active" or a garage key) and the note shown once it is gone.
  const [removing, setRemoving] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  // Once removed, the active vehicle leaves the modal at once, before the refreshed page drops it too.
  const [removedActive, setRemovedActive] = useState(false);
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [garage, setGarage] = useState<{ signedIn: boolean; vehicles: ShownGarageEntry[]; activeKey: string | null } | null>(null);
  const now = new Date().getFullYear();

  const brandsRequest = useVehicleCatalog("/api/vehicles");
  const brands = useMemo(() => brandsRequest.data?.brands ?? [], [brandsRequest.data]);
  const brand = brands.find(item => item.id === brandId);
  const brandGroups = useMemo(() => splitPopularBrands(brands), [brands]);
  const filteredBrands = useMemo(() => {
    const needle = brandFilter.trim().toLocaleLowerCase("tr");
    return needle ? brands.filter(item => (item.label ?? item.name).toLocaleLowerCase("tr").includes(needle)) : null;
  }, [brands, brandFilter]);
  // The header's garage button passes no category: a category page's own address names it, and the server ignores a
  // category that is not a generation-pick one (#1823).
  const pathname = usePathname();
  const listingCategory = categorySlug ?? unitCategory ?? listingPathParts(pathname ?? "")?.category;
  const modelsRequest = useVehicleCatalog(brandId ? `/api/vehicles?brandId=${encodeURIComponent(brandId)}${unitCategory || listingCategory ? `&category=${encodeURIComponent(unitCategory ?? listingCategory ?? "")}` : ""}` : null);
  const notes = unitNotes ?? modelsRequest.data?.unitNotes;
  const models = modelsRequest.data?.models;
  const years = useMemo(() => brandYears(models ?? [], now), [models, now]);
  const families = useMemo(() => vehicleModelFamilies(models ?? []), [models]);
  const yearFamilies = useMemo(() => year ? familiesForYear(families, year, now) : [], [families, year, now]);
  const familyGroups = useMemo(() => splitCommercialFamilies(yearFamilies), [yearFamilies]);
  const family = yearFamilies.find(item => item.key === familyKey);
  const familyRequest = useVehicleCatalog(brandId && familyKey && (step === "engine" || step === "detail") ? `/api/vehicles?brandId=${encodeURIComponent(brandId)}&family=${encodeURIComponent(familyKey)}` : null);
  const types = familyRequest.data?.family?.types;
  const series = familyRequest.data?.family?.series;
  const engines = useMemo(() => types && year ? engineRows(types.filter(type => fitsModelYear(type, year, now))) : [], [types, year, now]);
  const engineFuels = useMemo(() => [...new Set(engines.map(row => engineRowFuel(row.key)))], [engines]);
  const engine = engines.find(row => row.key === engineKey);
  const answerMap = useMemo(() => ({ ...(engineKey && { fuel: engineRowFuel(engineKey), engine: engineKey }), ...Object.fromEntries(answers.map(answer => [answer.level, answer.key])) }) as PickerAnswers, [engineKey, answers]);
  // The generation units that list products and have a type for the model year, linked as an alternative to choosing the engine;
  // for these categories the generation decides the products, so it is asked before the engine (#1823).
  const yearModelIds = new Set((types ?? []).filter(type => fitsModelYear(type, year, now)).map(type => type.modelId));
  const yearUnits = modelsRequest.data?.units?.filter(unit => unit.modelIds.some(modelId => yearModelIds.has(modelId))) ?? [];
  const generationFirst = yearUnits.length > 0 && !wantEngine;
  const yearRequest = useVehicleCatalog(unknownEngine && brandId && familyKey && year ? `/api/vehicles?brandId=${encodeURIComponent(brandId)}&family=${encodeURIComponent(familyKey)}&yearListing=${year}${listingCategory ? `&category=${encodeURIComponent(listingCategory)}` : ""}` : null);
  const yearLinks = yearRequest.data?.yearUnits ?? [];
  // After the engine: the next question (kind, generation, body, version) or the one type left. When the category cannot tell
  // the remaining types apart (they fit the same products), the server groups them and one type per group stands for the group (#1741).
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
  const skipped = Boolean(fitGroups && question && "typeId" in question && askedMore);
  const pendingQuestion = !fitLoading && question && "level" in question ? question : null;
  const resolvedTypeId = !fitLoading && question && "typeId" in question ? question.typeId : null;
  const chosenRequest = useVehicleCatalog(resolvedTypeId ? `/api/vehicles?vehicleId=${encodeURIComponent(resolvedTypeId)}` : null);
  const selected = resolvedTypeId ? chosenRequest.data?.vehicles?.[0] ?? null : null;
  const seriesImages = new Map<string, VehicleImage | undefined>((models ?? []).map(m => [m.id, m.image]));
  const tooShort = searchTooShort(query);
  const searchRequest = useVehicleCatalog(query.trim() && !tooShort ? `/api/vehicles?q=${encodeURIComponent(query.trim())}&offset=${searchOffset}` : null, 250);
  const searchResults = searchRequest.data?.vehicles ?? [];
  const searchTotal = searchRequest.data?.total ?? 0;
  const savedRequest = useVehicleCatalog(step === "garage" && vehicle?.vehicleId ? `/api/vehicles?vehicleId=${encodeURIComponent(vehicle.vehicleId)}` : null);
  const savedVehicle = savedRequest.data?.vehicles?.[0];
  const activeVehicle = removedActive ? null : vehicle;
  // A vehicle saved without an engine has no catalog type: its picture is the first match for make, model and year.
  const lookalikeRequest = useVehicleCatalog(step === "garage" && vehicle && !vehicle.vehicleId ? `/api/vehicles?q=${encodeURIComponent(`${vehicle.make} ${vehicle.model} ${vehicle.year}`.slice(0, 120))}` : null);
  const savedImage = savedVehicle?.image ?? garage?.vehicles.find(entry => entry.key === garage.activeKey)?.image ?? lookalikeRequest.data?.vehicles?.find(item => item.image)?.image;
  const savedSpecs = savedVehicle ? vehicleSpecRows(savedVehicle) : [];
  const savedOil = savedVehicle?.oil;

  useEffect(() => { busyRef.current = pending; }, [busyRef, pending]);
  // Every new page starts at its top and its heading takes focus, so a screen reader reads where the customer is.
  useEffect(() => {
    content.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [trail, answers.length]);
  useEffect(() => {
    if (step !== "garage") return;
    let current = true;
    garageVehicles().then(result => { if (current) setGarage(result); }).catch(() => { if (current) setError("Kayıtlı araçlar yüklenemedi."); });
    return () => { current = false; };
  }, [step]);
  const others = garage?.vehicles.filter(entry => entry.key !== garage.activeKey) ?? [];

  function go(next: Step) { setForward(true); setError(""); setTrail(list => [...list, next]); }
  function back() {
    setForward(false); setError("");
    if (step === "detail" && answers.length) { setAnswers(list => list.slice(0, -1)); setShowAll(false); return; }
    setTrail(list => list.length > 1 ? list.slice(0, -1) : list);
  }
  function home() { setForward(false); setError(""); setTrail(["home"]); }
  function chooseBrand(value: string) { setBrandId(value); setUnknownEngine(false); setWantEngine(false); setShowAll(false); setYear(0); setFamilyKey(""); setEngineKey(""); setAnswers([]); setBrandFilter(""); go("year"); }
  function chooseYear(value: number) { setYear(value); setUnknownEngine(false); setWantEngine(false); setShowAll(false); setFamilyKey(""); setEngineKey(""); setAnswers([]); go("model"); }
  function chooseEngine(value: string) { setEngineKey(value); setAnswers([]); setShowAll(false); go("detail"); }
  function answer(level: PickerLevel, key: string) { setForward(true); setAnswers(list => [...list, { level, key }]); }
  function pick(v: CatalogVehicle) { setPicked(v); setPickedYear(v.to); go("picked"); }
  // Saving keeps the modal open behind a progress layer until the refreshed page has the new vehicle; it closes then.
  const [saving, setSaving] = useState<"" | "saving" | "saved">("");
  // The page's vehicle when saving started: the modal closes once the refreshed page passes a different one.
  const vehicleKey = vehicle ? [vehicle.make, vehicle.model, vehicle.year, vehicle.vehicleId].join("|") : "";
  const savingFrom = useRef("");
  // On a category page a saved vehicle lands on its model × category page (#1936); the modal closes once it is shown.
  const savingTarget = useRef("");
  function run(action: () => Promise<{ error?: string; path?: string } | void>, failure: string) {
    setSaving("saving"); setError(""); savingFrom.current = vehicleKey; savingTarget.current = "";
    startTransition(async () => {
      try {
        const result = await action();
        if (result && result.error) { setError(result.error); setSaving(""); return; }
        if (result && result.path) { savingTarget.current = result.path; router.push(result.path); } else router.refresh();
        setSaving("saved");
      } catch { setError(failure); setSaving(""); }
    });
  }
  useEffect(() => {
    if (saving !== "saved") return;
    if (savingTarget.current ? pathname === savingTarget.current : vehicleKey !== savingFrom.current) { onClose(); return; }
    // The same vehicle saved again changes nothing on the page, and a landing that never arrives must not trap the modal: close shortly after the navigation settles.
    if (pending) return;
    const timer = setTimeout(onClose, 2500);
    return () => clearTimeout(timer);
  }, [saving, vehicleKey, pathname, pending, onClose]);
  // A hard stop: however long the refresh or landing stays pending (a cold cache), the modal closes; the effect above only closes it earlier.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (saving !== "saved") return;
    const timer = setTimeout(() => closeRef.current(), 8000);
    return () => clearTimeout(timer);
  }, [saving]);
  const saveModel = () => run(() => selectFamilyVehicle(brandId, familyKey, year, pathname ?? undefined), "Araç kaydedilemedi. Lütfen tekrar dene.");
  const saveSelected = () => selected && run(() => selectCatalogVehicle(selected.id, year, pathname ?? undefined), "Araç kaydedilemedi. Lütfen tekrar dene.");
  const savePicked = () => picked && run(() => selectCatalogVehicle(picked.id, pickedYear, pathname ?? undefined), "Araç kaydedilemedi. Lütfen tekrar dene.");
  function removeVehicle(target: string) {
    setRemoving(target); setNotice(""); setError("");
    startTransition(async () => {
      try {
        if (target === "active") await clearCatalogVehicle(); else await removeGarageVehicle(target);
        if (target === "active") setRemovedActive(true);
        setGarage(await garageVehicles());
        router.refresh();
        setNotice("Araç kaldırıldı.");
      } catch { setError("Araç kaldırılamadı. Lütfen tekrar dene."); }
      finally { setRemoving(null); }
    });
  }
  const forget = (key: string) => removeVehicle(key);
  const removeActive = () => removeVehicle("active");

  const rowClass = cn(storeButton({ intent: "ghost", size: "md" }), "w-full justify-between gap-3 rounded-xl bg-muted/60 px-3 py-2.5 text-left font-normal whitespace-normal transition-colors hover:bg-accent [&>svg]:shrink-0");
  function list(items: { key: string; label: ReactNode; detail?: string; lead?: ReactNode; active?: boolean; action?: () => void; href?: string }[]) {
    return <ul className="m-0 flex list-none flex-col gap-2 p-0">{items.map(item => {
      const content = <>
        {item.lead}
        <span className="min-w-0 flex-1"><span className="block text-[15px] leading-[22px] font-medium">{item.label}</span>{item.detail && <small className="mt-0.5 block text-xs leading-[18px] text-muted-foreground">{item.detail}</small>}</span>
        {item.active ? <Check size={18} className="text-primary" aria-hidden="true" /> : <ChevronRight size={16} className="text-muted-foreground" aria-hidden="true" />}
      </>;
      return <li key={item.key}>
        {item.href ? <Button nativeButton={false} render={<Link href={item.href} onClick={onClose} />} className={rowClass}>{content}</Button>
          : <Button type="button" aria-pressed={item.active ?? undefined} onClick={item.action} className={cn(rowClass, item.active && "bg-accent ring-2 ring-primary hover:bg-accent")}>{content}</Button>}
      </li>;
    })}</ul>;
  }
  const loading = (text = "Araç verileri yükleniyor…", shape: "rows" | "chips" | "tiles" = "rows") => <div role="status" aria-label={text}>
    {shape === "chips" ? <div className="grid grid-cols-5 gap-2 max-[400px]:grid-cols-4">{Array.from({ length: 15 }, (_, i) => <div key={i} className="h-11 animate-pulse rounded-xl bg-muted" />)}</div>
      : shape === "tiles" ? <div className="grid grid-cols-2 gap-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[118px] animate-pulse rounded-2xl bg-muted" />)}</div>
      : <div className="flex flex-col gap-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-muted" />)}</div>}
  </div>;
  const decadeSuffix = ["ler", "lar", "ler", "lar", "lar", "ler", "lar", "ler", "ler", "lar"];
  const decades = years.reduce<{ decade: number; years: number[] }[]>((groups, value) => {
    const decade = Math.floor(value / 10) * 10, last = groups[groups.length - 1];
    if (last?.decade === decade) last.years.push(value); else groups.push({ decade, years: [value] });
    return groups;
  }, []);
  const failed = (request: { error?: string; retry: () => void }) => <div className={emptyBox}><p role="alert">{request.error}</p><Button type="button" className={cn(storeButton({ intent: "outline", size: "lg" }), "mt-3 w-full")} onClick={request.retry}>Tekrar dene</Button></div>;
  const title = (text: string, lead?: string) => <>
    <h3 ref={heading} tabIndex={-1} className={stepHeading}>{text}</h3>
    {lead ? <p className={stepLead}>{lead}</p> : <div className="mb-5" />}
  </>;
  const breadcrumb = [brand?.label ?? brand?.name, year || null, family?.label, engine?.label].filter(Boolean).join(" · ");

  let page: ReactNode;
  if (step === "home") {
    page = <>
      <p aria-hidden="true" className="mt-0 mb-5 text-center text-2xl leading-8 font-bold tracking-tight">Araç Seçimi</p>
      <label className="flex h-12 items-center gap-3 rounded-[12px] border border-input bg-white px-3.5 text-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand [&>svg]:shrink-0">
        <Search size={19} aria-hidden="true" className="text-muted-foreground" />
        <input aria-label="Marka, model veya motor ara" placeholder="Ara: ör. Clio 1.5 dCi" value={query} maxLength={120} onChange={event => { setQuery(event.target.value); setSearchOffset(0); }}
          className="h-11 w-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:outline-none focus-visible:outline-none" />
        {query && <Button type="button" aria-label="Aramayı temizle" onClick={() => { setQuery(""); setSearchOffset(0); }} className={cn(storeButton({ intent: "ghost", size: "icon" }), "-mr-2.5 shrink-0 text-muted-foreground")}><X size={16} /></Button>}
      </label>
      {query.trim() ? <section className="mt-5" aria-live="polite">
        <h3 ref={heading} tabIndex={-1} className="m-0 mb-2 text-sm font-semibold outline-none">Arama sonuçları</h3>
        {tooShort ? <p className="m-0 text-xs text-muted-foreground" role="status">Aramak için en az {minSearchLength} harf veya rakam yaz.</p>
          : searchRequest.loading ? loading()
          : searchRequest.error ? failed(searchRequest)
          : <>
            <p className="mt-0 mb-2 text-xs text-muted-foreground">{searchTotal} araç seçeneği{searchTotal > 60 && ` · ${searchOffset + 1}–${Math.min(searchOffset + 60, searchTotal)} gösteriliyor`}</p>
            {searchRequest.data?.correctedQuery && <p className="mt-0 mb-2 text-xs text-muted-foreground" role="status">“{query.trim()}” bulunamadı, “{searchRequest.data.correctedQuery}” için sonuçlar gösteriliyor.</p>}
            {searchResults.length ? list(searchResults.map(v => ({ key: v.id, label: `${v.makeLabel} ${v.modelLabel}`, lead: <span className={cn(zoomedPicture, "w-24 shrink-0 rounded-lg")}><VehicleHeroImage image={v.image} thumbnail alt="" /></span>, detail: `${v.engine} · ${v.fuel} · ${v.power} · ${vehicleProductionDates(v.dateFrom, v.dateTo)}`, action: () => pick(v) })))
              : <div className={emptyBox}><Search size={28} /><p>Aradığın araç bulunamadı.</p><small>Başka bir marka, model veya motor dene.</small></div>}
            {searchTotal > 60 && <div className="mt-4 flex gap-3">
              <Button type="button" className={cn(storeButton({ intent: "secondary", size: "md" }), "min-w-0 flex-1")} disabled={searchOffset === 0} onClick={() => setSearchOffset(value => Math.max(0, value - 60))}>Önceki</Button>
              <Button type="button" className={cn(storeButton({ intent: "secondary", size: "md" }), "min-w-0 flex-1")} disabled={searchOffset + 60 >= searchTotal} onClick={() => setSearchOffset(value => value + 60)}>Sonraki</Button>
            </div>}
          </>}
      </section> : <section className="mt-7">
        <h3 ref={heading} tabIndex={-1} className="m-0 text-base leading-6 font-semibold outline-none">Markaya göre seç</h3>
        <p className="mt-1 mb-4 text-[13px] leading-5 text-muted-foreground">{requireEngine ? "Marka, model yılı, model ve motorunu seç." : "Marka, model yılı ve modelini seç; motoru istersen sonra ekle."}</p>
        {brandsRequest.loading ? loading() : brandsRequest.error ? failed(brandsRequest) : <>
          <ul className="m-0 grid list-none grid-cols-4 gap-2 p-0 max-[400px]:grid-cols-3">
            {brandGroups.popular.slice(0, 8).map(item => <li key={item.id}>
              <button type="button" onClick={() => { go("brand"); chooseBrand(item.id); }} className={cn(tileClass, "gap-2 px-1 pt-3 pb-2.5 text-xs font-medium text-muted-foreground hover:text-foreground")}>
                <BrandMark brand={item} size="lg" /><span className="max-w-full truncate">{item.label ?? item.name}</span>
              </button>
            </li>)}
          </ul>
          <Button type="button" onClick={() => go("brand")} className={cn(storeButton({ intent: "secondary", size: "compact" }), "mx-auto mt-3 flex w-fit gap-1 px-3")}>
            Tüm markaları gör ({brands.length})<ChevronRight size={16} aria-hidden="true" />
          </Button>
        </>}
      </section>}
    </>;
  } else if (step === "brand") {
    const brandRows = (items: VehicleBrand[]) => list(items.map(item => ({ key: item.id, label: item.label ?? item.name, lead: <BrandMark brand={item} />, active: item.id === brandId, action: () => chooseBrand(item.id) })));
    page = <>
      {title("Marka seç")}
      <label className="mb-4 flex h-11 items-center gap-2.5 rounded-[12px] border border-input px-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand">
        <Search size={17} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        <input aria-label="Marka ara" placeholder="Marka ara" value={brandFilter} onChange={event => setBrandFilter(event.target.value)} className="h-10 w-full min-w-0 border-0 bg-transparent p-0 text-sm outline-none focus:outline-none focus-visible:outline-none" />
      </label>
      {brandsRequest.loading ? loading() : brandsRequest.error ? failed(brandsRequest)
        : filteredBrands ? (filteredBrands.length ? brandRows(filteredBrands) : <div className={emptyBox}><Search size={28} /><p>Bu adla bir marka yok.</p></div>)
        : <>
          {brandGroups.popular.length > 0 && <><h4 className={groupLabel}>Popüler markalar</h4>{brandRows(brandGroups.popular)}</>}
          <h4 className={groupLabel}>Tüm markalar</h4>{brandRows(brandGroups.others)}
        </>}
    </>;
  } else if (step === "year") {
    page = <>
      {title("Model yılı", `${brand?.label ?? brand?.name ?? ""} · Ruhsatındaki model yılını seç.`)}
      {modelsRequest.loading ? loading(undefined, "chips") : modelsRequest.error ? failed(modelsRequest)
        : years.length ? decades.map(group => <section key={group.decade} className="mt-5 first:mt-0">
          <h4 className={groupLabel}>{group.decade}&apos;{decadeSuffix[(group.decade / 10) % 10]}</h4>
          <ul className="m-0 grid list-none grid-cols-5 gap-2 p-0 max-[400px]:grid-cols-4">
            {group.years.map(value => <li key={value}><Button type="button" aria-pressed={value === year} onClick={() => chooseYear(value)}
              className={cn(storeButton({ intent: "ghost", size: "md" }), "w-full rounded-xl px-0 font-semibold tabular-nums transition-colors", value === year ? "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground" : "bg-muted/60 text-foreground hover:bg-accent")}>{value}</Button></li>)}
          </ul>
        </section>)
        : <div className={emptyBox}><CarFront size={28} /><p>Bu marka için model yılı bulunamadı.</p></div>}
    </>;
  } else if (step === "model") {
    const familyRows = (items: typeof yearFamilies) => <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0">{items.map(item => {
      const image = [...item.models].reverse().find(model => model.image)?.image, active = item.key === familyKey;
      return <li key={item.key}><button type="button" aria-pressed={active} onClick={() => { setFamilyKey(item.key); setEngineKey(""); setAnswers([]); setUnknownEngine(false); setWantEngine(false); setShowAll(false); if (requireEngine) go("engine"); }}
        className={cn(tileClass, "relative items-stretch gap-2 p-2 pb-3 text-sm font-semibold", active && "bg-accent ring-2 ring-primary hover:bg-accent")}>
        <span className={zoomedPicture}><VehicleHeroImage image={image} thumbnail alt="" /></span>
        <span className="block truncate text-center">{item.label}</span>
        {active && <span className="absolute top-3 right-3 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground"><Check size={14} aria-hidden="true" /></span>}
      </button></li>;
    })}</ul>;
    page = <>
      {title("Model", `${brand?.label ?? brand?.name ?? ""} · ${year} model yılı`)}
      {modelsRequest.loading ? loading(undefined, "tiles") : !yearFamilies.length ? <div className={emptyBox}><CarFront size={28} /><p>Bu markanın {year} model yılı için aracı yok.</p><small>Geri dönüp başka bir yıl seç.</small></div>
        : familyGroups.commercial.length && familyGroups.passenger.length ? <>
          <h4 className={groupLabel}>Otomobiller</h4>{familyRows(familyGroups.passenger)}
          <h4 className={groupLabel}>Ticari araçlar</h4>{familyRows(familyGroups.commercial)}
        </> : familyRows(yearFamilies)}
    </>;
  } else if (step === "engine") {
    const engineRowsFor = (rows: typeof engines) => list(rows.map(row => {
      const litres = /^(\d+(?:[.,]\d+)?)\s*/.exec(row.label);
      const rest = litres ? row.label.slice(litres[0].length) : row.label;
      return { key: row.key, label: rest.charAt(0).toLocaleUpperCase("tr") + rest.slice(1), detail: row.detail, active: row.key === engineKey, action: () => chooseEngine(row.key),
        lead: <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-white text-center leading-none" aria-hidden="true">{litres
          ? <span><span className="block text-base font-bold tabular-nums">{litres[1]}</span><span className="text-[10px] font-medium text-muted-foreground">litre</span></span>
          : <CarFront size={20} className="text-muted-foreground" />}</span> };
    }));
    const unitRows = list(yearUnits.map(unit => ({ key: unit.slug, label: unit.label, href: unit.href, detail: [unit.years, unit.modelIds.length > 1 && `${unit.modelIds.length} gövde tipi`].filter(Boolean).join(" · ") || undefined })));
    const linkButton = cn(storeButton({ intent: "link", size: "md" }), "mt-2 flex w-fit px-0 text-left whitespace-normal");
    page = generationFirst && !familyRequest.loading && !familyRequest.error ? <>
      {title("Nesil seç", `${breadcrumb}${notes?.lead ? ` · ${notes.lead}` : ""}`)}
      {unitRows}
      {notes?.caution && <p className="mt-3 mb-0 text-xs leading-5 text-muted-foreground">{notes.caution}</p>}
      <Button type="button" className={linkButton} onClick={() => setWantEngine(true)}>Motorumu seçip aracımı garaja kaydet</Button>
    </> : <>
      {title("Motor hacmi", `${breadcrumb} · Ruhsatında silindir hacmi ve motor gücü (kW) yazar.`)}
      {familyRequest.loading ? loading() : familyRequest.error ? failed(familyRequest)
        : !engines.length ? <div className={emptyBox}><CarFront size={28} /><p>Bu model için {year} model yılında motor bulunamadı.</p><small>{requireEngine ? "Geri dönüp başka bir yıl seç." : "Motorsuz kaydedebilir ya da başka bir yıl seçebilirsin."}</small></div>
        : <>
          {engineFuels.length > 1 ? engineFuels.map(fuel => <Fragment key={fuel}><h4 className={groupLabel}>{fuelLabel(fuel)}</h4>{engineRowsFor(engines.filter(row => engineRowFuel(row.key) === fuel))}</Fragment>)
            : engineRowsFor(engines)}
          {yearUnits.length > 0 && <div className="mt-6 border-t border-border pt-5">
            <h4 className="mt-0 mb-2 text-sm leading-5 font-semibold">Nesil seç</h4>
            {notes?.lead && <p className="mt-0 mb-3 text-xs leading-5 text-muted-foreground">{notes.lead}</p>}
            {unitRows}
            {notes?.caution && <p className="mt-3 mb-0 text-xs leading-5 text-muted-foreground">{notes.caution}</p>}
          </div>}
          {engines.length > 1 && !yearUnits.length && !requireEngine && <div className="mt-6 border-t border-border pt-5">
            {!unknownEngine ? <>
              <p className="mt-0 mb-3 text-xs leading-5 text-muted-foreground">Ruhsatında silindir hacmini ve motor gücünü bulamadın mı? {year} model yılının parçalarını hangi motora uyduklarıyla birlikte listeleyebiliriz.</p>
              <Button type="button" onClick={() => setUnknownEngine(true)} className={cn(storeButton({ intent: "outline", size: "lg" }), "w-full")}>Motorumu bilmiyorum</Button>
            </> : yearRequest.loading ? loading()
              : yearRequest.error ? failed(yearRequest)
              : yearLinks.length ? <>
                <h4 className="mt-0 mb-2 text-sm leading-5 font-semibold">Motorumu bilmiyorum</h4>
                <p className="mt-0 mb-3 text-xs leading-5 text-muted-foreground">{yearLinks.length > 1 ? "Bu model yılında birden çok kasa var; aracınınkini seç. " : ""}Listede her ürünün hangi motora uyduğu yazar.</p>
                {list(yearLinks.map(unit => ({ key: unit.slug, label: `${unit.label} · ${year} model yılı`, href: unit.href, detail: unit.years ?? undefined })))}
              </>
              : <div className={emptyBox}><CarFront size={28} /><p>Bu model yılı için listelenecek ürün bulunamadı.</p><small>Motorunu seçerek tekrar dene.</small></div>}
          </div>}
        </>}
    </>;
  } else if (step === "detail") {
    page = familyRequest.loading || fitLoading || (resolvedTypeId && chosenRequest.loading) ? loading()
      : pendingQuestion ? <>
        {title(pendingQuestion.title, pendingQuestion.hint ?? breadcrumb)}
        {list(pendingQuestion.options.map(option => ({ key: option.key, label: option.label, detail: option.detail, action: () => answer(pendingQuestion.level, option.key),
          ...(option.seriesId && { lead: <span className={cn(zoomedPicture, "w-28 shrink-0 rounded-lg")}><VehicleHeroImage image={seriesImages.get(option.seriesId)} thumbnail alt="" /></span> }) })))}
      </>
      : chosenRequest.error ? failed(chosenRequest)
      : selected ? <>
        {title("Aracın hazır", "Bilgileri kontrol et ve kaydet.")}
        <div className={summaryBox}><VehicleHeroImage image={selected.image} alt={`${selected.makeLabel} ${selected.modelLabel}`} /><div className="min-w-0"><strong>{selected.makeLabel} {selected.modelLabel}</strong><p>Model yılı {year} · {vehicleProductionDates(selected.dateFrom, selected.dateTo)}</p><small>{selected.engine} · {selected.fuel}<br />{selected.power}{selected.cc ? ` · ${selected.cc} cm³` : ""}</small></div></div>
        {skipped && <><p className="mt-0 mb-0 text-xs leading-5 text-muted-foreground">Bu kategoride bu seçim ürünleri değiştirmediği için kasa veya nesil sormadık; gösterilen araç örnektir.</p>
          <Button type="button" className={cn(storeButton({ intent: "link", size: "md" }), "mb-3 flex w-fit px-0 text-left whitespace-normal")} onClick={() => setShowAll(true)}>Kasa ve nesli kendim seçeyim</Button></>}
        <p className="m-0 text-xs leading-5 text-muted-foreground">Parça uyumluluğunu OEM kodu ve araç özellikleriyle ayrıca kontrol et.</p>
      </> : loading();
  } else if (step === "picked" && picked) {
    page = <>
      {title("Aracını onayla")}
      <div className={summaryBox}><VehicleHeroImage image={picked.image} alt={`${picked.makeLabel} ${picked.modelLabel}`} /><div className="min-w-0"><strong>{picked.makeLabel} {picked.modelLabel}</strong><p>{vehicleProductionDates(picked.dateFrom, picked.dateTo)}</p><small>{picked.engine} · {picked.fuel}<br />{picked.power}{picked.cc ? ` · ${picked.cc} cm³` : ""}</small></div></div>
      <label className="mb-1.5 block text-[13px] leading-5 font-medium" htmlFor={`${id}-picked-year`}>Model yılı</label>
      <NativeSelect id={`${id}-picked-year`} value={pickedYear} onChange={event => setPickedYear(Number(event.target.value))} className="w-full [&>select]:h-12 [&>select]:rounded-[12px] [&>select]:bg-white [&>select]:pl-3.5 [&>select]:text-sm">
        {vehicleModelYears(picked).map(value => <NativeSelectOption key={value} value={value}>{value}</NativeSelectOption>)}
      </NativeSelect>
    </>;
  } else {
    const removingOverlay = <span className="gb-step-forward absolute inset-0 z-10 grid place-items-center rounded-2xl bg-white/75 backdrop-blur-[1px]" role="status">
      <span className="flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[13px] font-semibold shadow-[0_4px_16px_#212b361f]"><LoaderCircle size={16} className="animate-spin text-primary" aria-hidden="true" />Araç kaldırılıyor…</span>
    </span>;
    const chip = "rounded-full bg-white px-2.5 py-1 text-xs leading-4 font-medium text-foreground";
    page = <>
      {title("Araçlarım", garage && !garage.signedIn ? "Araçların bu tarayıcıda saklanır (en çok 5). Giriş yaparsan her cihazda görünür." : undefined)}
      {notice && <p className="mt-0 mb-4 flex items-center gap-2 rounded-xl bg-accent px-3.5 py-2.5 text-[13px] leading-5 font-medium text-accent-foreground" role="status"><Check size={16} aria-hidden="true" />{notice}</p>}
      {activeVehicle && <div className={cn("relative rounded-2xl bg-muted/60 p-2.5 pb-4 transition-opacity", removing === "active" && "pointer-events-none")} aria-busy={removing === "active" || undefined}>
        {removing === "active" && removingOverlay}
        <div className="relative"><span className={zoomedPicture}><VehicleHeroImage image={savedImage} alt={`${activeVehicle.makeLabel} ${activeVehicle.modelLabel}`} /></span>
          <span className="absolute top-2.5 left-2.5 rounded-full bg-primary px-2.5 py-1 text-[11px] leading-4 font-semibold text-primary-foreground">Seçili araç</span></div>
        <div className="px-1.5 pt-3">
          <strong className="block text-lg leading-7 font-semibold">{activeVehicle.makeLabel} {activeVehicle.modelLabel}</strong>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[String(activeVehicle.year), activeVehicle.generation && activeVehicle.generation !== activeVehicle.model ? activeVehicle.generation : null, activeVehicle.engine, activeVehicle.fuel, activeVehicle.power].filter(Boolean).map(value => <span key={value} className={chip}>{value}</span>)}
          </div>
          {!activeVehicle.engine && <p className="mt-2.5 mb-0 text-xs leading-5 text-muted-foreground">Motor seçilmedi; ürünler motora göre süzülmez.</p>}
          {(savedSpecs.length > 0 || savedOil) && <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 rounded-xl bg-white px-4 text-[13px] leading-5 [&>dl]:col-span-2 [&>dl]:grid [&>dl]:grid-cols-subgrid [&>dl]:gap-y-1.5 [&>dl]:py-3.5 [&>dl+dl]:border-t [&>dl+dl]:border-border [&_dt]:text-muted-foreground [&_dd]:m-0 [&_dd]:font-medium [&_dd]:wrap-anywhere">
            {savedSpecs.length > 0 && <dl aria-label="Araç özellikleri">{savedSpecs.map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value}</dd></Fragment>)}</dl>}
            {savedOil && <dl aria-label="Önerilen motor yağı">
              {oilCapacity(savedOil) && <><dt>Yağ miktarı</dt><dd className="font-semibold">{oilCapacity(savedOil)}</dd></>}
              {savedOil.viscosities.length > 0 && <><dt>Viskozite</dt><dd>SAE {savedOil.viscosities.join(", ")}</dd></>}
              {savedOil.acea.length > 0 && <><dt>ACEA</dt><dd>{savedOil.acea.join(", ")}</dd></>}
              {savedOil.api.length > 0 && <><dt>API</dt><dd>{savedOil.api.join(", ")}</dd></>}
              {savedOil.approvals.length > 0 && <><dt>Üretici onayı</dt><dd>{savedOil.approvals.join(", ")}</dd></>}
            </dl>}
          </div>}
          <Button type="button" disabled={pending} onClick={removeActive} className={cn(storeButton({ intent: "ghost", size: "compact" }), "mt-3 -ml-2 gap-1.5 px-2 text-muted-foreground hover:bg-transparent hover:text-destructive")}><Trash2 size={14} />{pending ? "Kaldırılıyor…" : "Aracı kaldır"}</Button>
        </div>
      </div>}
      {!activeVehicle && garage && !others.length && <div className="flex flex-col items-center py-10 text-center">
        <span className="mb-4 grid size-16 place-items-center rounded-full bg-muted text-muted-foreground"><CarFront size={30} strokeWidth={1.5} aria-hidden="true" /></span>
        <p className="m-0 text-[15px] leading-6 font-semibold">Henüz kayıtlı aracın yok</p>
        <p className="mt-1 mb-0 text-[13px] leading-5 text-muted-foreground">Aracını ekle, sana uyan parçaları gösterelim.</p>
      </div>}
      {others.length > 0 && <section className="mt-6"><h4 className={groupLabel}>{activeVehicle ? "Diğer araçların" : "Kayıtlı araçların"}</h4>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">{others.map(entry => <li key={entry.key} className={cn("relative flex items-center gap-1.5 transition-opacity", removing === entry.key && "pointer-events-none")} aria-busy={removing === entry.key || undefined}>
          {removing === entry.key && removingOverlay}
          <Button type="button" disabled={pending} onClick={() => run(() => switchGarageVehicle(entry.key, pathname ?? undefined), "Araç seçilemedi. Lütfen tekrar dene.")} className={cn(rowClass, "flex-1")}>
            <span className={cn(zoomedPicture, "w-20 shrink-0 rounded-lg")}><VehicleHeroImage image={entry.image} thumbnail alt="" /></span>
            <span className="min-w-0 flex-1"><span className="block text-[15px] leading-[22px] font-medium">{entry.makeLabel} {entry.modelLabel}</span><small className="mt-0.5 block text-xs leading-[18px] text-muted-foreground">{[entry.year, entry.engine, entry.fuel].filter(Boolean).join(" · ")}</small></span>
            <span className="text-xs font-semibold text-primary">Seç</span>
          </Button>
          <Button type="button" disabled={pending} className={cn(storeButton({ intent: "ghost", size: "icon" }), "shrink-0 text-muted-foreground hover:text-destructive")} aria-label={`${entry.makeLabel} ${entry.modelLabel} aracını kaldır`} onClick={() => forget(entry.key)}><Trash2 size={15} /></Button>
        </li>)}</ul></section>}
      {!activeVehicle && !others.length && !garage && loading("Kayıtlı araçlar yükleniyor…")}
    </>;
  }

  // The bottom bar changes with the page: browse without a vehicle, save a model, or save the resolved vehicle.
  let footer: ReactNode = null;
  if (step === "home") footer = <Button nativeButton={false} render={<Link href={catalogPath} onClick={onClose} />} className={cn(storeButton({ intent: "ghost", size: "md" }), "w-full text-muted-foreground")}>Araç seçmeden devam et</Button>;
  else if (step === "model" && family) footer = requireEngine
    ? <Button type="button" onClick={() => go("engine")} className={cn(storeButton({ intent: "primary", size: "lg" }), "max-[600px]:w-full")}>Motor hacmi seç</Button>
    : <div className="flex items-center justify-end gap-2.5">
      <Button type="button" disabled={pending} onClick={() => go("engine")} className={cn(storeButton({ intent: "outline", size: "lg" }), "max-[400px]:flex-1 max-[400px]:px-3")}>Motor hacmi seç</Button>
      <Button type="button" disabled={pending} onClick={saveModel} className={cn(storeButton({ intent: "primary", size: "lg" }), "gap-2 max-[400px]:flex-1")}><Check size={18} />{pending ? "Kaydediliyor…" : "Kaydet"}</Button>
    </div>;
  else if (step === "detail" && selected && !pendingQuestion) footer = <div className="flex justify-end"><Button type="button" disabled={pending} onClick={saveSelected} className={cn(storeButton({ intent: "primary", size: "lg" }), "gap-2 max-[600px]:w-full")}><Check size={18} />{pending ? "Kaydediliyor…" : "Kaydet"}</Button></div>;
  else if (step === "garage") footer = <div className="flex items-center justify-end gap-2.5">
    <Button type="button" disabled={pending} onClick={home} className={cn(storeButton({ intent: activeVehicle ? "secondary" : "primary", size: "lg" }), "max-[400px]:flex-1 max-[400px]:px-3")}>{activeVehicle ? "Yeni araç ekle" : "Araç ekle"}</Button>
    {activeVehicle && <Button type="button" onClick={onClose} className={cn(storeButton({ intent: "primary", size: "lg" }), "gap-1.5 max-[400px]:flex-1")}>Devam et<ChevronRight size={16} /></Button>}
  </div>;
  else if (step === "picked" && picked) footer = <div className="flex justify-end"><Button type="button" disabled={pending} onClick={savePicked} className={cn(storeButton({ intent: "primary", size: "lg" }), "gap-2 max-[600px]:w-full")}><Check size={18} />{pending ? "Kaydediliyor…" : "Kaydet"}</Button></div>;

  const canGoBack = step !== "home" && (trail.length > 1 || (step === "detail" && answers.length > 0));
  return <div className="relative flex min-h-0 flex-1 flex-col" aria-busy={saving !== "" || undefined}>
    {saving !== "" && <div className="gb-step-forward absolute inset-0 z-20 grid place-items-center bg-white/80 backdrop-blur-[2px]" role="status">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className={cn("grid size-14 place-items-center rounded-full", saving === "saved" ? "bg-primary text-primary-foreground" : "bg-accent text-primary")}>
          {saving === "saved" ? <Check size={26} aria-hidden="true" /> : <LoaderCircle size={26} className="animate-spin" aria-hidden="true" />}
        </span>
        <p className="m-0 text-[15px] leading-6 font-semibold">{saving === "saved" ? "Aracın kaydedildi" : "Aracın kaydediliyor…"}</p>
        <p className="m-0 text-[13px] leading-5 text-muted-foreground">{saving === "saved" ? "Sayfa aracına göre güncelleniyor." : "Bir saniye."}</p>
      </div>
    </div>}
    <header className="flex shrink-0 items-center justify-between gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))]">
      <div className="flex items-center gap-1">
        {canGoBack && <Button type="button" aria-label="Geri" disabled={pending} onClick={back} className={storeButton({ intent: "ghost", size: "icon" })}><ArrowLeft size={20} /></Button>}
      </div>
      <SheetTitle id={`${id}-title`} className="sr-only">Araç Seçimi</SheetTitle>
      <div className="flex items-center gap-1">
      {step !== "garage" && <Button type="button" disabled={pending} onClick={() => go("garage")} className={cn(storeButton({ intent: "ghost", size: "compact" }), "gap-1.5 bg-muted px-3 text-muted-foreground hover:bg-border hover:text-foreground")}><CarFront size={16} aria-hidden="true" />Araçlarım</Button>}
      <SheetClose aria-label="Araç seçimini kapat" disabled={pending} className={cn(storeButton({ intent: "ghost", size: "icon" }), "inline-flex shrink-0 cursor-pointer items-center justify-center border text-muted-foreground")}><X size={20} /></SheetClose>
      </div>
    </header>
    <div ref={content} className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:thin]">
      <div key={`${step}:${answers.length}`} className={cn("w-full px-6 pt-2 pb-6", step === "home" && "pt-8 max-[600px]:pt-4", forward ? "gb-step-forward" : "gb-step-back")}>
        {page}
        {error && <p className="mt-5 mb-0 rounded-[12px] bg-destructive-subtle p-3 text-[13px] leading-5 text-destructive-strong" role="alert">{error}</p>}
      </div>
    </div>
    {footer && <div className="shrink-0 bg-white px-6 pt-1 pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</div>}
  </div>;
}
