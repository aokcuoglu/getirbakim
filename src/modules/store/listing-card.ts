// Listing card rules (#878), pure so both the server card and the tests use them.
import type {Account} from "@/modules/auth/session";
import type {CatalogProduct} from "./catalog";
import type {CatalogProductImage} from "./product-enrichment";
import type {ManufacturerLogo} from "./manufacturer-logos";
import {money,servicePrice} from "./money";
import {displaySpecifications,translateSpecificationValue,type CardSpecification} from "./specification-translations";
import {campaignEndText,listPrice,saleUntil} from "./best-offer";
import {campaignWindowText,shownReference} from "./discount-rule";
import {brandedPartName,shopperPartName,vehicleFitLine,vehiclePartTitle} from "./shopper-name";
import {productPath} from "@/modules/seo/product-path";
import {catalogPath,categoryPath} from "@/modules/seo/paths";

/** A stock label "Stokta · Siparişten sonra teyit edilir" splits into the status and its note at the first " · ". */
export function stockLabelParts(label:string):{status:string;note?:string}{
 const at=label.indexOf(" · ");
 return at<0?{status:label}:{status:label.slice(0,at),note:label.slice(at+3)};
}

/**
 * The card's fit badge: "match" when linked to the garage vehicle's engine type; "listed" for a vehicle-specific part
 * while no vehicle could be checked; none when the garage vehicle was checked and the part is not linked to it.
 */
export function cardFitBadge({fitsVehicle,vehicleSpecific,vehicleChecked}:{fitsVehicle:boolean;vehicleSpecific:boolean;vehicleChecked:boolean}):"match"|"listed"|null{
 if(fitsVehicle)return "match";
 if(vehicleChecked)return null;
 return vehicleSpecific?"listed":null;
}

/** DESIGN.md: consumers start in the card grid, approved service accounts in the list. */
export function defaultListingView(account:Pick<Account,"role"|"approved">|null):"list"|"grid"{
 return account?.approved&&account.role==="service"?"list":"grid";
}

/**
 * What a listing card shows, as finished strings (#1212): the client card renders it without dates, number formats or
 * the name dictionary, and the props stay small. Optional fields are left out rather than sent as undefined.
 */
export type ListingCardModel={
 id:string;
 /** The offer the cart adds: a grouped listing's chosen offer, else the product. */
 purchaseId:string;
 /** `name` is the shopper's part name (#1844), `title` the card title: the part name, with the vehicle before it on a vehicle page or for a product that fits the garage vehicle (#1936). */
 name:string;href:string;title:string;brand:string;
 logo?:ManufacturerLogo;image?:string;art?:string;
 /** The REPXPERT brand class (Premium, Budget, …) and its Turkish label. */
 brandClass?:string;brandClassLabel?:string;
 fit:"match"|"listed"|null;
 /** "‹araç› ile uyumlu", only when the product is linked to the garage vehicle's engine type and the title does not name the vehicle (#1864, #1936). */
 fitLine?:string;
 /** "Yalnız: <series>" when the product fits only some of a model page unit's series (#1702). */
 seriesNote?:string;
 /** The bulb type ("H7") on a bulb category card (#1726). */
 bulbType?:string;
 card:CardSpecification[];
 /** The formatted price, or the reason there is none. */
 price:string;priceMuted:boolean;
 /** The lowest price of the 10 days before a running campaign (#1872), struck through; never for a service account. */
 regular?:string;
 hasPrice:boolean;
 /** An approved service account's price ("Servisine özel fiyat"). */
 discounted:boolean;
 campaignEnd?:string;
 /** "‹başlangıç› – ‹bitiş›" of the campaign whose reference price is shown (#1872). */
 campaignWindow?:string;
 unavailable:boolean;available:boolean;
 stock:{status:string;note?:string};
 maxQuantity:number;
 demo:boolean;
};
type CardDetails={specifications:[string,string][];card:CardSpecification[];vehicleSpecific:boolean;partNumber:string;curatedName?:string;categoryId?:number};

/**
 * The card of a listing row. `discountPercent` is set only for an approved service account (its prices; 0 still marks
 * the price as the service's own). `art` is the category's drawing when there is no image.
 */
