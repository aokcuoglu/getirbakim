import {normalizeSearchParams,type SearchParams} from "@/lib/search-params";
import {redirect,unstable_rethrow} from "next/navigation";
import {getStoreCategoriesOrEmpty} from "@/modules/store/categories-degraded";
import {currentVehicle} from "@/modules/store/garage";
import {shownVehicle} from "@/modules/store/vehicle-label";
import {currentAccount} from "@/modules/auth/session";
import {GarageButton} from "@/components/garage/garage-button";
import {SearchBox} from "@/components/navigation/search-box";
import {HomeMakeTile,HomeBrandTile} from "@/components/home-tiles";
import {homeCategoryTabs,homeCollectionSize,homeRailSize,spreadByBrand} from "@/modules/store/home-rail";
import {HomeCarousel,HomeCategoryTabs,HomeGridPager,HomeScrollHeader} from "@/components/home-controls";
import {getVehicleBrands,savedVehicleImage} from "@/modules/store/vehicle-catalog.server";
import {vehicleBrandSlug,popularVehicleMakes} from "@/modules/store/vehicle-catalog";
import {catalogBrands} from "@/modules/store/catalog";
import {manufacturerDirectory} from "@/modules/store/manufacturers.server";
import {buildManufacturerDirectory,featuredManufacturers} from "@/modules/store/manufacturers";
import {getHomeProducts,getHomeProductCategories} from "@/modules/store/home";
import {getCatalogProductDetails,getCatalogProductImages} from "@/modules/store/product-enrichment";
import {getManufacturerLogos} from "@/modules/store/manufacturer-logos";
import {getVehicleLogo} from "@/modules/store/storefront-logos";
import {vehicleMakeLabel} from "@/modules/store/vehicle-model-groups";
import {HomeProductCard} from "@/components/home-product-card";
import {NewsletterSignup} from "@/components/newsletter-signup";
import {HomeFeaturedCards,HomeTrustLine} from "@/components/home-highlights";
import {HomeStatic} from "@/components/home-static";
import {IntentLink} from "@/components/intent-link";
import {StoreIcon} from "@/components/site/store-icon";
import {homeHero,homeOilGuide} from "@/content/home";
import {cn} from "@/lib/utils";
import {degradedRead} from "@/modules/store/degraded-read";
import {homeTitle,pageMetadata,siteDescription} from "@/lib/site";
import {catalogPath,categoryPath,makePath,makesPath,searchPath} from "@/modules/seo/paths";

const manufacturerOrder=["BOSCH","FEBI","LUK","SKF","GATES","SACHS","FAG","MANN","TRW","LEMFORDER","DENSO","CONTITECH","ELRING","MOOG","PIERBURG","CTR","VALEO","INA","BLUE PRINT","LESJOFORS","DELPHI","HELLA","MAHLE","NGK","DAYCO","NRF","DEPO","PURFLUX","HENGST","ATE","BERU","CHAMPION","FERODO","JURID","TEXTAR","CORTECO","BORGWARNER","GARRETT","NTN-SNR","AISIN","GKN","STABILUS","VERNET","UFI","SHELL","TOTAL","OSRAM","VDO"];

const shell="mx-auto w-full max-w-[1350px] px-[15px]";
const band="py-16 max-md:py-10";

export const metadata=pageMetadata({title:homeTitle,absoluteTitle:true,description:siteDescription,path:"/"});

// Every read below that is not the visitor's own (#1487) degrades: the proxy marks the anonymous home public and an edge keeps
// a 500 for a minute, so a failed or shed read renders the page without that section (rails and collection products
// hide even when a last-good value exists: prices are never stale). `currentVehicle` and `currentAccount` stay unwrapped on
// purpose: swallowing them would render a signed-in customer as an anonymous one with the wrong prices.
const homeRead=<T,>(label:string,read:()=>Promise<T>,fallback:T)=>degradedRead(label,read,fallback,unstable_rethrow);

