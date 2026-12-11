import assert from "node:assert/strict";
import test from "node:test";
import {cardFitBadge,defaultListingView,homeCardModel,listingCardModel,stockLabelParts} from "../src/modules/store/listing-card";
import {bulbCategory,bulbTypeFromSpecifications} from "../src/modules/store/bulb-type";
import {unconfirmedStockLabel} from "../src/modules/seo/structured-data";
import {money} from "../src/modules/store/money";
import {campaignEndText} from "../src/modules/store/best-offer";
import {campaignWindowText} from "../src/modules/store/discount-rule";
import type {CatalogProduct} from "../src/modules/store/catalog";

test("a stock label splits into its status and note at the first separator", () => {
  assert.deepEqual(stockLabelParts(unconfirmedStockLabel),{status:"Stokta",note:"Siparişten sonra teyit edilir"});
  assert.deepEqual(stockLabelParts("Tedarikçide mevcut"),{status:"Tedarikçide mevcut"});
  assert.deepEqual(stockLabelParts("A · B · C"),{status:"A",note:"B · C"});
});

test("the fit badge follows the garage vehicle check", () => {
  assert.equal(cardFitBadge({fitsVehicle:true,vehicleSpecific:true,vehicleChecked:true}),"match");
  // Checked against the garage vehicle and not linked to it: no badge rather than a generic one.
  assert.equal(cardFitBadge({fitsVehicle:false,vehicleSpecific:true,vehicleChecked:true}),null);
  assert.equal(cardFitBadge({fitsVehicle:false,vehicleSpecific:true,vehicleChecked:false}),"listed");
  assert.equal(cardFitBadge({fitsVehicle:false,vehicleSpecific:false,vehicleChecked:false}),null);
});

test("approved service accounts start in the list, everyone else in the grid", () => {
  assert.equal(defaultListingView(null),"grid");
  assert.equal(defaultListingView({role:"service",approved:true}),"list");
  assert.equal(defaultListingView({role:"service",approved:false}),"grid");
  assert.equal(defaultListingView({role:"admin",approved:true}),"grid");
  assert.equal(defaultListingView({role:"customer",approved:true}),"grid");
});

// #1212: the client card gets finished strings; prices, discount and campaign texts are decided here on the server.
const product=(over:Partial<CatalogProduct>={}):CatalogProduct=>({
 id:"11111111-1111-4111-8111-111111111111",supplier:"dinamik",code:"0 986 452 041",name:"YAĞ FİLTRESİ",brand:"BOSCH",description:"",
 updated_at:new Date("2026-11-01T00:00:00Z"),category:"filtre",price_kurus:100_000,stock:5,oem:"",source:"supplier",available:true,
 max_quantity:5,stock_label:unconfirmedStockLabel,pricing_snapshot:{},display_brand:"BOSCH",display_code:"0 986 452 041",name_overridden:false,
 ...over,
});

test("a consumer sees the price, a service account its discounted price", () => {
  const consumer=listingCardModel({product:product()});
  assert.equal(consumer.price,money(100_000));
  assert.equal(consumer.discounted,false);
  assert.equal(consumer.priceMuted,false);
  assert.equal(consumer.hasPrice,true);
  const service=listingCardModel({product:product(),discountPercent:10});
  assert.equal(service.price,money(90_000));
  assert.equal(service.discounted,true);
  // An approved service account without a discount still sees "Servisine özel fiyat".
  assert.equal(listingCardModel({product:product(),discountPercent:0}).discounted,true);
});

test("a running campaign names its end and strikes nothing without a lawful reference (#1887)", () => {
  const sale=product({pricing_snapshot:{price_kind:"sale",list_price_kurus:150_000,sale_until:"2026-12-31T20:59:00Z"}});
  const model=listingCardModel({product:sale,discountPercent:10});
  assert.ok(!("regular" in model)&&!("campaignWindow" in model));
  assert.equal(model.price,money(90_000));
  assert.equal(model.campaignEnd,campaignEndText(new Date("2026-12-31T20:59:00Z")));
  assert.ok(!("campaignEnd" in listingCardModel({product:product()})));
  assert.ok(!("regular" in listingCardModel({product:sale})));
});

