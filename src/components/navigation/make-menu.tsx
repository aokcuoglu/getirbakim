"use client";
import Link from "next/link";
import Image from "next/image";
import {createPortal} from "react-dom";
import type {KeyboardEvent as ReactKeyboardEvent,MouseEvent as ReactMouseEvent,PointerEvent as ReactPointerEvent} from "react";
import {useEffect,useMemo,useRef,useState} from "react";
import {ArrowLeft,CarFront,ChevronRight,Search,X} from "lucide-react";
import {cn} from "@/lib/utils";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {storeButton} from "@/components/store-button";
import {makePath,makesPath,modelPath} from "@/modules/seo/paths";
import {normalizeVehicleSearch} from "@/modules/store/vehicle-catalog";
import type {MakeMenuFamily} from "@/modules/store/make-menu";
import {reset} from "./category-parts";
import {usePresence} from "./use-presence";

/** A make of the menu's list: address slug, reading label and logo [src, width, height]. */
export type MakeMenuMake={slug:string;label:string;logo?:[string,number,number]};
type Load={state:"loading"}|{state:"error"}|{state:"ready";families:MakeMenuFamily[]};
type Step="make"|"model"|"unit";

const sectionTitles:Record<MakeMenuFamily["section"],string>={popular:"Popüler modeller",other:"Diğer modeller",commercial:"Ticari araçlar",classic:"Klasik modeller",motorcycle:"Motosiklet ve skuterler"};
const row=cn(reset,"flex min-h-11 w-full items-center justify-start gap-2.5 bg-white py-[5px] pr-4 pl-4 text-left text-sm text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand aria-[current=true]:bg-muted [&>svg:last-child]:ml-auto [&>svg:last-child]:shrink-0");
const moreLink="flex min-h-11 items-center gap-1.5 px-4 text-sm font-medium text-brand hover:underline hover:underline-offset-3";
/** Enter/exit motion (exit 120 ms = PRESENCE_EXIT_MS in use-presence.ts) of the panel and its backdrop (#1969): opacity (and a small slide) on `data-state`; none for reduced motion. */
const fade="transition-[opacity,translate] duration-180 ease-out data-[state=closed]:duration-120 data-[state=closed]:ease-in data-[state=closed]:pointer-events-none data-[state=closed]:opacity-0 motion-reduce:transition-none motion-reduce:data-[state=closed]:translate-y-0";
const desktop=()=>window.matchMedia('(min-width:769px)').matches;
/** Generation cards per row: 4 on a wide desktop, 3 on a narrow one, 2 on phones. */
const cardColumns=()=>window.innerWidth>1100?4:desktop()?3:2;
const match=(label:string,query:string)=>normalizeVehicleSearch(label).includes(normalizeVehicleSearch(query));

/**
 * The header's "Araç markaları" menu (#1772): popular makes → their models (popular first, "Diğer modeller", "Ticari araçlar",
 * "Klasik modeller": every unit ended before 2000, "Motosiklet ve skuterler") → generation cards with a photo and years, linking to the model pages (/yedek-parca/<make>/<unit>). From 769px a mega panel
 * under the nav with the three columns side by side (hover selects); below it the same panel full screen, one step at a time.
 * A make's models come from /api/vehicles?menuMake= on the first hover, focus or tap; `makes` is built by the header (no DB read).
 */