export function listingCardModel({product:p,details,image,logo,discountPercent,art,fitsVehicle=false,vehicleChecked=false,seriesNote,bulbType,categoryName,titleVehicle,pageVehicle}:{
 product:CatalogProduct;details?:CardDetails;image?:CatalogProductImage;logo?:ManufacturerLogo;discountPercent?:number;art?:string;
 fitsVehicle?:boolean;vehicleChecked?:boolean;seriesNote?:string;bulbType?:string;
 /** The product's category name (its enrichment's leaf) and the garage vehicle its fit line names (#1864). */
 categoryName?:string;titleVehicle?:string|null;
 /** The vehicle a model page or model × category page is about ("Renault Clio 5 (2019–)"); every card of it names it (#1936). */
 pageVehicle?:string;
}):ListingCardModel{
 const partName=shopperPartName(p,{curatedName:details?.curatedName,categoryName});
 const titleVehicleName=pageVehicle??(fitsVehicle&&titleVehicle?titleVehicle:null);
 const discounted=discountPercent!==undefined,discount=discountPercent??0;
 const specifications=details?.specifications??([["Üretici",p.display_brand],...(p.oem?[["OEM",p.oem]]:[])] as [string,string][]);
 // The card's rows: raw key plus Turkish label and value, translated on the server (#700).
 const card=details?.card??displaySpecifications(specifications);
 const brandClass=details?.specifications.find(s=>s[0]==="Brand class")?.[1];
 const priceMuted=Boolean(p.unavailable)||p.price_kurus===null;
 // No supplier sells it now (#475): no price, a link to the product page's "Gelince haber ver" form instead of stock. The
 // view's label says why: "Şu an tedarik edilemiyor", or "Stok bilgisi bekleniyor" for a price-list-only code (#1068).
 const price=p.unavailable?p.stock_label:p.price_kurus===null?"Fiyat bilgisi güncelleniyor":money(servicePrice(p.price_kurus,discount));
 // A running campaign (#580) shows its end date. The struck-through price is only the lowest price of the 10 days before
 // the campaign began, from an open discount (Yönetmelik m.14(3), #1887, #1872); a service account's own price has none.
 const reference=priceMuted?null:shownReference(p,{discountPercent:discount});
 const campaignEnd=priceMuted||reference||listPrice(p)===null?null:saleUntil(p);
 return {
  id:p.id,purchaseId:p.offer_id??p.id,name:partName,href:productPath(p),
  // No manufacturer part number and no brand on a card (#1844); the vehicle leads the title (#1936), so then there is no fit line.
  title:vehiclePartTitle(partName,titleVehicleName),brand:p.display_brand,
  ...(!titleVehicleName&&fitsVehicle&&vehicleFitLine(titleVehicle)&&{fitLine:vehicleFitLine(titleVehicle) as string}),
  ...(logo&&{logo}),...(image&&{image:image.src}),...(art&&{art}),
  ...(brandClass&&{brandClass,brandClassLabel:translateSpecificationValue(brandClass)}),
  fit:cardFitBadge({fitsVehicle,vehicleSpecific:Boolean(details?.vehicleSpecific),vehicleChecked}),
  ...(seriesNote&&{seriesNote}),
  ...(bulbType&&{bulbType}),
  card,price,priceMuted,
  ...(reference&&{regular:money(reference.referenceKurus)}),
  hasPrice:p.price_kurus!==null,discounted,
  ...(campaignEnd&&{campaignEnd:campaignEndText(campaignEnd)}),
  ...(reference&&{campaignWindow:campaignWindowText(reference.since,reference.until)}),
  unavailable:Boolean(p.unavailable),available:p.available,stock:stockLabelParts(p.stock_label),maxQuantity:p.max_quantity,
  demo:p.supplier==="demo",
 };
}

/** A home page card as finished strings (#1212): no price formatting or name dictionary on the client. */
export type HomeProductCardModel={
 href:string;
 /** The shopper's part name without the brand (the title line); `title` is branded (image alt, link title). */
 name:string;title:string;image?:string;categoryHref:string;categoryName:string;
 /** The brand row above the name; left out when the brand is unknown. */
 brand?:string;logo?:ManufacturerLogo;
 /** Instead of a price: why there is none, linked to the product page's form when it can be requested. */
 note?:{text:string;href?:string};
 amount?:string;
 /** The lowest price of the 10 days before a running campaign (#1872), struck through, and the campaign's dates. */
 regular?:string;campaignWindow?:string;
};

/** A home page card; `discountPercent` is an approved service account's discount (0 for everyone else, who sees a campaign's reference price). */
export function homeCardModel({product,image,category,discountPercent=0,logo}:{
 product:CatalogProduct;image?:CatalogProductImage;partNumber?:string;category?:{name:string;slug:string};discountPercent?:number;logo?:ManufacturerLogo;
}):HomeProductCardModel{
 // The brand and the shopper's part name, no part number (#1844): the card shows the name under a brand row (#1865).
 const name=shopperPartName(product),title=brandedPartName(name,product.display_brand);
 const href=productPath(product);
 const reference=product.unavailable?null:shownReference(product,{discountPercent});
 return {
  href,name,title,...(image&&{image:image.src}),
  ...(product.display_brand!=="Belirtilmemiş"&&{brand:product.display_brand,...(logo&&{logo})}),
  categoryHref:category?categoryPath(category.slug):catalogPath,categoryName:category?.name??"Yedek parçalar",
  ...(product.unavailable?{note:{text:product.stock_label+" · Gelince haber ver",href:href+"#haber-ver"}}
   :product.price_kurus===null?{note:{text:"Fiyat bilgisi güncelleniyor"}}
   :{amount:money(servicePrice(product.price_kurus,discountPercent))}),
  ...(reference&&{regular:money(reference.referenceKurus),campaignWindow:campaignWindowText(reference.since,reference.until)}),
 };
}
