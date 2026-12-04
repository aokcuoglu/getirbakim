import "server-only";
import {cardSeriesFits,getListedCategoryModelIds} from "./catalog";
import {getStoreCategories} from "./categories";
import type {StoreCategory} from "./category-tree";
import {generationPickCategory,partialSeriesNote} from "./generation-pick";
import {vehicleBrandSlug,type VehicleUnitLink} from "./vehicle-catalog";
import {getVehicleBrands} from "./vehicle-catalog.server";
import {vehicleModelGroupYears,vehicleModelLabels,type VehicleModelGroup} from "./vehicle-model-groups";
import {getVehicleModelGroups} from "./vehicle-model-groups.server";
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
 * card partial). A failed read leaves the cards without notes.
 */
export async function listingSeriesNotes(cards:{id:string}[],group:VehicleModelGroup,brandId:string,category:StoreCategory):Promise<Map<string,string>>{
 const notes=new Map<string,string>();
 try{
  const listed=await getListedCategoryModelIds(brandId,category);
  const series=group.models.filter(member=>listed.has(member.id)).map(member=>({id:member.id,name:member.name}));
  if(series.length<2)return notes;
  const fits=await cardSeriesFits(cards.map(card=>card.id),series.map(member=>member.id));
  for(const [id,fitted] of fits){
   const note=partialSeriesNote(series,fitted);
   if(note)notes.set(id,note);
  }
 }catch(error){
  console.error("Series notes could not be loaded",error);
 }
 return notes;
}