export function MakeMenu({makes}:{makes:MakeMenuMake[]}) {
 // `wide`: the three-column layout (from 769px), read on open and resize (a JS flag keeps the panel out of the shared stylesheet budget).
 const [open,setOpen]=useState<{top:number;wide:boolean;cards:number}|null>(null);
 const [make,setMake]=useState(makes[0]?.slug??"");
 const [family,setFamily]=useState<string|null>(null);
 const [query,setQuery]=useState("");
 const [step,setStep]=useState<Step>("make");
 const [loads,setLoads]=useState<Record<string,Load>>({});
 const box=useRef<HTMLDivElement>(null);
 const panel=useRef<HTMLDivElement>(null);
 const trigger=useRef<HTMLButtonElement>(null);
 const focusPanel=useRef(false);
 const navBottom=()=>box.current?.parentElement?.getBoundingClientRect().bottom??0;
 function load(slug:string){
  if(!slug||loads[slug]&&loads[slug].state!=="error")return;
  setLoads(previous=>({...previous,[slug]:{state:"loading"}}));
  fetch(`/api/vehicles?menuMake=${encodeURIComponent(slug)}`).then(response=>response.ok?response.json():Promise.reject(new Error(String(response.status))))
   .then((body:{families:MakeMenuFamily[]})=>setLoads(previous=>({...previous,[slug]:{state:"ready",families:body.families}})))
   .catch(()=>setLoads(previous=>({...previous,[slug]:{state:"error"}})));
 }
 const current=loads[make];
 const families=useMemo(()=>current?.state==="ready"?current.families:[],[current]);
 const shown=query.trim()?families.filter(item=>match(item.label,query)||item.units.some(unit=>match(unit.label,query))):families;
 const selected=families.find(item=>item.key===family)??shown[0];
 const makeLabel=makes.find(item=>item.slug===make)?.label??"";
 const isOpen=open!==null;
 const presence=usePresence(open);
 const shownOpen=presence.value;
 const state=presence.state;
 useEffect(()=>{
  if(!isOpen)return;
  function dismiss(event:Event){if(event.target instanceof Element&&!box.current?.contains(event.target)&&!panel.current?.contains(event.target))setOpen(null);}
  function escape(event:KeyboardEvent){if(event.key==="Escape"){setOpen(null);trigger.current?.focus();}}
  function resize(){setOpen(state=>state?{top:navBottom(),wide:desktop(),cards:cardColumns()}:null);}
  document.addEventListener('pointerdown',dismiss);
  document.addEventListener('focusin',dismiss);
  document.addEventListener('keydown',escape);
  window.addEventListener('resize',resize);
  return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('focusin',dismiss);document.removeEventListener('keydown',escape);window.removeEventListener('resize',resize);};
 },[isOpen]);
 // Phones (full-screen dialog): the page scroll is locked. Wide: the page keeps scrolling and the menu closes once it has moved (#1969).
 const liveWide=open?.wide;
 useEffect(()=>{
  if(liveWide===undefined)return;
  if(!liveWide){
   const previous=document.body.style.overflow;
   document.body.style.overflow="hidden";
   return()=>{document.body.style.overflow=previous;};
  }
  const start=window.scrollY;
  function scrolled(){
   if(Math.abs(window.scrollY-start)<=8)return;
   const inside=panel.current?.contains(document.activeElement)??false;
   setOpen(null);
   if(inside)trigger.current?.focus({preventScroll:true});
  }
  window.addEventListener('scroll',scrolled,{passive:true});
  return()=>window.removeEventListener('scroll',scrolled);
 },[liveWide]);
 // Phones: the step's column replaces the one whose button had focus, so focus moves to the new column (its back button first).
 useEffect(()=>{if(isOpen&&!desktop())panel.current?.querySelector<HTMLElement>(`[data-step=${step}]`)?.focus({preventScroll:true});},[step,isOpen]);
 // Keyboard open: the panel lives in document.body, so focus moves into it (first make) instead of staying on the trigger.
 useEffect(()=>{
  if(!isOpen||!focusPanel.current)return;
  focusPanel.current=false;
  panel.current?.querySelector<HTMLElement>('[data-step=make] button')?.focus({preventScroll:true});
 },[isOpen]);
 /** The panel is outside the nav in the DOM: Tab past its last control (or Shift+Tab before its first) closes it and returns to the trigger. */
 function trap(event:ReactKeyboardEvent){
  if(event.key!=="Tab")return;
  const items=[...(panel.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled])')??[])].filter(item=>item.getClientRects().length>0);
  const edge=items[event.shiftKey?0:items.length-1];
  if(edge&&document.activeElement===edge){event.preventDefault();close();}
 }
 function close(){setOpen(null);trigger.current?.focus();}
 function toggle(event:ReactMouseEvent){
  if(isOpen){setOpen(null);return;}
  focusPanel.current=event.detail===0;
  load(make);
  setStep("make");
  setOpen({top:navBottom(),wide:desktop(),cards:cardColumns()});
 }
 /** Desktop hover/focus previews a make; a click (any width) also moves the phone layout to its models. */
 function chooseMake(slug:string,next:boolean){
  if(slug!==make){setMake(slug);setFamily(null);setQuery("");}
  load(slug);
  if(next)setStep("model");
 }
 function chooseFamily(key:string,next:boolean){setFamily(key);if(next)setStep("unit");}
 const hover=(fn:()=>void)=>()=>{if(desktop())fn();};
 const pointerHover=(fn:()=>void)=>(event:ReactPointerEvent)=>{if(event.pointerType==="mouse"&&desktop())fn();};
 const wide=shownOpen?.wide??true;
 const cards=({4:"grid-cols-4",3:"grid-cols-3",2:"grid-cols-2"} as Record<number,string>)[shownOpen?.cards??4];
 const column=(own:Step,extra:string)=>cn("min-h-0 min-w-0 overflow-y-auto overscroll-contain outline-none",wide?extra:step!==own&&"hidden");
 const back=(label:string,to:Step)=><button type="button" onClick={()=>setStep(to)} className={cn(row,wide&&"hidden","border-b border-border text-brand")}><ArrowLeft size={16} aria-hidden="true"/><span>{label}</span></button>;
 return <div ref={box} data-mega-open={shownOpen?"":undefined} className="contents">
  <button ref={trigger} type="button" className="site-nav-trigger" aria-expanded={isOpen} aria-controls="make-menu-panel" onPointerEnter={event=>{if(event.pointerType==="mouse")load(make);}} onFocus={()=>load(make)} onClick={toggle}>
   <CarFront size={16} aria-hidden="true"/>Araç markaları
  </button>
  {shownOpen&&createPortal(<>
   {wide&&<div data-state={state} className={cn("fixed inset-x-0 bottom-0 z-49 bg-foreground/50",fade)} aria-hidden="true" style={{top:shownOpen.top}} onClick={close}/>}
   <div ref={panel} id="make-menu-panel" role={wide?"region":"dialog"} aria-modal={wide?undefined:true} aria-label="Araç markaları" onKeyDown={trap} data-state={state} inert={!isOpen} style={wide?{top:shownOpen.top+1,height:`min(640px, calc(100dvh - ${shownOpen.top}px - 16px))`,gridTemplateColumns:"200px 250px minmax(0,1fr)"}:{top:shownOpen.top+1}}
    className={cn("fixed z-50 grid overflow-hidden bg-white text-sm leading-5 font-normal whitespace-normal text-foreground",
     wide?"inset-x-[max(15px,calc((100%-1320px)/2))] rounded-b-[4px] border border-t-0 border-border shadow-[0_12px_24px_#0002]":"inset-x-0 bottom-0 border-t border-border data-[state=closed]:translate-y-3",fade,wide&&"data-[state=closed]:-translate-y-1")}>
    <Button type="button" variant="ghost" size="icon" aria-label="Araç markalarını kapat" onClick={close} className={cn(storeButton({intent:"ghost",size:"icon"}),"absolute top-1 right-1 z-1")}><X size={18} aria-hidden="true"/></Button>
    <nav data-step="make" tabIndex={-1} aria-label="Popüler araç markaları" className={cn(column("make","border-r border-border"),"py-3")}>
     <p className="px-4 pb-2 text-xs font-semibold text-muted-foreground uppercase">Markalar</p>
     {makes.map(item=><button key={item.slug} type="button" aria-current={item.slug===make?"true":undefined} aria-controls="make-menu-models"
      onPointerEnter={pointerHover(()=>chooseMake(item.slug,false))} onFocus={hover(()=>chooseMake(item.slug,false))} onClick={()=>chooseMake(item.slug,!desktop())} className={row}>
      <span className="grid size-8 shrink-0 place-items-center">{item.logo?<Image src={item.logo[0]} width={item.logo[1]} height={item.logo[2]} alt="" unoptimized className="h-7 w-auto max-w-8 object-contain"/>:<span aria-hidden="true" className="text-xs font-semibold text-muted-foreground">{item.label.slice(0,2).toUpperCase()}</span>}</span>
      <span>{item.label}</span><ChevronRight size={14} aria-hidden="true"/>
     </button>)}
     <Link className={moreLink} href={makesPath} prefetch={false} onClick={close}>Tüm markalar <ChevronRight size={14} aria-hidden="true"/></Link>
    </nav>
    <div id="make-menu-models" data-step="model" tabIndex={-1} className={column("model","border-r border-border")}>
     {back("Markalar","make")}
     <div className={cn("sticky top-0 z-1 bg-white px-4 pt-4 pb-2",!wide&&"pr-12")}>
      <p className="mb-2 font-semibold">{makeLabel} modelleri</p>
      <label className="relative block"><span className="sr-only">{makeLabel} modellerinde ara</span>
       <Search size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"/>
       <input type="search" value={query} onChange={event=>{setQuery(event.target.value);setFamily(null);}} placeholder="Model ara" disabled={current?.state!=="ready"}
        className="h-10 w-full rounded-[4px] border border-control-border bg-white pr-4 pl-8 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"/>
      </label>
     </div>
     <div className="pb-3">
      {!current||current.state==="loading"?<div aria-hidden="true" className="grid gap-2 px-4 pt-2">{Array.from({length:8},(_,index)=><Skeleton key={index} className="h-8"/>)}</div>
      :current.state==="error"?<div className="px-4 pt-2 text-muted-foreground" role="alert"><p>Modeller yüklenemedi.</p><Button type="button" variant="link" className={cn(storeButton({intent:"link",size:"md"}),"px-0")} onClick={()=>load(make)}>Tekrar dene</Button></div>
      :!shown.length?<p className="px-4 pt-2 text-muted-foreground">{query.trim()?`“${query.trim()}” ile eşleşen model yok.`:"Bu markada listelenen model yok."}</p>
      :(["popular","other","commercial","classic","motorcycle"] as const).map(section=>{
       const items=shown.filter(item=>item.section===section);
       return items.length>0&&<section key={section} aria-label={sectionTitles[section]}>
        {(section!=="popular"||items.length<shown.length)&&<p className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground uppercase">{sectionTitles[section]}</p>}
        {items.map(item=><button key={item.key} type="button" aria-current={item.key===selected?.key?"true":undefined} aria-controls="make-menu-units"
         onPointerEnter={pointerHover(()=>chooseFamily(item.key,false))} onFocus={hover(()=>chooseFamily(item.key,false))} onClick={()=>chooseFamily(item.key,!desktop())} className={row}>
         <span>{item.label}</span><ChevronRight size={14} aria-hidden="true"/>
        </button>)}
       </section>;
      })}
      <Link className={cn(moreLink,"mt-1")} href={makePath(make)} prefetch={false} onClick={close}>Tüm {makeLabel} modelleri <ChevronRight size={14} aria-hidden="true"/></Link>
     </div>
    </div>
    <div id="make-menu-units" data-step="unit" tabIndex={-1} className={cn(column("unit",""),"relative")}>
     {back(`${makeLabel} modelleri`,"model")}
     <div className={cn("pt-4 pb-6",wide?"pr-12 pl-5":"px-4")}>
      {current?.state==="ready"&&selected?<>
       <p className="mb-3 text-base font-semibold">{makeLabel} {selected.label}</p>
       <ul className={cn("grid list-none gap-3",cards)}>
        {selected.units.map((unit,index)=><li key={unit.slug}><Link href={modelPath(make,unit.slug)} prefetch={false} onClick={close}
         className="flex h-full flex-col gap-1 rounded-[4px] border border-border p-3 hover:border-brand focus-visible:outline-2 focus-visible:outline-brand">
         <span className="grid h-24 place-items-center overflow-hidden">{unit.image?<Image src={unit.image.src} width={unit.image.width} height={unit.image.height} alt="" unoptimized loading={index<8?"eager":"lazy"} className="size-full object-contain mix-blend-multiply"/>:<CarFront size={40} aria-hidden="true" className="text-muted-foreground"/>}</span>
         <span className="font-semibold">{makeLabel} {unit.label}</span>
         {unit.years&&<span className="text-[13px] text-muted-foreground">{unit.years}</span>}
        </Link></li>)}
       </ul>
      </>:current?.state==="ready"?null:<div aria-hidden="true" className={cn("grid gap-3",cards)}>{Array.from({length:6},(_,index)=><Skeleton key={index} className="h-40"/>)}</div>}
     </div>
    </div>
   </div>
  </>,document.body)}
 </div>;
}