test("a campaign with an open discount shows the reference and its window, not a service price (#1872)", () => {
  const until=new Date(Date.now()+5*86_400_000);
  const sale=product({price_kurus:90_000,pricing_snapshot:{price_kind:"sale",list_price_kurus:150_000,sale_until:until.toISOString()},discount:{referenceKurus:120_000,since:"2026-12-10"}});
  const model=listingCardModel({product:sale});
  assert.equal(model.regular,money(120_000));
  assert.equal(model.campaignWindow,campaignWindowText("2026-12-10",until));
  assert.ok(!("campaignEnd" in model));
  const service=listingCardModel({product:sale,discountPercent:10});
  assert.ok(!("regular" in service)&&!("campaignWindow" in service));
  assert.equal(service.campaignEnd,campaignEndText(until));
  const open=product({price_kurus:90_000,pricing_snapshot:{price_kind:"sale",list_price_kurus:150_000},discount:{referenceKurus:120_000,since:"2026-12-10"}});
  assert.ok(!("regular" in listingCardModel({product:open})));
});

test("an unavailable product shows its label, no price and no campaign", () => {
  const model=listingCardModel({product:product({unavailable:true,available:false,stock_label:"Şu an tedarik edilemiyor",
    pricing_snapshot:{price_kind:"sale",list_price_kurus:150_000}})});
  assert.equal(model.price,"Şu an tedarik edilemiyor");
  assert.equal(model.unavailable,true);
  assert.equal(model.priceMuted,true);
  assert.ok(!("regular" in model));
});

test("a product without a price says the price is being updated", () => {
  const model=listingCardModel({product:product({price_kurus:null})});
  assert.equal(model.price,"Fiyat bilgisi güncelleniyor");
  assert.equal(model.priceMuted,true);
  assert.equal(model.hasPrice,false);
});

test("without details the card lists the maker and the OEM number", () => {
  const model=listingCardModel({product:product({oem:"1234567"})});
  assert.deepEqual(model.card.map(row=>row.key),["Üretici","OEM"]);
  assert.deepEqual(listingCardModel({product:product()}).card.map(row=>row.key),["Üretici"]);
  assert.equal(model.fit,null);
  assert.equal(model.stock.status,"Stokta");
});

test("the cart adds the listing's chosen offer, else the product", () => {
  assert.equal(listingCardModel({product:product()}).purchaseId,"11111111-1111-4111-8111-111111111111");
  assert.equal(listingCardModel({product:product({offer_id:"22222222-2222-4222-8222-222222222222"})}).purchaseId,"22222222-2222-4222-8222-222222222222");
});

test("the model is plain data for the client card", () => {
  const model=listingCardModel({product:product({pricing_snapshot:{price_kind:"sale",list_price_kurus:150_000,sale_until:"2026-12-31T20:59:00Z"}}),
    image:{src:"/media/p.webp",width:240,height:240},logo:{src:"/media/l.webp",width:84,height:28},art:"filter",discountPercent:5,
    details:{specifications:[["Brand class","Premium"]],card:[{key:"Brand class",label:"Marka sınıfı",value:"Premium"}],vehicleSpecific:true,partNumber:"0986452041"}});
  assert.deepEqual(structuredClone(model),model);
  assert.deepEqual(JSON.parse(JSON.stringify(model)),model);
  assert.equal(model.image,"/media/p.webp");
  assert.equal(model.brandClass,"Premium");
  assert.equal(model.fit,"listed");
  assert.ok(model.href.startsWith("/urun/"));
});

test("a home card shows a consumer's price under its category", () => {
  const model=homeCardModel({product:product(),category:{name:"Filtreler",slug:"filtre"},image:{src:"/media/p.webp",width:180,height:180}});
  assert.equal(model.amount,money(100_000));
  assert.equal(model.categoryName,"Filtreler");
  assert.equal(model.categoryHref,"/kategori/filtre");
  assert.equal(model.image,"/media/p.webp");
  assert.equal(model.note,undefined);
  assert.ok(!("regular" in model));
  assert.ok(model.href.startsWith("/urun/") && model.title.includes("BOSCH"));
  assert.deepEqual(homeCardModel({product:product()}).categoryName,"Yedek parçalar");
});

