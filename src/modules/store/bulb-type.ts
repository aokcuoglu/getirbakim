// Measured on dev (#1726): 258 listed products in the 1074 subtree, 192 with "Lamp Type", "Bulb Type" unused (kept as a harmless fallback).
// The bulb type (H7, H4, W5W…) of a bulb product card (#1726). Pure and client-safe; spec values only, never the title or part number.
import type {StoreCategory} from "./category-tree";

/** The bulbs category (1074 and its subtree); the card shows the type only there. */
export const bulbCategoryId=1074;
export const bulbCategory=(category:Pick<StoreCategory,"path">)=>category.path.includes(bulbCategoryId);

const slashCodes=["W21/5W","P21/5W","P21/4W","PY21/5W","P27/7W","H27W/1","H27W/2"];
const codes=new Set([
 "H1","H2","H3","H4","H6W","H7","H8","H9","H10","H11","H13","H15","H16","H18","H19","H21W","H27W","HB3","HB4","HB5","HIR2","HS1","HY21W",
 "D1S","D2S","D3S","D4S","D1R","D2R","D3R","D4R","D5S","D8S",
 "W3W","W5W","W16W","W21W","WY5W","WY16W","WY21W","P21W","P27W","PY21W","PY24W","PS19W","PS24W","PSY24W","R2","R5W","R10W","RY10W","C5W","C10W","T4W",
 ...slashCodes,
]);
/** Lamp Type is read first, then Bulb Type; each key is parsed strictly on its own. */
const keys=["lamp type","bulb type"];
/** The one family a single value may list in full (H8 / H11 / H16 share a fitting). */
const family=new Set(["H8","H11","H16"]);

function parseValue(value:string):string|null{
 const found:string[]=[];
 // Slash codes survive the split on "/"; a bracketed base code ("H7 (PX26d)", "D1S (gas discharge lamp)") is dropped.
 let text=value.toUpperCase().replace(/\([^)]*\)/g," ");
 for(const code of slashCodes)text=text.replaceAll(code,code.replace("/","\u0000"));
 for(const part of text.split(/[,/;]/)){
  const token=part.replace(/\s+/g,"").replaceAll("\u0000","/");
  // Descriptive words ("longer service life", "Halogen") carry no digit and are ignored; any token with a digit must be a known code.
  if(!/\d/.test(token))continue;
  if(!codes.has(token))return null;
  if(!found.includes(token))found.push(token);
 }
 if(found.length===0)return null;
 if(found.length>2&&!(found.length===3&&found.every(code=>family.has(code))))return null;
 return found.join(" / ");
}

/** The canonical type codes ("H7", "H4 / H7") from the Lamp Type, else the Bulb Type spec; null when neither key parses to 1-2 known codes (3 only for H8 / H11 / H16). */
export function bulbTypeFromSpecifications(specifications:[string,string][]):string|null{
 for(const key of keys){
  for(const [name,value] of specifications){
   if(name.trim().toLowerCase()!==key)continue;
   const type=parseValue(value);
   if(type)return type;
  }
 }
 return null;
}
