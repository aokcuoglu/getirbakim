import Link from "next/link";
import { StoreIcon } from "@/components/site/store-icon";
import { BrandLogo } from "@/components/brand-logo";
import { HeaderTools } from "@/components/navigation/header-tools";
import { CategoryMenu } from "@/components/navigation/category-menu";
import { SheetAccount } from "@/components/navigation/sheet-account";
import { SearchBox } from "@/components/navigation/search-box";
import { RouteFrame } from "@/components/layout/store-route";
import { assistantEnabled } from "@/modules/search/assistant";
import { getStoreCategoriesOrEmpty } from "@/modules/store/categories-degraded";
import { headerCategoryLinks } from "@/modules/store/category-tree";
import { MakeMenu, type MakeMenuMake } from "@/components/navigation/make-menu";
import { popularVehicleMakes, vehicleBrandSlug } from "@/modules/store/vehicle-catalog";
import { vehicleMakeLabel } from "@/modules/store/vehicle-label";
import { getVehicleLogo } from "@/modules/store/storefront-logos";
import { cn } from "@/lib/utils";
import { PhoneMenuButton } from "@/components/navigation/phone-menu-button";

// The make menu's list (#1772): the popular makes, static (names, slugs, logos), so the header reads no vehicle data.
const menuMakes: MakeMenuMake[] = popularVehicleMakes.slice(0, 16).map(name => {
  const logo = getVehicleLogo(name);
  return { slug: vehicleBrandSlug(name), label: vehicleMakeLabel(name), ...logo ? { logo: [logo.src, logo.width, logo.height] as [string, number, number] } : {} };
});

/**
 * The one site header: every storefront route renders this; the administration workspace has its own shell.
 * Route variants (see RouteFrame): checkout shows the logo only; phones (≤600px) stack logo and tools, a full-width search and the category strip, on every route;
 * home and the catalog pin the main row while their pages set body[data-home-scrolled] / body[data-catalog-scrolled] (600px and up).
 * On phones HeaderPin makes the whole frame (`.site-chrome`) sticky once it has left the viewport: it hides while scrolling down and
 * brings back the logo/tools and search rows, without the category strip, on the way up (#1089).
 */
/** The category strip under the header row. */
export async function SiteNav({ className }: { className?: string }) {
  const categories = await getStoreCategoriesOrEmpty();
  return <nav aria-label="Kategoriler" className={cn("site-header-nav", className)}>
    <CategoryMenu links={headerCategoryLinks(categories)} account={<SheetAccount/>} after={<MakeMenu makes={menuMakes}/>}/>
    <Link className="site-nav-robot" href="/bakim-robotu" prefetch={false}><StoreIcon name="wrench" size={14}/> Bakım Robotu</Link>
    {assistantEnabled() && <Link className="site-nav-assistant" href="/asistan" prefetch={false}>Parça Asistanı</Link>}
    {/* Home (600px up) has no header row at the top: its account, vehicles and cart bar sits at the strip's right end. */}
    <div className="nav-tools ml-auto hidden shrink-0 pl-4 min-[600px]:group-data-[route=home]/route:flex"><HeaderTools/></div>
  </nav>;
}

export async function SiteHeader() {
  return <RouteFrame pin className="site-chrome">
    <div className="site-topbar">
      <div className="site-topbar-inner">
        <div className="site-topbar-links">
          <Link href="/bilgi/teslimat" prefetch={false}>Teslimat</Link><Link href="/bilgi/hakkimizda" prefetch={false}>Hakkımızda</Link><Link href="/bilgi/yardim" prefetch={false}>Yardım merkezi</Link><Link href="/rehber" prefetch={false}>Rehber</Link>
        </div>
        <div className="site-topbar-locale"><span><span className="sr-only">Ülke: </span><span aria-hidden="true">🇹🇷</span> Türkiye</span><span><span className="sr-only">Para birimi: </span>TRY ₺</span></div>
      </div>
    </div>
    <header className="site-header">
      {/* Home (600px up) drops this row until the page scrolls: the hero carries the logo and tools; scrolled, the row pins as before. */}
      <div className="site-header-row min-[600px]:group-data-[route=home]/route:not-in-data-home-scrolled:hidden">
        <PhoneMenuButton/>
        <Link href="/" prefetch={false} className="inline-flex shrink-0 items-center">
          <BrandLogo className="site-logo"/>
        </Link>
        {/* On home the hero has its own search: this one waits (kept in place, invisible) until that one scrolls away; phones keep the hero's only. */}
        <SearchBox className="min-[601px]:group-data-[route=home]/route:not-in-data-hero-search-gone:invisible max-[600px]:group-data-[route=home]/route:hidden"/>
        <HeaderTools/>
      </div>
      {/* Home (600px up) has no row above the strip at the top: it drops the offsets that tuck it under the row and centres in its own 56px. */}
      <SiteNav className="min-[600px]:group-data-[route=home]/route:top-0 min-[600px]:group-data-[route=home]/route:mb-0 min-[600px]:group-data-[route=home]/route:h-14 min-[600px]:group-data-[route=home]/route:min-h-14 min-[600px]:group-data-[route=home]/route:py-0 min-[600px]:group-data-[route=home]/route:gap-5 min-[600px]:max-[1320px]:group-data-[route=home]/route:gap-4"/>
    </header>
  </RouteFrame>;
}