test("a home card names the part under a brand row; the title stays branded (#1865)",()=>{
  const logo={src:"/media/brands/bosch.svg",width:80,height:24};
  const model=homeCardModel({product:product(),logo});
  assert.equal(model.brand,"BOSCH");
  assert.deepEqual(model.logo,logo);
  assert.ok(model.title.includes("BOSCH")&&!model.name.includes("BOSCH"));
  const unknown=homeCardModel({product:product({display_brand:"Belirtilmemiş"}),logo});
  assert.equal(unknown.brand,undefined);
  assert.equal(unknown.logo,undefined);
});

test("a home card discounts a service account's price and strikes the lawful reference for everyone else (#1872)", () => {
  const until=new Date(Date.now()+5*86_400_000);
  const sale=product({price_kurus:90_000,pricing_snapshot:{price_kind:"sale",list_price_kurus:150_000,sale_until:until.toISOString()},discount:{referenceKurus:120_000,since:"2026-12-10"}});
  const service=homeCardModel({product:sale,discountPercent:10});
  assert.equal(service.amount,money(81_000));
  assert.ok(!("regular" in service)&&!("campaignWindow" in service));
  const shopper=homeCardModel({product:sale});
  assert.deepEqual([shopper.amount,shopper.regular,shopper.campaignWindow],[money(90_000),money(120_000),campaignWindowText("2026-12-10",until)]);
  assert.ok(!("regular" in homeCardModel({product:product({pricing_snapshot:{price_kind:"sale",list_price_kurus:150_000}})})));
  assert.deepEqual(structuredClone(shopper),shopper);
});

test("an unavailable home card links to the notify form instead of a price", () => {
  const model=homeCardModel({product:product({unavailable:true,available:false,stock_label:"Şu an tedarik edilemiyor",pricing_snapshot:{price_kind:"sale",list_price_kurus:150_000}})});
  assert.deepEqual(model.note,{text:"Şu an tedarik edilemiyor · Gelince haber ver",href:model.href+"#haber-ver"});
  assert.equal(model.amount,undefined);
  assert.ok(!("regular" in model));
  assert.deepEqual(homeCardModel({product:product({price_kurus:null})}).note,{text:"Fiyat bilgisi güncelleniyor"});
});

test("a series note passes through and is absent without one (#1702)", () => {
 assert.equal(listingCardModel({product:product(),seriesNote:"Yalnız: Clio IV Grandtour"}).seriesNote,"Yalnız: Clio IV Grandtour");
 assert.equal("seriesNote" in listingCardModel({product:product()}),false);
 assert.equal("seriesNote" in listingCardModel({product:product(),seriesNote:undefined}),false);
});

