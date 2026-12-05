// Generation pick for the wiper category (#1702). Pure and client-safe: the garage sheet and the listing share these rules.
import {legacyCategoryIds,type StoreCategory} from "./category-tree";
import {vehicleSeriesLabel} from "./vehicle-label";

/**
 * Categories whose vehicle sheet offers generation units instead of series, engine and fuel: front wipers do not change
 * with body type or engine within a generation. Only the blade category (607 and its children): the arms, motors,
 * linkage and pumps below the parent (606) are body, side or engine specific.
 */
export const generationPickCategoryIds:number[]=[legacyCategoryIds.silecek];

/** True for the generation-pick categories and their descendants (the path holds the ancestors' ids). */
export const generationPickCategory=(category:Pick<StoreCategory,"path">)=>category.path.some(id=>generationPickCategoryIds.includes(id));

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
