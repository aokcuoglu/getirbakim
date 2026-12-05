// The bulb type (H7, H4, W5W…) of a bulb product card (#1726). Pure and client-safe; spec values only, never the title or part number.
import type {StoreCategory} from "./category-tree";

/** The bulbs category (1074 and its subtree); the card shows the type only there. */
export const bulbCategoryId=1074;
export const bulbCategory=(category:Pick<StoreCategory,"path">)=>category.path.includes(bulbCategoryId);

const slashCodes=["W21/5W","P21/5W","P21/4W"];
const codes=new Set([
 "H1","H2","H3","H4","H6W","H7","H8","H9","H10","H11","H13","H15","H16","H18","H19","H21W","HB3","HB4","HIR2","HY21W",
 "D1S","D2S","D3S","D4S","D1R","D2R","D3R","D4R","D5S","D8S",
 "W3W","W5W","W16W","W21W","WY5W","WY21W","P21W","PY21W","PY24W","PS19W","R5W","R10W","C5W","C10W","T4W",
 ...slashCodes,
]);
const keys=new Set(["lamp type","bulb type"]);

/** The canonical type codes ("H7", "H4 / H7") from the Lamp Type / Bulb Type specs; null when any token is unknown or there are over 2 types. */
export function bulbTypeFromSpecifications(specifications:[string,string][]):string|null{
 const found:string[]=[];
 for(const [key,value] of specifications){
  if(!keys.has(key.trim().toLowerCase()))continue;
  // Slash codes survive the split on "/"; a bracketed base code ("H7 (PX26d)") is dropped.
  let text=value.toUpperCase().replace(/\([^)]*\)/g," ");
  for(const code of slashCodes)text=text.replaceAll(code,code.replace("/","\u0000"));
  for(const part of text.split(/[,/;]/)){
   const token=part.replace(/\s+/g,"").replace("\u0000","/");
   if(!token)continue;
   if(!codes.has(token))return null;
   if(!found.includes(token))found.push(token);
  }
 }
 return found.length>0&&found.length<=2?found.join(" / "):null;
}
