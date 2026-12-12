"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { vehicleSchema, chooseVehicle, forgetVehicle, savedVehicles, currentVehicle, vehicleKey } from "@/modules/store/garage";
import { getVehicleBrands, getVehicleModels, savedCatalogVehicle, savedVehicleImage } from "@/modules/store/vehicle-catalog.server";
import { vehicleModelFamilies } from "@/modules/store/vehicle-catalog";
import { familiesForYear } from "@/modules/store/vehicle-picker";
import { garageLandingPath } from "@/modules/store/garage-landing.server";
import { garageFormChange } from "@/modules/store/garage-form";
import { shownVehicle } from "@/modules/store/vehicle-label";
import type { GarageVehicle } from "@/modules/store/garage";
import type { ShownVehicle, VehicleImage } from "@/modules/store/vehicle-catalog";

const fromSchema=z.string().max(300).optional();
/** The page a vehicle change lands on (#1936); a failed lookup never fails the save, the visitor just stays. */
async function landing(from: string|undefined, vehicle: GarageVehicle) {
 const parsed=fromSchema.safeParse(from);
 if(!parsed.success||!parsed.data) return {};
 try{
  const path=await garageLandingPath({from:parsed.data,vehicle});
  return path ? {path} : {};
 }catch(error){
  console.error("Garage landing path could not be read",error);
  return {};
 }
}
/** `from` is the pathname the change was made on; the result's `path`, when set, is the page to show next (#1936). */
export async function selectCatalogVehicle(vehicleId: string, year: number, from?: string) {
 const vehicle=await savedCatalogVehicle(vehicleId,year);
 if(!vehicle) return {error:"Araç ve model yılını kontrol et."};
 const parsed=vehicleSchema.safeParse(vehicle);
 if(!parsed.success) return {error:"Araç bilgileri kaydedilemedi."};
 await chooseVehicle(parsed.data);
 return {success:true,...await landing(from,parsed.data)};
}
/** Saves a make, model family and model year without an engine; products are not narrowed by engine then. */
export async function selectFamilyVehicle(brandId: string, familyKey: string, year: number, from?: string) {
 if(!Number.isInteger(year) || familyKey.length>60) return {error:"Araç ve model yılını kontrol et."};
 const [brand,models]=await Promise.all([getVehicleBrands().then(all=>all.find(item=>item.id===brandId)),getVehicleModels(brandId)]);
 const family=brand && models ? familiesForYear(vehicleModelFamilies(models),year,new Date().getFullYear()).find(item=>item.key===familyKey) : undefined;
 if(!brand || !family) return {error:"Araç ve model yılını kontrol et."};
 const parsed=vehicleSchema.safeParse({make:brand.name,model:family.name,year});
 if(!parsed.success) return {error:"Araç bilgileri kaydedilemedi."};
 await chooseVehicle(parsed.data);
 return {success:true,...await landing(from,parsed.data)};
}
/** Removes the active vehicle from the garage. */
export async function clearCatalogVehicle() {
 const active=await currentVehicle();
 if(active) await forgetVehicle(vehicleKey(active));
}
export type ShownGarageEntry=ShownVehicle&{key:string;image?:VehicleImage|null};
/** The saved vehicles with their display labels (#689); each keeps its stored make and model and its key. */
export async function garageVehicles(): Promise<{signedIn:boolean;vehicles:ShownGarageEntry[];activeKey:string|null}> {
 const [saved,active]=await Promise.all([savedVehicles(),currentVehicle()]);
 // Each entry carries its picture (the type's, or the first match for make, model and year); a failed read leaves it out.
 const vehicles=await Promise.all(saved.vehicles.map(async entry=>({...shownVehicle(entry),image:await savedVehicleImage(entry).catch(()=>null)})));
 return {...saved,vehicles,activeKey:active ? vehicleKey(active) : null};
}
const keySchema=z.string().min(1).max(200);
export async function switchGarageVehicle(key: string, from?: string) {
 const vehicle=keySchema.safeParse(key).success ? (await savedVehicles()).vehicles.find(v=>v.key===key) : undefined;
 if(!vehicle) return {error:"Araç garajında bulunamadı."};
 const {key:_key,...rest}=vehicle;void _key;
 await chooseVehicle(rest);
 return {success:true,...await landing(from,rest)};
}
export async function removeGarageVehicle(key: string) {
 if(!keySchema.safeParse(key).success) return {error:"Araç garajında bulunamadı."};
 await forgetVehicle(key);
 return {success:true};
}
export async function saveVehicle(form:FormData) {
 const parsed=vehicleSchema.pick({make:true,model:true,year:true}).safeParse(Object.fromEntries(form));
 if(!parsed.success) redirect("/garaj?error=1");
 const before=await currentVehicle(),change=garageFormChange(parsed.data,before);
 if(change.kind==="catalog-year") {
  if((await selectCatalogVehicle(change.vehicleId,change.year)).error) redirect("/garaj?error=1");
 } else {
  const checked=vehicleSchema.safeParse(change.kind==="keep" ? change.vehicle : {make:change.make,model:change.model,year:change.year});
  if(!checked.success) redirect("/garaj?error=1");
  await chooseVehicle(checked.data);
 }
 // The form edits the current vehicle: an edited one replaces its old garage entry instead of staying beside it.
 const after=await currentVehicle();
 if(before&&after&&vehicleKey(before)!==vehicleKey(after)) await forgetVehicle(vehicleKey(before));
 redirect("/garaj?saved=1");
}
export async function removeVehicle() { await clearCatalogVehicle();redirect("/garaj"); }
export async function switchVehicleForm(form:FormData) {
 const result=await switchGarageVehicle(String(form.get("key") ?? ""));
 redirect(result.error ? "/garaj?error=1" : "/garaj?saved=1");
}
export async function removeVehicleForm(form:FormData) {
 await removeGarageVehicle(String(form.get("key") ?? ""));redirect("/garaj");
}