test("the bulb type comes from the spec only and stays strict", () => {
  const lamp=(value:string,key="Lamp Type"):[string,string][]=>[[key,value]];
  assert.equal(bulbTypeFromSpecifications(lamp("H7")),"H7");
  assert.equal(bulbTypeFromSpecifications(lamp("h4")),"H4");
  assert.equal(bulbTypeFromSpecifications(lamp("H7 (PX26d)")),"H7");
  assert.equal(bulbTypeFromSpecifications(lamp("H4, H7","bulb type")),"H4 / H7");
  assert.equal(bulbTypeFromSpecifications(lamp("H7/H7")),"H7");
  assert.equal(bulbTypeFromSpecifications(lamp("W21/5W")),"W21/5W");
  assert.equal(bulbTypeFromSpecifications(lamp("P21/5W; W5W")),"P21/5W / W5W");
  assert.equal(bulbTypeFromSpecifications(lamp("H7, X9Z")),null);
  assert.equal(bulbTypeFromSpecifications(lamp("Halogen")),null);
  assert.equal(bulbTypeFromSpecifications(lamp("H7","Socket")),null);
  assert.equal(bulbTypeFromSpecifications([]),null);
  assert.equal(bulbTypeFromSpecifications(lamp("H1, H4, H7")),null);
  assert.equal(bulbTypeFromSpecifications(lamp("D1S (gas discharge lamp)")),"D1S");
  assert.equal(bulbTypeFromSpecifications(lamp("H8, H11, H16")),"H8 / H11 / H16");
  assert.equal(bulbTypeFromSpecifications(lamp("H7, H8, H11")),null);
  assert.equal(bulbTypeFromSpecifications(lamp("PY21/5W")),"PY21/5W");
  assert.equal(bulbTypeFromSpecifications(lamp("H27W/2")),"H27W/2");
  assert.equal(bulbTypeFromSpecifications(lamp("HS1")),"HS1");
  assert.equal(bulbTypeFromSpecifications([["Lamp Type","H7"],["Bulb Type","Halogen"]]),"H7");
  assert.equal(bulbTypeFromSpecifications([["Lamp Type","Halogen"],["Bulb Type","H4"]]),"H4");
  assert.equal(bulbTypeFromSpecifications([["Lamp Type","H1, H4, H7"],["Bulb Type","H3"]]),"H3");
  assert.equal(bulbTypeFromSpecifications([["Lamp Type","H4"],["Bulb Type","H7"]]),"H4");
  // Real dev values (#1726), each with its expected result.
  const real:[string,string|null][]=[["H4","H4"],["H7","H7"],["H1","H1"],["H11","H11"],["D1S (gas discharge tube)","D1S"],["D3S (Gas Discharge Lamp)","D3S"],["HB4","HB4"],["PY21W","PY21W"],["HIR2","HIR2"],["H3","H3"],["D2S (gas discharge tube)","D2S"],["D2R (gas discharge tube)","D2R"],["R10W","R10W"],["HB3","HB3"],["T4W","T4W"],["RY10W","RY10W"],["HS1","HS1"],["LED",null],["W21W","W21W"],["P21W","P21W"],["H7, longer service life","H7"],["W5W","W5W"],["H6W","H6W"],["longer service life (vibration-proof)",null],["WY5W","WY5W"],["WY16W","WY16W"],["D4S (Gas Discharge Lamp)","D4S"],["WY21W","WY21W"],["longer service life",null],["R2 (Bilux)","R2"],["P21/5W","P21/5W"],["PSY24W","PSY24W"],["Ball-shaped lamp",null],["H8","H8"],["Miniature halogen lamp",null],["PS24W","PS24W"],["H21W","H21W"],["Halogen, R2 (Bilux)","R2"],["P21W, Ball-shaped lamp","P21W"]];
  for(const [value,expected] of real)assert.equal(bulbTypeFromSpecifications(lamp(value)),expected,value);
  assert.equal(bulbCategory({path:[895,1074]}),true);
  assert.equal(bulbCategory({path:[895]}),false);
});

test("the bulb type is on the card model only when given", () => {
  assert.equal(listingCardModel({product:product(),bulbType:"H7"}).bulbType,"H7");
  assert.equal("bulbType" in listingCardModel({product:product()}),false);
});

// The card imports SVG art, which tsx cannot load: its markup is pinned from the source, the model from listingCardModel.
test("a catalog card prints the brand row: logo, wordmark or an aligned placeholder; the grid hides the specs (#1865)",async()=>{
  const {readFileSync}=await import("node:fs");
  const logo={src:"/media/brands/bosch.svg",width:80,height:24};
  assert.deepEqual(listingCardModel({product:product(),logo}).logo,logo);
  assert.equal(listingCardModel({product:product()}).brand,"BOSCH");
  assert.equal(listingCardModel({product:product({display_brand:"Belirtilmemiş"})}).brand,"Belirtilmemiş");
  const card=readFileSync(new URL("../src/components/catalog-product-card.tsx",import.meta.url),"utf8");
  assert.match(card,/m\.brand==="Belirtilmemiş"\?<span className="product-card-brand" aria-hidden="true"\/>:<ManufacturerBadge brand=\{m\.brand\} logo=\{m\.logo\} className="product-card-brand" imageClassName="product-card-brand-logo"\/>/);
  assert.match(card,/\{m\.brandClass&&<div className="product-card-labels">/);
  const css=readFileSync(new URL("../src/app/catalog-card.css",import.meta.url),"utf8");
  assert.match(css,/\.product-card-specs \{ @apply group-data-\[view=grid\]\/listing:hidden /);
});