// The response without personal cookies is cached at the edge (#1349): a new per-visitor input here (cookie, header,
// query) goes into PERSONAL_COOKIES / anonymousHome (src/lib/edge-cache.ts) and the CloudFront cache key in getirbakim-infra.
export default async function Home({searchParams}:{searchParams:Promise<SearchParams>}) {
  const {q}=normalizeSearchParams(await searchParams);
  if(q)redirect(searchPath({q}));
  const [vehicle,allCategories,vehicleBrands,brands,products,account,collections,directory]=await Promise.all([currentVehicle(),getStoreCategoriesOrEmpty(),homeRead("vehicle brands",getVehicleBrands,[]),homeRead("catalog brands",catalogBrands,[]),homeRead("home products",()=>getHomeProducts(),[]),currentAccount(),Promise.all([967,1023,11058].map(async categoryId=>({categoryId,products:await homeRead(`home products ${categoryId}`,()=>getHomeProducts(categoryId),[])}))),homeRead("manufacturer directory",manufacturerDirectory,buildManufacturerDirectory([]))]);
  const tabs=homeCategoryTabs(allCategories);
  // The hero button shows the saved vehicle's picture when there is one; a slow or failed read leaves the icon.
  const vehicleImage=vehicle?await homeRead("vehicle image",()=>savedVehicleImage(vehicle),null):null;
  const makes=popularVehicleMakes.flatMap(name=>vehicleBrands.filter(brand=>brand.name===name));
  // Each entry links its manufacturer page under the master brand name (#660, #811); one without a page is left out.
  const manufacturers=featuredManufacturers(manufacturerOrder,brands,directory);
  const allProducts=[...new Map([...products,...collections.flatMap(collection=>collection.products)].map(product=>[product.id,product])).values()];
  const [logos,images,details,productCategories]=await Promise.all([homeRead("manufacturer logos",()=>getManufacturerLogos([...manufacturers.map(({brand})=>brand),...allProducts.map(product=>product.display_brand)]),new Map()),homeRead("product images",()=>getCatalogProductImages(allProducts),new Map()),homeRead("product details",()=>getCatalogProductDetails(allProducts),new Map()),homeRead("product categories",()=>getHomeProductCategories(allProducts),new Map())]);
  const visibleProducts=spreadByBrand(products.filter(product=>images.has(product.id)&&details.has(product.id)),2);
  const productCard=(product:typeof products[number])=><HomeProductCard key={product.id} product={product} image={images.get(product.id)} category={productCategories.get(product.id)} account={account} logo={logos.get(product.display_brand)}/>;
  return <div className="bg-white text-foreground">
    <HomeScrollHeader/>
    <section className="hero-gradient relative flow-root min-h-[320px] overflow-hidden py-14 text-white max-[37.5rem]:min-h-[220px] max-[37.5rem]:py-8">

      <span aria-hidden="true" className="pointer-events-none absolute -top-40 -right-24 size-[520px] rounded-full bg-white/[.06]"/>
      <div className="relative mx-auto flex w-full max-w-[1384px] flex-col items-center px-8 text-center max-[37.5rem]:px-4">
        <h1 className="mb-3 max-w-[860px] font-display text-[48px] leading-[56px] font-extrabold tracking-[-.02em] text-balance italic max-[37.5rem]:text-[30px] max-[37.5rem]:leading-9">{homeHero.title}</h1>
        <p className="mb-8 max-w-[640px] text-lg leading-7 text-white/85 max-[37.5rem]:mb-5 max-[37.5rem]:text-sm max-[37.5rem]:leading-5">{homeHero.lead}</p>
        {/* The search first, the vehicle picker under it. */}
        <div className="w-full max-w-[760px]"><SearchBox variant="hero" className="text-left"/></div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <GarageButton vehicle={shownVehicle(vehicle)} image={vehicleImage} variant="home" className="min-h-12 rounded-full border-white bg-white px-5 text-[15px] text-foreground shadow-[0_8px_24px_#0a1a5c33] hover:border-white hover:bg-accent max-[600px]:w-auto"/>
          <IntentLink href={homeOilGuide.href} className="inline-flex min-h-12 items-center gap-2 rounded-full border border-white/70 px-5 text-[15px] font-semibold text-white hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-white"><StoreIcon name="droplet" size={18}/>{homeOilGuide.heroLabel}</IntentLink>
        </div>
      </div>
    </section>
    <HomeTrustLine/>
    <section className="bg-tint pt-14 pb-16 max-md:pt-10 max-md:pb-12">
      <div className={cn(shell,"mt-0")}><HomeFeaturedCards categories={allCategories}/></div>
      {tabs.roots.length>0&&<div className={shell}><HomeCategoryTabs roots={tabs.roots} initial={tabs.initial}/></div>}
    </section>
    {/* Sections alternate white and tint bands (#home-hero) so each block reads on its own. */}
    {visibleProducts.length>0&&<section className={band}><div className={shell}><HomeStatic part="title" title="Ürünleri keşfet" note link={[catalogPath,"Tüm ürünler"]}/><HomeCarousel label="Ürünleri keşfet">{visibleProducts.slice(0,homeRailSize).map(productCard)}</HomeCarousel></div></section>}
    {visibleProducts.length>homeRailSize&&<section className={cn(band,"bg-tint")}><div className={shell}><HomeStatic part="title" title="Diğer ürünler" note link={[catalogPath,"Kataloğa git"]}/><HomeCarousel label="Diğer ürünler">{visibleProducts.slice(homeRailSize,2*homeRailSize).map(productCard)}</HomeCarousel></div></section>}
    {makes.length>0&&<section className={band}><div className={shell}><HomeStatic part="title" title="Popüler araç markaları" centered link={[makesPath,"Tüm araç markaları"]}/><HomeGridPager kind="makes" label="Araç markaları">{makes.map(make=>{const logo=getVehicleLogo(make.name);return <HomeMakeTile key={make.id} href={makePath(vehicleBrandSlug(make.name))} label={vehicleMakeLabel(make.name)} logo={logo?[logo.src,logo.width,logo.height]:undefined}/>;})}</HomeGridPager></div></section>}
    {manufacturers.length>0&&<section className={cn(band,"bg-tint")}><div className={shell}><HomeStatic part="title" title="Popüler üreticiler" centered className="mb-10 max-md:mb-6"/><HomeGridPager kind="manufacturers" label="Üreticiler">{manufacturers.map(({brand,href})=>{const logo=logos.get(brand);return <HomeBrandTile key={brand} href={href} brand={brand} logo={logo?[logo.src,logo.width,logo.height]:undefined}/>;})}</HomeGridPager></div></section>}
    <div>{collections.map((collection,index)=>{
      const category=allCategories.find(category=>category.id===collection.categoryId);
      if(!category)return null;
      const children=allCategories.filter(child=>child.parentId===category.id);
      const entries=spreadByBrand(collection.products.filter(product=>images.has(product.id)&&details.has(product.id)),2).slice(0,homeCollectionSize);
      return <section className={cn(band,index%2===1&&"bg-tint")} key={category.id}><div className={shell}><HomeStatic part="title" title={category.name} note={entries.length>0} link={[categoryPath(category.slug),"Tüm ürünler"]}/><div className="grid grid-cols-[220px_minmax(0,1fr)] gap-4 max-md:grid-cols-1"><HomeStatic part="nav" name={category.name} links={children.slice(0,5).map((child):[string,string]=>[child.name,child.slug])}/><HomeCarousel columns={4} label={category.name}>{entries.length?entries.map(productCard):(children.length>5?children.slice(5,15):children).map(child=><HomeStatic key={child.id} part="category" parent={category.name} name={child.name} slug={child.slug} image={child.imagePath}/>)}</HomeCarousel></div></div></section>;
    })}</div>
    <HomeStatic part="about"/>
    <HomeStatic part="help"/>
    <NewsletterSignup/>
  </div>;
}
