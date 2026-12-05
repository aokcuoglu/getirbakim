// Generation pick for the wiper blade, cabin filter and bulb categories (#1702, #1705). Pure and client-safe: the garage sheet and the listing share these rules.
import {legacyCategoryIds,topLevelCategories,type StoreCategory} from "./category-tree";
import {vehicleSeriesLabel} from "./vehicle-label";

/** The vehicle sheet's copy above and below the generation units of a category. */
export type GenerationPickNotes={lead:string;caution?:string};

/**
 * Categories whose vehicle sheet offers generation units instead of series, engine and fuel, each with its sheet copy:
 * wiper blades (607 and children, #1702), cabin filters (246) and bulbs (1074 and its subtree, #1705). The measured
 * share of products fitting only some series of a unit and the engine coverage of the fits decided the list; the
 * parents 606 (wiper system) and 895 (lighting) stay out because their arms, motors, pumps and lamps are body, side or
 * engine specific; 1142 batteries are engine-bound (50% engine coverage).
 */
export const generationPickCategories:Record<number,GenerationPickNotes>={
 [legacyCategoryIds.silecek]:{
  lead:"Ön silecek aynı nesilde kasa tipine ve motora göre değişmez; nesli seçmen yeterli.",
  caution:"Arka silecek kasa tipine göre değişebilir; ürünlerdeki “Yalnız: …” etiketine dikkat et.",
 },
 246:{
  lead:"Polen filtresi aynı nesilde çoğunlukla kasa tipine ve motora göre değişmez; nesli seçmen yeterli.",
  caution:"Bazı filtreler yalnız belirli kasa tiplerine uyar; ürünlerdeki “Yalnız: …” etiketine ve ölçülere dikkat et.",
 },
 1074:{
  lead:"Ampul tipi aynı nesilde motora göre değişmez; nesli seçip ürünlerdeki ampul tipine bak.",
  caution:"Far ampulünde tip, far donanımına (halojen, xenon, LED) göre değişebilir; ampulünün tipini (H7, H4…) kontrol et.",
 },
};

export const generationPickCategoryIds:number[]=Object.keys(generationPickCategories).map(Number);

/** The categories whose make listings the container start warms (#1725): the generation-pick categories first (the cap never drops them), then the top level, root 3 excluded, at most `limit`. */
export function categoryModelWarmList(nodes:StoreCategory[],limit=30):StoreCategory[]{
 const wanted=[...nodes.filter(n=>generationPickCategoryIds.includes(n.id)),...topLevelCategories(nodes)];
 return [...new Map(wanted.filter(n=>n.id!==legacyCategoryIds["yedek-parca"]).map(n=>[n.id,n])).values()].slice(0,limit);
}

/** True for the generation-pick categories and their descendants (the path holds the ancestors' ids). */
export const generationPickCategory=(category:Pick<StoreCategory,"path">)=>category.path.some(id=>generationPickCategoryIds.includes(id));

/** The sheet copy of the deepest generation-pick category on the path. */
export const generationPickNotes=(category:Pick<StoreCategory,"path">):GenerationPickNotes|undefined=>{
 for(let index=category.path.length-1;index>=0;index--){const notes=generationPickCategories[category.path[index]];if(notes)return notes;}
 return undefined;
};

const withoutCodes=(label:string)=>label.replace(/\s*\([^)]*\)?/g," ").replace(/\s+/g," ").trim();

/**
 * "Yalnız: <series>" for a product whose fits cover only some of the unit's series (a rear wiper of one body type), so
 * an owner of another body type does not order it. Null for a product without fits here, one covering every series, or
 * a unit of a single series. Every fitted series is named, so an owner can find theirs; bracketed chassis codes are
 * dropped unless that leaves two series with the same name. A series' REPXPERT body type (#1704, Hatchback, Station
 * wagon...) names it instead when known and no other series of the whole unit (`unit`, every member, also those
 * without products here; defaults to `series`) has the same one.
 */
export function partialSeriesNote(series:{id:string;name:string;body?:string|null}[],fitted:ReadonlySet<string>,unit:{body?:string|null}[]=series):string|null{
 if(series.length<2||!fitted.size)return null;
 const fittedSeries=series.filter(item=>fitted.has(item.id));
 if(!fittedSeries.length||fittedSeries.length===series.length)return null;
 const labels=series.map(item=>vehicleSeriesLabel(item.name));
 const stripped=labels.map(withoutCodes);
 const unique=new Set(stripped).size===stripped.length;
 const bodies=series.map(item=>item.body?.trim()||"");
 const bodyCount=new Map<string,number>();
 for(const member of unit){const body=member.body?.trim();if(body)bodyCount.set(body,(bodyCount.get(body)??0)+1);}
 const names=fittedSeries.map(item=>{
  const index=series.indexOf(item);
  return bodyCount.get(bodies[index])===1?bodies[index]:unique?stripped[index]:labels[index];
 });
 return `Yalnız: ${names.join(", ")}`;
}

/** Thrown by `withinBudget` when the load is still running at the deadline. */
export class BudgetExceeded extends Error {}

/**
 * The load's value, or the fallback when it takes longer than `budgetMs` or fails (#1706). The load keeps running after
 * a lost race: its late failure is handled here, so it is never an unhandled rejection. `onMiss` gets the reason: a
 * `BudgetExceeded` for a deadline, the load's own error otherwise.
 */
export async function withinBudget<T>(load:Promise<T>,budgetMs:number,fallback:T,onMiss:(reason:unknown)=>void):Promise<T>{
 load.catch(()=>undefined);
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  return await Promise.race([load,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new BudgetExceeded(`over ${budgetMs} ms`)),budgetMs);})]);
 }catch(error){
  onMiss(error);
  return fallback;
 }finally{
  clearTimeout(timer);
 }
}
