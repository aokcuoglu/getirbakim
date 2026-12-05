import "server-only";
import {isLoadShed} from "@/lib/db-errors";
import {cardSeriesFits,categoryModelsBudgetMs,getListedCategoryModelIds} from "./catalog";
import {getStoreCategories} from "./categories";
import {legacyCategoryIds,type StoreCategory} from "./category-tree";
import {BudgetExceeded,generationPickCategory,partialSeriesNote,withinBudget} from "./generation-pick";
import {vehicleBrandSlug,type VehicleUnitLink} from "./vehicle-catalog";
import {vehicleModelSections,type VehicleModelSection} from "./vehicle-model-sections";
import {getVehicleBrands} from "./vehicle-catalog.server";
import {vehicleModelGroupYears,vehicleModelLabels,type VehicleModelGroup} from "./vehicle-model-groups";
import {getMotorcycleModelIds,getSeriesBodyTypes,getVehicleModelGroups} from "./vehicle-model-groups.server";
import {listingPath} from "@/modules/seo/paths";

/**
 * The generation units a make offers in a generation-pick category (#1702), newest first, for the vehicle sheet: only
 * units with a listed product in the category, so no link ends in the empty page's 404. Undefined for any other
 * category (and an unknown make), where the sheet keeps its series list.
 */
export async function generationUnits(brandId:string,categorySlug:string):Promise<VehicleUnitLink[]|undefined>{
 const category=(await getStoreCategories()).find(c=>c.slug===categorySlug);
 if(!category||!generationPickCategory(category))return undefined;
 const brand=(await getVehicleBrands()).find(b=>b.id===brandId);
 if(!brand)return undefined;
 const [groups,listed]=await Promise.all([getVehicleModelGroups(brandId),getListedCategoryModelIds(brandId,category)]);
 return groups.flatMap(group=>{
  const modelIds=group.models.filter(member=>listed.has(member.id)).map(member=>member.id);
  return modelIds.length?[{group,modelIds}]:[];
 }).sort((a,b)=>(b.group.dateFrom??"").localeCompare(a.group.dateFrom??"")).map(({group,modelIds})=>({
  slug:group.slug,label:vehicleModelLabels(brand.name,group).model,years:vehicleModelGroupYears(group),modelIds,
  href:listingPath({categorySlug:category.slug,makeSlug:vehicleBrandSlug(brand.name),modelSlug:group.slug}),
 }));
}

/**
 * "Yalnız: <series>" notes (#1702) for the cards of a unit's category page: product id to its note, for a product fitting
 * only some of the unit's series that have products in the category (a series without wiper data must not make every
 * card partial). A series' body type (#1704) names it when known and unique among all of the unit's series; a failed body read keeps the series names, a failed
 * fits read leaves the cards without notes.
 */
export async function listingSeriesNotes(cards:{id:string}[],group:VehicleModelGroup,brandId:string,category:StoreCategory,loadBodies:typeof getSeriesBodyTypes=getSeriesBodyTypes):Promise<Map<string,string>>{
 const notes=new Map<string,string>();
 try{
  const listed=await getListedCategoryModelIds(brandId,category);
  const series=group.models.filter(member=>listed.has(member.id)).map(member=>({id:member.id,name:member.name}));
  if(series.length<2)return notes;
  const [fits,bodies]=await Promise.all([
   cardSeriesFits(cards.map(card=>card.id),series.map(member=>member.id)),
   loadBodies(group.models.map(member=>member.id)).catch(error=>{
    console.error("Series body types could not be loaded",error);
    return new Map<string,string>();
   }),
  ]);
  const named=series.map(member=>({...member,body:bodies.get(member.id)}));
  const unit=group.models.map(member=>({body:bodies.get(member.id)}));
  for(const [id,fitted] of fits){
   const note=partialSeriesNote(named,fitted,unit);
   if(note)notes.set(id,note);
  }
 }catch(error){
  console.error("Series notes could not be loaded",error);
 }
 return notes;
}

/**
 * The generation list of a make × category page (#1706, every category but the root since #1709): the make's units with a
 * listed product in the category, as the sections of the make page, linking to the unit × category pages. Empty for the root category (it would repeat the make
 * page) and when the read takes longer than `categoryModelsBudgetMs` or fails: the page renders without it, and a slow
 * read keeps filling the cache for the next visit (a timed-out or shed read is remembered as empty for a minute, #1709).
 * A generation-pick category's title keeps the "<make> modeline göre <parts>" frame; the other categories' blocks are
 * collapsed below the products and read "<Parts> için <make> modelini seç" (category names like "Isıtma ve havalandırma"
 * or "Diğer anahtarlar" do not fit the first frame).
 */
export async function categoryModelSections(make:{id:string},makeName:string,category:StoreCategory,parts:string):Promise<VehicleModelSection[]>{
 if(category.id===legacyCategoryIds["yedek-parca"])return [];
 // A pick category's list opens above the products and names the make first; every other one is a collapsed block below them.
 const upper=(text:string)=>text.charAt(0).toLocaleUpperCase("tr")+text.slice(1);
 const titles=generationPickCategory(category)
  ?{cars:`${makeName} modeline göre ${parts}`,motorcycles:`${makeName} motosiklet modeline göre ${parts}`}
  :{cars:upper(`${parts} için ${makeName} modelini seç`),motorcycles:upper(`${parts} için ${makeName} motosiklet modelini seç`)};
 const load=(async()=>{
  const [groups,listed,motorcycles]=await Promise.all([getVehicleModelGroups(make.id),getListedCategoryModelIds(make.id,category),getMotorcycleModelIds(make.id)]);
  return vehicleModelSections(makeName,groups.filter(group=>group.models.some(member=>listed.has(member.id))),motorcycles,
   titles);
 })();
 return withinBudget(load,categoryModelsBudgetMs,[],reason=>{
  if(reason instanceof BudgetExceeded)console.warn(`Category models over budget: make=${make.id} category=${category.slug}`);
  else if(isLoadShed(reason))console.warn(`Category models shed: make=${make.id} category=${category.slug}`);
  else console.error("Category models could not be loaded",reason);
 });
}
