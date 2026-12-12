import type { CatalogQuery } from "@/modules/store/catalog-query";
import {assistantEnabled} from "@/modules/search/assistant";
import {AssistantAskLink} from "@/components/assistant-ask-link";
import {AssistantSearchSignal} from "@/components/assistant/assistant-search-signal";
import { Fragment } from "react";
import Link from "next/link";
import { minSearchLength } from "@/modules/search/min-length";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Breadcrumb,BreadcrumbItem,BreadcrumbLink,BreadcrumbList,BreadcrumbPage,BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { StoreIcon } from "@/components/site/store-icon";
import { after } from "next/server";
import { markListingWarm } from "@/lib/listing-warm-render";
import { recordSearch,shopperSearchRequest } from "@/modules/search/analytics";
import { typeNameFirstPage } from "@/modules/search/type-names";
import { browseProducts,isPlainSearch,catalogFacets,productsFittingVehicle,servicePrice,unverifiedCount,vehicleOwnFitCount,yearEngineNotes } from "@/modules/store/catalog";
import { fitmentVehicle } from "@/modules/store/fitment-level.server";
import { currentAccount } from "@/modules/auth/session";
import { currentVehicle } from "@/modules/store/garage";
import { garageModelQuery,listingGarageScope } from "@/modules/store/garage-model-scope";
import { garageModelPage } from "@/modules/store/garage-model-page.server";
import { garageCategoryLink } from "@/modules/store/garage-landing.server";
import { garageTitleVehicle } from "@/modules/store/shopper-vehicle.server";
import { GarageButton } from "@/components/garage/garage-button";
import { CatalogSidebar,CatalogResults,CatalogFilterSheet } from "@/components/catalog-controls";
import { CatalogActiveFilters } from "@/components/catalog-active-filters";
import { activeFilters,clearAllFilters,selectedAttributes } from "@/modules/store/catalog-filters";
import { withSelectedOptions } from "@/modules/store/specification-translations";
import { CatalogProduct } from "@/components/catalog-product";
import { getCatalogProductImages,getCatalogProductDetails } from "@/modules/store/product-enrichment";
import { getManufacturerLogos } from "@/modules/store/manufacturer-logos";
import {shownVehicle,vehicleText} from "@/modules/store/vehicle-label";
import {getVehicleBrands} from "@/modules/store/vehicle-catalog.server";
import {vehicleBrandSlug,popularVehicleMakes,type ShownVehicle,type VehicleBrand} from "@/modules/store/vehicle-catalog";
import {vehicleMakeLabel,vehicleModelCategoryLabels,vehicleModelGroupYears,vehicleModelLabels,withModelYears,type VehicleModelGroup} from "@/modules/store/vehicle-model-groups";
import {VehicleModelSummary} from "@/components/vehicle-model-summary";
import {VehicleModelList} from "@/components/vehicle-model-list";
import {VehicleModelListView} from "@/components/vehicle-model-list-view";
import {getStoreCategories} from "@/modules/store/categories";
import {getCategoryFitSettings,keepsIndependent} from "@/modules/store/category-fit-settings.server";
import {categoryFitRule,listingFitMode} from "@/modules/store/category-fit-settings";
import {categoryNameInText,categoryPath,sidebarCategoryBranch} from "@/modules/store/category-tree";
import {CatalogStickyFinder} from "@/components/catalog-sticky-finder";
import {CategoryCards} from "@/components/category-cards";
import {CatalogCategoryChips} from "@/components/catalog-category-chips";
import {defaultListingView} from "@/modules/store/listing-card";
import {VehicleOilBanner} from "@/components/vehicle-oil-banner";
import {getVehicleOilSpec} from "@/modules/store/vehicle-oil.server";
import {engineOilCategoryId,oilFilterParam,parseOilFilters,type OilFilter} from "@/modules/store/vehicle-oil";
import {JsonLd} from "@/components/json-ld";
import {breadcrumbJsonLd,catalogTrail,collectionJsonLd} from "@/modules/seo/structured-data";
import {listingPath,listingUrl} from "@/modules/seo/paths";
import {popularMakeHref} from "@/modules/seo/make-category-link";
import {cachedMakeCategoryPaths} from "@/modules/seo/sitemap-cache";
import {vehicleCategoryHeading,vehicleCategoryTexts} from "@/modules/seo/meta-text";
import {productPath} from "@/modules/seo/product-path";
import {catalogCardTitle} from "@/modules/store/product-override-display";
import {siteUrl} from "@/lib/site";
import {TrackItemList} from "@/components/privacy/track-events";
import {SearchClickBeacon} from "@/components/search-click-beacon";
import {catalogItem} from "@/modules/analytics/events";
import {legacyCategoryIds} from "@/modules/store/category-tree";
import {bulbCategory,bulbTypeFromSpecifications} from "@/modules/store/bulb-type";
import {BudgetExceeded,generationPickCategory,withinBudget,generationPickNotes,type GenerationPickNotes} from "@/modules/store/generation-pick";
import {categoryModelSections,listingSeriesNotes} from "@/modules/store/generation-pick.server";
import {listingViewIndexable,manufacturerTexts,manufacturerTrail} from "@/modules/store/manufacturers";
import {scopeCategoryCounts} from "@/modules/store/listing-categories.server";
import { storeButton } from "@/components/store-button";
import { KitSearchBlock } from "@/components/kit-search-block";
import { kitSearchHref,kitSearchIntent } from "@/modules/store/kit-search";
import { kitSearchTarget } from "@/modules/store/kit-search.server";
import { VehicleSearchBlock } from "@/components/vehicle-search-block";
import type { VehicleOnlyMatch } from "@/modules/store/vehicle-only-search";
import {catalogDescription} from "./catalog-descriptions";
import {categoryGuideNote} from "@/content/category-guides";
import {CategoryGuideNote} from "@/components/category-guide-note";
const benefits=[
 {icon:"shield-check" as const,title:"Sipariş bilgilerin tek yerde",text:"Ürün, fiyat ve teslimat bilgilerini birlikte incele."},
 {icon:"truck" as const,title:"Teslimat ve iade bilgileri",text:"Sipariş öncesi teslimat ve iade koşullarını öğren."},
 {icon:"car-front" as const,title:"Parça uyumluluğunu kontrol et",text:"OEM numarasını ve araç bilgilerini karşılaştır."},
];
// OEM code search plus the garage picker; `compact` is the smaller copy inside the sticky finder. On a phone the hero shows
// only the garage picker: the header's search has the OEM / code mode (#878). From 600 to 767px the hero's copy stacks: the
// box takes the full width (its placeholder unclipped) and the garage picker goes under it; 768px up is unchanged.
function CatalogFinder({compact,home,query,vehicle,unitCategory,unitNotes,categorySlug}:{compact:boolean;home:string;query?:string;vehicle:ShownVehicle|null;unitCategory?:string;unitNotes?:GenerationPickNotes;categorySlug?:string}){
 return <div className={cn("flex items-center justify-center py-1 max-[600px]:mx-auto max-[600px]:max-w-[400px] max-[600px]:flex-wrap",compact?"h-20 px-[15px] py-4":"min-[600px]:max-[768px]:mx-auto min-[600px]:max-[768px]:max-w-[560px] min-[600px]:max-[768px]:flex-wrap")}>
  <form action={home} className={cn("flex min-w-0 gap-2.5 max-[600px]:w-full",!compact&&"max-[600px]:hidden min-[600px]:max-[768px]:w-full")} role="search" aria-label="OEM numarasıyla parça ara">
   <label className={cn("flex h-14 w-[296px] overflow-hidden rounded-lg border border-white bg-white min-[600px]:max-[850px]:w-60 max-[600px]:w-auto max-[600px]:min-w-0 max-[600px]:flex-1",compact?"h-12 w-[245px]":"min-[600px]:max-[768px]:w-auto! min-[600px]:max-[768px]:flex-1")}>
    <span aria-hidden="true" className="flex flex-[0_0_36px] items-center justify-center bg-primary text-[11px] font-bold text-white">OEM</span>
    <input type="search" name="q" aria-label="Ürün kodu veya OEM numarası" placeholder="Ürün kodu veya OEM numarası" defaultValue={query} minLength={2} maxLength={120} required
     className={cn("h-[54px] w-full min-w-0 border-0 bg-white px-2.5 py-3.5 text-sm text-ellipsis text-foreground outline-none placeholder:text-ellipsis placeholder:text-muted-foreground",compact&&"h-[46px]")}/>
   </label>
   <input type="hidden" name="searchBy" value="code"/>
   <Button type="submit" aria-label="OEM ile ara" className={cn(storeButton({intent:"primary",size:compact?"lg":"hero"}),"px-0",compact?"w-12":"w-14")}><StoreIcon name="search" className="size-5"/></Button>
  </form>
  <span className={cn("relative mx-[25px] w-4 py-[18px] text-center text-xs font-medium whitespace-nowrap text-white/75 uppercase before:absolute before:top-0 before:left-1/2 before:h-[17px] before:w-px before:bg-white/20 after:absolute after:bottom-0 after:left-1/2 after:h-[17px] after:w-px after:bg-white/20 max-[850px]:mx-4 max-[600px]:hidden",!compact&&"min-[600px]:max-[768px]:hidden")}>veya</span>
  {/* GarageButton belongs to the site chrome; only its size in this slot is set here. */}
  <div className={cn("contents [&>button]:h-14 [&>button]:min-h-14 [&>button]:w-[320px] max-[850px]:[&>button]:w-[280px] max-[850px]:[&>button]:text-sm min-[600px]:max-[850px]:[&>button]:w-60 [&>button]:min-w-0 max-[600px]:[&>button]:w-full",compact?"[&>button]:h-12 [&>button]:min-h-12 [&>button]:text-sm":"min-[600px]:max-[768px]:[&>button]:mt-3 min-[600px]:max-[768px]:[&>button]:w-full!")}><GarageButton vehicle={vehicle} variant="catalog" unitCategory={unitCategory} unitNotes={unitNotes} categorySlug={categorySlug}/></div>
 </div>;
}
// Shared by /katalog, /kategori/{category}[/{make}], /yedek-parca/{make}[/{model}[/{category}]]; `make` is the brand
// resolved from params.make, `model` the model page unit resolved from params.model (#639) and `plainTotal` a gated
// listing's unfiltered count (model, model × category and make × category pages; #673).
// /marka/{manufacturer} (#660) passes the manufacturer of params.manufacturer and its unfiltered count.
export async function CatalogView({params:requested,make,model,plainTotal,manufacturer,manufacturerTotal,vehicleMatch}:{params:CatalogQuery;make?:VehicleBrand;model?:VehicleModelGroup;plainTotal?:number;manufacturer?:{name:string;slug:string};manufacturerTotal?:number;vehicleMatch?:VehicleOnlyMatch|null}) {
 const vehicle=await currentVehicle();
 const resolvedVehicle=await fitmentVehicle(vehicle);
 // Another model's garage vehicle does not narrow a model page's listing (#1903): it reads as no vehicle (see listingGarageScope).
 const {otherModel,typeId:vehicleTypeId,params:scopedParams}=listingGarageScope(model,resolvedVehicle,requested);
 // The store category and its fit switches (#1875): a vehicle-independent category is never narrowed by the garage vehicle and
 // a category hiding the unverified section drops fits=unverified.
 const [categories,fitSettings]=await Promise.all([getStoreCategories(),getCategoryFitSettings().catch(error=>{console.error("Category fit settings skipped",error instanceof Error?error.message:error);return [];})]);
 const category=categories.find(c=>c.slug===requested.category);
 const modelYear=model&&requested.year?Number(requested.year):0;
 const fitMode=listingFitMode({hasVehicle:Boolean(vehicleTypeId),fits:scopedParams.fits,modelYear,rule:categoryFitRule(category?.path??[],fitSettings)});
 const params:CatalogQuery=fitMode.fits===scopedParams.fits?scopedParams:{...scopedParams,fits:fitMode.fits};
 // A garage vehicle narrows the listing to its fits (#1761): the listing, its count, facets and pages are the fits=vehicle
 // listing whenever it holds a product, read next to the plain listing's other data. When nothing in the listing fits, the
 // plain listing is read instead and the fit note says so. The URL stays the plain listing's (its links, chips, canonical).
 const askedFirstPage=!(Number(params.page)>1);
 // "Motorumu bilmiyorum" (#1756): a model page's model year lists the year's engine fits, each card naming its engines;
 // the garage vehicle, possibly another car, does not narrow it.
 const autoFits=fitMode.autoFits;
 // A maintenance-kit search ("clio 6 bakım seti") shows the Bakım Robotu block above its first page (#1862); other searches read nothing extra.
 const kitIntent=isPlainSearch(params)&&askedFirstPage?kitSearchIntent(params.q!,params.searchBy==="code"?"code":"all"):null;
 // A garage vehicle saved without an engine cannot be checked here: its model or make page for this category is offered (#1936).
 // The lookup runs beside the listing reads and is given 300 ms, so the optional link never delays the page.
 const vehicleLinkLookup=!otherModel&&!modelYear&&fitMode.noFitNote&&vehicle&&!vehicleTypeId&&category
  ?withinBudget(garageCategoryLink({category:category.slug,categoryName:category.name,vehicle}),300,null,reason=>{if(!(reason instanceof BudgetExceeded))console.error("garage category link failed",reason);})
  :null;
 // A category page's popular-make chips link the make × category page when it is indexed (#1938): the addresses the sitemap lists, from its
 // data cache, given 300 ms; a cold or slow read leaves the chips on the make page.
 const makeCategoryLookup=category&&!params.q&&!make?withinBudget(cachedMakeCategoryPaths().then(paths=>new Set(paths)),300,null,reason=>{if(!(reason instanceof BudgetExceeded))console.error("make x category addresses could not be read",reason);}):null;
 const listing=async(query:CatalogQuery)=>Promise.all([browseProducts(query,{vehicleTypeId}),catalogFacets(query,{vehicleTypeId})]);
 const keepsMixed=keepsIndependent(fitSettings,categories,category?.id);
 const [[fitsResult,fitsFacets],account,vehicleBrands,oilSpec,kitTarget,garagePage,ownFits]=await Promise.all([listing(autoFits?{...params,fits:"vehicle"}:params),currentAccount(),getVehicleBrands(),getVehicleOilSpec(vehicleTypeId),kitIntent?kitSearchTarget(kitIntent,vehicle,resolvedVehicle):null,otherModel?garageModelPage(resolvedVehicle!.modelId!).catch(error=>{console.error("garage model page link failed",error);return null;}):null,autoFits&&keepsMixed&&vehicleTypeId?vehicleOwnFitCount(params,vehicleTypeId):0]);
 // With vehicle-independent products in the listing (#1905) the total says nothing about the vehicle: it narrows only when the vehicle itself has a fit here.
 const narrowed=autoFits&&fitsResult.total>0&&(!keepsMixed||ownFits>0);
 const [result,facetData]=autoFits&&!narrowed?await listing(params):[fitsResult,fitsFacets];
 // The listing data loaded without throwing: the proxy may admit this URL while the gate is saturated (#1485).
 await markListingWarm();
 const products=result.items;
 // The labelled secondary section (#1867): below the vehicle's fits, the products it has no fit for. The status line links to them on
 // every page of a narrowed listing, the last page shows up to four cards. A stock, brand or property filter leaves both out: their
 // counts would be one more read per filter combination. The read never fails the page: without it there is no link and no section.
 const fitsView=narrowed||(params.fits==="vehicle"&&Boolean(vehicleTypeId));
 const unverifiedPage=fitsView&&result.page===result.pages;
 const unfiltered=!params.availability&&!params.brand&&!params.brands&&!params.attributes;
 let unverifiedTotal=0,preview:typeof products=[];
 if(vehicleTypeId&&fitMode.unverifiedSection&&unfiltered&&(narrowed||unverifiedPage)){
  try{
   unverifiedTotal=await unverifiedCount(params,vehicleTypeId);
   // A search's cards would need an order of the whole complement; its section keeps the count and the link only.
   if(unverifiedPage&&unverifiedTotal>0&&!params.q?.trim())preview=(await browseProducts({...params,fits:"unverified",page:undefined,sort:undefined},{vehicleTypeId},{limit:4})).items;
  }catch(error){
   console.error("Unverified-fit section skipped",error instanceof Error?error.message:error);
   unverifiedTotal=0;preview=[];
  }
 }
 const cardProducts=[...products,...preview];
 // Search analytics (#822): a plain search's first page, counted after the response; crawlers and prefetches are not shoppers.
 // searchId (#1866) stays in the browser: it arms one product-click count per counted search that found products.
 let searchId:string|undefined;
 if(isPlainSearch(params)&&result.page===1){
  const shopper=await shopperSearchRequest();
  const mode=params.searchBy==="code"?"code":"all";
  // #989: how many first-page cards the type-name expansion translated, measured after the response too; a corrected
  // search ran the corrected query.
  if(shopper){if(result.total>0)searchId=crypto.randomUUID();after(()=>recordSearch({query:params.q!,mode,total:result.total,correctedQuery:result.correctedQuery,typeNameFirstPage:typeNameFirstPage(result.correctedQuery??params.q!,mode,result.items)}));}
 }
 // The generation-pick categories' (wiper blades, cabin filters, bulbs) vehicle sheet lists generation units (#1702); a unit's page marks the cards fitting only some of its series.
 const unitCategory=category&&generationPickCategory(category)?category.slug:undefined;
 // The sheet skips questions the category cannot tell apart (#1741); the root category lists everything, so it never does.
 const fitCategory=category&&category.slug!=="yedek-parca"?category.slug:undefined;
 const bulbPage=Boolean(category&&bulbCategory(category));
 const unitNotes=category?generationPickNotes(category):undefined;
 const makeName=make&&vehicleMakeLabel(make.name);
 const filtered=Boolean(params.q || params.brand || params.brands || params.attributes || params.availability || params.fits || params.oil);
 // A category name inside a sentence keeps its all-caps words (ABS, LED).
 const parts=category&&categoryNameInText(category.name);
 const [images,logos,details,fitting,seriesNotes,scopeCounts,categoryModels]=await Promise.all([getCatalogProductImages(cardProducts),getManufacturerLogos(cardProducts.map(product=>product.display_brand)),getCatalogProductDetails(cardProducts),vehicleTypeId?productsFittingVehicle(cardProducts.map(product=>product.id),vehicleTypeId):new Set<string>(),
  modelYear?yearEngineNotes(products.map(product=>product.id),model!,modelYear):model&&make&&category&&unitCategory?listingSeriesNotes(products,model,make.id,category):new Map<string,string>(),
  // On a make or model listing only the categories holding its products are linked: an empty one would be a 404 (#673).
  make?scopeCategoryCounts({make:params.make,model:params.model}):undefined,
  // A make × category page lists the make's generations with a product in it (#1706); the read is per category and persisted (#1709), the root guard is in categoryModelSections.
  make&&category&&!model&&!params.q&&!filtered&&askedFirstPage?categoryModelSections(make,makeName!,category,parts!):[]]);
 const shownCategories=scopeCounts?categories.filter(node=>scopeCounts.has(node.id)):categories;
 // On a make or model listing the root "Yedek parçalar" (legacy id 3) would repeat the make or model page itself: the
 // sidebar's "Üst kategori" of its children leads back to that page instead (parent null → listingPath without category).
 const branch=sidebarCategoryBranch(shownCategories,params.category);
 const sidebarBranch=make&&branch.parent?.slug==="yedek-parca"?{...branch,parent:null}:branch;
 const subcategories=shownCategories.filter(node=>category?node.parentId===category.id:node.parentId===null);
 const related=category?shownCategories.filter(node=>node.parentId===category.parentId&&node.id!==category.id).slice(0,8):[];
 const popularMakes=popularVehicleMakes.flatMap(name=>vehicleBrands.filter(brand=>brand.name===name));
 const modelLabels=make&&model?vehicleModelLabels(make.name,model):undefined,modelName=modelLabels?.name,modelYears=model&&vehicleModelGroupYears(model);
 // The model with its years, one parenthesis.
 const modelVehicle=modelName&&withModelYears(modelName,modelYears);
 const manufacturerCopy=manufacturer&&manufacturerTexts(manufacturer.name,manufacturerTotal??result.total);
 const title=params.q ? `“${params.q.slice(0,120)}” için arama sonuçları` : manufacturerCopy ? manufacturerCopy.title : modelLabels ? (make && model && parts ? vehicleModelCategoryLabels(make.name,model,parts).heading : modelLabels.heading) : make ? `${makeName} ${parts ?? "yedek parçaları"}` : category?.name ?? "Yedek parça ve bakım ürünleri";
 // The listing itself (the code search stays inside it) and the same listing without its category.
 const modelSlug=model&&params.model;
 const manufacturerSlug=manufacturer?.slug;
 const home=listingPath({makeSlug:params.make,modelSlug,categorySlug:params.category,manufacturerSlug}),allProducts=listingPath({makeSlug:params.make,modelSlug,manufacturerSlug});
 // Same URL shape as the sidebar filters: make and category stay in the path, a page number is dropped.
 const listingHref=(updates:Partial<CatalogQuery>)=>listingUrl(params,updates);
 const shown=shownVehicle(vehicle),vehicleName=shown&&vehicleText(shown);
 // The listing is the vehicle's fits (#1761): say so, the vehicle being a cookie the URL does not show.
 // The independent products join the vehicle's fits only on listings without a make or model (those intersect, so they stay fit-only).
 const mixed=keepsMixed&&!make&&!model;
 const fitFilter=narrowed&&<p className="mb-4 flex items-start gap-2.5 rounded-xl border border-transparent bg-success-subtle px-3.5 py-2.5 text-[13px] leading-[18px] text-foreground" role="status"><StoreIcon name="circle-check" size={18} className="mt-px shrink-0 text-success"/><span>{mixed?<>Garajındaki <strong>{vehicleName}</strong> aracına uyan ve araçtan bağımsız (yağ, alet, aksesuar gibi) {result.total.toLocaleString("tr-TR")} ürün listeleniyor.</>:<>Garajındaki <strong>{vehicleName}</strong> aracına bağlı {result.total.toLocaleString("tr-TR")} ürün listeleniyor.</>}{unverifiedTotal>0&&<> <Link className="font-semibold text-primary hover:underline" href={listingHref({fits:"unverified",sort:undefined})}>Uyumluluğu doğrulanmamış {unverifiedTotal.toLocaleString("tr-TR")} ürünü de gör</Link></>}</span></p>;
 const fitNoteClass="mb-4 flex items-start gap-2.5 rounded-xl border border-border bg-tint px-3.5 py-2.5 text-[13px] leading-[18px] text-foreground";
 const unverifiedNote=params.fits==="unverified"&&<p className={fitNoteClass} role="status"><StoreIcon name="info" size={18} className="mt-px shrink-0 text-primary"/><span><strong>{vehicleName}</strong> için uyumluluğu doğrulanmamış {result.total.toLocaleString("tr-TR")} ürün listeleniyor. Aracına uyup uymadığı doğrulanmadı; OEM numarasıyla kontrol et. <Link className="font-semibold text-primary hover:underline" href={listingHref({fits:undefined})}>Aracıma uyanlara dön</Link></span></p>;
 // The shopper's part name falls back to the enrichment's category (#1844); a fitting card names the garage vehicle on its fit line (#1864).
 // Every card of a model page names the vehicle in its title, as the heading does (#1936).
 const pageVehicle=modelLabels&&model?withModelYears(modelLabels.name,vehicleModelGroupYears(model,"")):undefined;
 const titleVehicle=vehicleTypeId?await garageTitleVehicle(vehicle):null;
 const leafName=(id?:number)=>id?categoryPath(categories,id).at(-1)?.name:undefined;
 const card=(product:(typeof products)[number])=><CatalogProduct key={product.id} product={product} details={details.get(product.id)} image={images.get(product.id)} logo={logos.get(product.display_brand)} account={account} fitsVehicle={fitting.has(product.id)} vehicleChecked={Boolean(vehicleTypeId)} seriesNote={seriesNotes.get(product.id)} bulbType={bulbPage?bulbTypeFromSpecifications(details.get(product.id)?.specifications??[])??undefined:undefined} categoryName={leafName(details.get(product.id)?.categoryId)} titleVehicle={titleVehicle} pageVehicle={pageVehicle}/>;
 // Chips name a selected value the facets no longer offer the way the sidebar would.
 const chipFacets=withSelectedOptions(facetData.attributes,selectedAttributes(params));
 const chips=activeFilters(params,chipFacets,{vehicleName:vehicleName||undefined}).map(item=>({key:item.key,label:item.label,href:listingHref(item.remove)}));
 const oilFilters=parseOilFilters(params.oil);
 // Engine-oil listings: the oil categories, an oil filter, or a search for engine oil or a grade ("5w30").
 const oilListing=oilFilters.size>0||Boolean(category&&(category.path.includes(engineOilCategoryId)||category.id===legacyCategoryIds.yag))||/motor\s*ya[gğ]|\b\d{1,2}w-?\d{2}\b/i.test(params.q??"");
 const yearNote=modelYear>0&&modelName&&<p className={fitNoteClass} role="status"><StoreIcon name="info" size={18} className="mt-px shrink-0 text-primary"/><span><strong>{modelYear} model yılı {makeName} {modelLabels!.model}</strong> motorlarına bağlı {result.total.toLocaleString("tr-TR")} ürün listeleniyor. Kartta motor yazıyorsa ruhsatındaki silindir hacmi ve motor gücüyle (kW) karşılaştır; yazmıyorsa o yılın tüm motorlarına uyar. <Link className="font-semibold text-primary hover:underline" href={listingHref({year:undefined})}>Tüm model yılları</Link></span></p>;
 // The garage vehicle belongs to another model than this model page (#1903): say the list is the model's and offer the two ways on.
 const modelNote=otherModel&&modelName&&<p className={fitNoteClass} role="status"><StoreIcon name="info" size={18} className="mt-px shrink-0 text-primary"/><span>Garajındaki araç: <strong>{vehicleName}</strong>. Bu sayfa <strong>{modelName}</strong> için; liste garaj aracına göre daraltılmadı.
  <span className="flex flex-wrap items-center gap-x-4"><GarageButton vehicle={shown} variant="product" label={unitCategory?"Bu modelin aracını seç":"Bu modelin motorunu seç"} initialQuery={garageModelQuery(makeName!,modelLabels!.model)} searchFirst unitCategory={unitCategory} unitNotes={unitNotes} categorySlug={fitCategory}/>{garagePage&&<Link className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline" href={garagePage}>Garaj aracına göre göster</Link>}</span></span></p>;
 const indexableMakeCategories=await makeCategoryLookup;
 const foundLink=await vehicleLinkLookup;
 const vehicleLink=foundLink&&foundLink.href!==listingPath({makeSlug:params.make,modelSlug,categorySlug:category?.slug})?foundLink:null;
 const fitNote=!otherModel&&!modelYear&&fitMode.noFitNote&&vehicle&&!result.searchTooShort&&(vehicleTypeId
  ?!(params.fits||narrowed)&&products.length>0&&!result.vehicleScope&&<p className={fitNoteClass} role="status"><StoreIcon name="info" size={18} className="mt-px shrink-0 text-primary"/><span>Bu listede garajındaki <strong>{vehicleName}</strong> aracına bağlı ürün bulunamadı. Ürünlerin uyumunu ürün sayfasında veya OEM numarasıyla kontrol et.</span></p>
  :<p className={fitNoteClass} role="status"><StoreIcon name="info" size={18} className="mt-px shrink-0 text-primary"/><span>Garajındaki <strong>{vehicleName}</strong> için uyum kontrolü yapılamıyor; aracını marka ve modelden seçersen uyan ürünleri gösterebiliriz.{vehicleLink&&<> <Link className="font-semibold text-primary hover:underline" href={vehicleLink.href}>{vehicleLink.text}</Link></>}</span></p>);
 const oilBanner=oilSpec&&oilListing&&vehicleName&&<VehicleOilBanner spec={oilSpec} vehicleName={vehicleName} active={oilFilters} total={result.total}
  href={(filters:OilFilter[])=>listingHref({oil:oilFilterParam(new Set(filters))})}/>;
 const correction=result.correctedQuery&&<p className="mb-4 rounded-[5px] border border-border bg-tint px-3.5 py-2.5 text-[13px] leading-[18px] text-foreground" role="status">“{params.q}” için sonuç bulunamadı, <strong>“{result.correctedQuery}”</strong> için sonuçlar gösteriliyor.</p>;
 const tooShort=result.searchTooShort&&<p className="mb-4 rounded-[5px] border border-border bg-tint px-3.5 py-2.5 text-[13px] leading-[18px] text-foreground" role="status">Aramak için en az {minSearchLength} harf veya rakam yaz.</p>;
 const scope=result.vehicleScope,partHref=scope&&listingUrl({make:params.make,model:modelSlug,category:category?.slug,manufacturer:manufacturerSlug,q:scope.productText});
 // Product names never name vehicles: a "part + vehicle" query lists the parts linked to that vehicle.
 const vehicleNotice=scope&&!vehicleMatch&&<p className="mb-4 rounded-[5px] border border-border bg-tint px-3.5 py-2.5 text-[13px] leading-[18px] text-foreground" role="status">
  {scope.fitted?<>“{scope.vehicleText}” aracına bağlı <strong>“{scope.productText}”</strong> ürünleri gösteriliyor. <Link className="font-semibold text-primary hover:underline" href={partHref!}>Tüm “{scope.productText}” sonuçları</Link></>
   :<>“{scope.vehicleText}” aracına bağlı <strong>“{scope.productText}”</strong> ürünü bulunamadı; tüm “{scope.productText}” sonuçları gösteriliyor. Aracına uyduğunu OEM numarasıyla kontrol et.</>}</p>;
 const trail=manufacturer?manufacturerTrail(manufacturer):catalogTrail({make:make&&{name:makeName!,slug:params.make!},model:model&&{name:modelLabels!.model,slug:params.model!},categories:category?categoryPath(categories,category.id):[]});
 // The collection follows the page's robots rule (#1241): a search, filter, sort or page 2, a gated listing under the product minimum and a root category are not collections.
 // A model page says what its list is: model-level fits, which the garage vehicle narrows to an engine type.
 const intro=params.q?undefined:manufacturerCopy?manufacturerCopy.intro:modelVehicle&&parts?vehicleCategoryTexts(modelVehicle,parts,plainTotal??result.total,"model").intro:modelVehicle?`${modelVehicle} için listelenen ${(plainTotal??result.total).toLocaleString("tr-TR")} parça. Liste model düzeyindedir: ürünler bu modelin bir motor tipine bağlı ya da tedarikçinin ürün açıklamasında bu model geçiyor. Siparişten önce ürün sayfasındaki araç uyumluluğunu ve OEM numarasını kontrol et.`:make&&category&&parts&&!model?vehicleCategoryTexts(makeName!,parts,plainTotal??result.total,"make").intro:make&&!category?`${makeName} modellerine uygun olarak listelenen parçaları kategori ve üreticiye göre incele. Siparişten önce ürün sayfasındaki araç uyumluluğunu, OEM numarasını ve motor bilgilerini kontrol et.`:catalogDescription(category?.slug??"yedek-parca")??category?.name+" kategorisindeki ürünleri üretici, montaj konumu ve teknik özelliklerine göre incele. Ürün kodunu veya OEM numarasını kullanarak aradığın parçayı bul ve siparişten önce aracınla uyumunu kontrol et.";
  const guideNote=products.length>0?categoryGuideNote(params,{vehicle:Boolean(make||model),manufacturer:Boolean(manufacturer)}):undefined;
  const collection=listingViewIndexable(params,{plainTotal,manufacturer:manufacturer&&{slug:manufacturer.slug,total:manufacturerTotal??0}})&&products.length>0
  ?collectionJsonLd({name:title,description:intro,path:listingPath({makeSlug:params.make,modelSlug,categorySlug:category?.slug,manufacturerSlug}),items:products.map(product=>({path:productPath(product),name:catalogCardTitle(product,details.get(product.id)?.partNumber)}))},siteUrl):null;
 // The OEM box repeats only a code search; a name search belongs to the header's box.
 const finder=(compact:boolean)=><CatalogFinder compact={compact} home={home} query={params.searchBy==="code"?params.q:undefined} vehicle={shown} unitCategory={unitCategory} unitNotes={unitNotes} categorySlug={fitCategory}/>;
 const crumbLink="min-h-0 transition-colors hover:text-primary hover:underline underline-offset-4";
 const crumbSeparator=<BreadcrumbSeparator className="[&>svg]:size-2.5"><StoreIcon name="chevron-right"/></BreadcrumbSeparator>;
 return (
  <div data-catalog-page="" className="bg-white text-sm leading-5 text-foreground">
   <section className="hero-gradient relative h-[280px] overflow-hidden pb-10 text-white min-[600px]:max-[768px]:h-auto max-[600px]:h-auto max-[600px]:min-h-0 max-[600px]:pb-4">
    <span aria-hidden="true" className="pointer-events-none absolute -top-40 -right-24 size-[520px] rounded-full bg-white/[.06]"/>
    <div className="relative flex h-[52px] items-center justify-center gap-2 border-b border-white/10 text-sm text-white/85 max-[600px]:hidden"><StoreIcon name="search" size={18}/><span>Ürün kodu ve OEM numarasıyla parça arama</span></div>
    <div className="relative mx-auto w-full max-w-[1384px] px-8 max-[600px]:px-[15px]">
     {/* Manufacturer names and make / model headings ("Volkswagen Golf 7 (2012–2022) fren sistemi") can run to three
      lines on a phone: they grow from the same minimum height instead of overflowing the fixed one. On a phone the
      heading takes only its own lines, so the products start higher (#878). */}
     <h1 className={cn("mt-3 mb-4 flex items-center justify-center text-center font-display text-[36px] leading-[44px] font-extrabold tracking-[-.02em] italic max-[600px]:m-0 max-[600px]:py-3 max-[600px]:text-2xl max-[600px]:leading-[30px]",
      manufacturer?"min-h-24 text-balance wrap-anywhere max-[600px]:min-h-0":make?"min-h-24 py-2 text-balance max-[600px]:min-h-0":"h-24 max-[600px]:h-auto")}>{title}</h1>
     {finder(false)}
    </div>
   </section>
   <JsonLd data={breadcrumbJsonLd(trail,siteUrl)}/><JsonLd data={collection}/><TrackItemList listId={category?.slug??params.make??(manufacturerSlug&&`marka-${manufacturerSlug}`)??"katalog"} listName={title} searchTerm={params.q} items={products.flatMap((product,index)=>product.price_kurus===null||product.unavailable?[]:[catalogItem({id:product.id,name:catalogCardTitle(product,details.get(product.id)?.partNumber),brand:product.display_brand,category:category?.name},servicePrice(product.price_kurus,account?.approved&&account.role==="service"?account.discount_percent:0),{index})])}/>
   {params.q?.trim()&&<SearchClickBeacon query={params.q} mode={params.searchBy==="code"?"code":"all"} searchId={searchId}/>}
   {params.q?.trim()&&result.page===1&&assistantEnabled()&&<AssistantSearchSignal query={params.q} mode={params.searchBy==="code"?"code":"all"} corrected={Boolean(result.correctedQuery)} empty={products.length===0} searchId={searchId}/>}
   <CatalogStickyFinder>{finder(true)}</CatalogStickyFinder>
   {/* Phones (≤768px) put the products before the introduction and the popular makes, the DOM order staying (#878). */}
   <section className="mx-auto w-[calc(100%-30px)] max-w-[1320px] pb-[50px] max-[768px]:flex max-[768px]:flex-col">
    <Breadcrumb aria-label="Sayfa yolu" className="min-h-[45px] pt-2 pb-4">
     <BreadcrumbList className="gap-[5px] text-[13px] leading-[21px] text-muted-foreground max-[600px]:text-xs">
      {trail.map((crumb,index)=><Fragment key={crumb.path}>{index>0&&crumbSeparator}<BreadcrumbItem>{index===trail.length-1?<BreadcrumbPage className="text-inherit">{crumb.name}</BreadcrumbPage>:<BreadcrumbLink className={crumbLink} render={<Link href={crumb.path}/>}>{crumb.name}</BreadcrumbLink>}</BreadcrumbItem></Fragment>)}
     </BreadcrumbList>
    </Breadcrumb>
    {/* On phones the products show before the introduction, the DOM order staying: a keyboard or screen reader user skips to them.
     Not `sr-only`: globals.css's .sr-only clips with clip: rect(0,0,0,0), which `not-sr-only` does not undo. */}
    <a href="#urunler" className="absolute size-px overflow-hidden whitespace-nowrap [clip-path:inset(50%)] focus:static focus:mb-4 focus:inline-block focus:size-auto focus:self-start focus:overflow-visible focus:rounded-md focus:border focus:border-border focus:bg-white focus:px-4 focus:py-3 focus:font-medium focus:text-primary focus:[clip-path:none] focus-visible:outline-2 focus-visible:outline-ring">Ürünlere geç</a>
    {!params.q&&<div className="mb-4 pb-[26px] max-[768px]:order-2 max-[768px]:pb-4"><h2 className="mb-3 font-display text-[23px] leading-[29px] font-extrabold tracking-[-.02em] italic max-[768px]:text-xl max-[768px]:leading-[26px]">{manufacturerCopy?manufacturerCopy.heading:modelName&&parts?vehicleCategoryHeading(modelName,parts,"model"):makeName&&parts&&!model?vehicleCategoryHeading(makeName,parts,"make"):modelName?`${modelName} için yedek parçaları keşfet`:make&&!category?`${makeName} araçlar için yedek parçaları keşfet`:category?.id===269?"Aracın için ön ve arka fren disklerini keşfet":category?category.name+" ürünlerini keşfet":"Aracına uygun yedek parçayı bul"}</h2><p className="text-[13px] leading-[18px]">{intro}</p>{category&&category.path.includes(engineOilCategoryId)&&<Link href="/motor-yagi-rehberi" className="mt-4 flex w-fit items-center gap-2 rounded-full bg-accent px-4 py-2 text-[13px] font-semibold text-accent-foreground hover:bg-selected">Hangi yağı alacağından emin değil misin? Motor yağı rehberine bak<span aria-hidden="true">›</span></Link>}{model&&modelName&&!category&&<VehicleModelSummary name={modelName} model={model} vehicle={shown}/>}</div>}
    {make&&!model&&!category&&!params.q&&!filtered&&<VehicleModelList brandId={make.id} makeName={makeName!} makeSlug={params.make!}/>}
    {categoryModels.length>0&&unitCategory&&<VehicleModelListView makeSlug={params.make!} categorySlug={category!.slug} sections={categoryModels} className="max-[768px]:order-2"/>}
    {!params.q&&!make&&<section className="mb-8 max-[768px]:order-2 max-[768px]:mb-6" aria-label="Popüler araç markaları"><h2 className="mb-[15px] font-display text-xl leading-7 font-extrabold tracking-[-.02em] italic">Popüler araç markaları</h2><ul className="flex flex-wrap gap-2">{popularMakes.map(make=><li key={make.id}><Link prefetch={false} className="make-list-item" href={popularMakeHref(vehicleBrandSlug(make.name),category?.slug,indexableMakeCategories)}>{vehicleMakeLabel(make.name)}</Link></li>)}</ul></section>}
    <div id="urunler" tabIndex={-1} className="grid scroll-mt-4 grid-cols-[304px_minmax(0,1fr)] items-start gap-8 outline-none max-[768px]:order-1 max-[768px]:mb-8 max-[768px]:grid-cols-1 max-[768px]:gap-5">
     <CatalogSidebar branch={manufacturer?null:sidebarBranch} listed={scopeCounts&&[...scopeCounts.keys()]} brands={facetData.brands} facets={facetData.attributes} params={params}/>
     <div className="min-w-0">
     {kitIntent&&kitTarget&&<KitSearchBlock target={kitTarget} size={kitIntent.size} href={size=>kitSearchHref({vehicleText:kitTarget.state==="engine"?kitIntent.vehicleText:"",size})} vehicle={shownVehicle(vehicle)}/>}
     {vehicleMatch&&<VehicleSearchBlock match={vehicleMatch} query={params.q!}/>}
     {tooShort}{correction}{vehicleNotice}{oilBanner}{fitFilter}{modelNote}{unverifiedNote}{yearNote}{fitNote}
    {!filtered&&!manufacturer&&<><CatalogCategoryChips categories={subcategories} makeSlug={params.make} modelSlug={modelSlug}/><CategoryCards className="mt-0 mb-8 max-[768px]:hidden" categories={subcategories} makeSlug={params.make} modelSlug={modelSlug}/></>}
     <CatalogResults count={result.total} page={result.page} pages={result.pages} pageSize={result.pageSize} params={params} defaultView={defaultListingView(account)}
      filters={<CatalogFilterSheet brands={facetData.brands} facets={facetData.attributes} chipFacets={chipFacets} params={params} count={result.total} vehicleName={vehicleName||undefined}/>}
      active={<CatalogActiveFilters items={chips} clearHref={listingHref(clearAllFilters)}/>}
      footer={unverifiedPage&&unverifiedTotal>0&&<section aria-labelledby="dogrulanmamis" className="mt-10 border-t border-border pt-8">
       <h2 id="dogrulanmamis" className="mb-3 text-lg font-semibold">Uyumluluğu doğrulanmamış ürünler</h2>
       <p className={fitNoteClass}><StoreIcon name="info" size={18} className="mt-px shrink-0 text-primary"/><span>Bu {unverifiedTotal.toLocaleString("tr-TR")} ürünün {vehicleName} aracına uyduğuna dair bir bilgimiz yok. Uymadıkları anlamına gelmez; sipariş vermeden önce OEM numarasını ve ürün sayfasındaki araç listesini kontrol et.</span></p>
       {preview.length>0&&<div className="group/listing" data-view="grid"><div className="grid grid-cols-2 items-stretch gap-x-4 gap-y-6 min-[1280px]:grid-cols-4 max-[600px]:gap-x-2 max-[600px]:gap-y-4">{preview.map(card)}</div></div>}
       <Button className={cn(storeButton({intent:"outline",size:"lg"}),"mt-6")} variant="outline" nativeButton={false} render={<Link href={listingHref({fits:"unverified",sort:undefined})}/>}>Tümünü göster ({unverifiedTotal.toLocaleString("tr-TR")})</Button>
      </section>}>
      {products.length ? products.map(card) :
       <div className="col-span-full min-h-[300px] rounded-md border border-border px-6 py-16 text-center"><StoreIcon name="search" size={38} className="mx-auto mb-5 text-muted-foreground"/><h2 className="mb-3 text-[22px] leading-[30px] font-semibold">{params.fits==="unverified" ? "Bu listede uyumluluğu doğrulanmamış ürün yok." : params.fits ? "Bu listede aracına bağlı ürün bulunamadı." : params.oil ? "Aracının yağ önerisine uyan ürün bulunamadı." : filtered ? "Aramana uygun ürün bulunamadı." : "Bu kategoride şu an ürün bulunmuyor."}</h2><p className="mb-6 text-sm leading-[22px] text-muted-foreground">{params.fits==="unverified" ? "Aracına uyan ürünlere dönebilir veya filtreleri temizleyebilirsin." : params.fits ? "Tüm ürünlerde OEM numarasıyla arayabilir veya araç filtresini kaldırabilirsin." : params.oil ? "Yağ filtrelerinden birini kaldırarak benzer özellikteki yağları görebilirsin." : filtered ? "Farklı bir ürün kodu deneyebilir veya filtreleri temizleyebilirsin." : "Diğer kategorileri inceleyebilir veya aradığın parça için bize ulaşabilirsin."}</p><Button className={storeButton({intent:"primary",size:"lg"})} nativeButton={false} render={<Link href={params.fits==="unverified"?listingHref({fits:undefined}):allProducts}/>}>{params.fits==="unverified"?"Aracıma uyanlara dön":"Tüm ürünlere göz at"}</Button>{params.q&&<AssistantAskLink query={params.q}/>}</div>}
     </CatalogResults>
     </div>
    </div>
    {/* Other categories' generation list: collapsed below the products and the pagination (the links stay in the HTML), so it neither pushes the products down nor buries the footer on phones (#1709). */}
    {categoryModels.length>0&&!unitCategory&&<VehicleModelListView collapsed makeSlug={params.make!} categorySlug={category!.slug} sections={categoryModels} className="mt-8 mb-0 max-[768px]:order-3 max-[768px]:mt-0"/>}
   </section>
   {guideNote&&<CategoryGuideNote note={guideNote.note} guides={guideNote.guides}/>}
   <section className="py-10"><div className="mx-auto grid max-w-[1350px] grid-cols-3 gap-8 px-[15px] max-[768px]:grid-cols-1 max-[768px]:gap-6">
    {benefits.map(({icon,title,text})=><div key={title} className="flex items-center gap-4"><StoreIcon name={icon} size={36} strokeWidth={1.4} className="shrink-0 text-muted-foreground"/><span><strong className="text-base leading-6 font-medium">{title}</strong><p className="mt-2 text-[13px] leading-[18px]">{text}</p></span></div>)}
   </div></section>
   {related.length>0&&<section className="bg-tint py-12"><div className="mx-auto max-w-[1350px] px-[15px]"><h2 className="mb-8 text-center text-[28px] leading-9 font-semibold">İlgili kategoriler</h2><CategoryCards variant="related" categories={related} makeSlug={params.make} modelSlug={modelSlug}/></div></section>}
  </div>
 );
}
