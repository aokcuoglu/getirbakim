import Link from "next/link";
import { StoreIcon } from "@/components/site/store-icon";
import { storeButton } from "@/components/store-button";
import { cn } from "@/lib/utils";
import type { VehicleOnlyMatch } from "@/modules/store/vehicle-only-search";

const row = "flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border bg-white px-4 py-2.5 text-sm leading-5 font-semibold hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * Above the results of a search that names only a vehicle (#1873): the generations to choose from, or the one model's page
 * (a one-word search such as "golf" does not redirect, it offers the page). The products below stay the search's.
 */
export function VehicleSearchBlock({ match, query }: { match: VehicleOnlyMatch; query: string }) {
  const choose = match.kind === "choose";
  const title = choose ? `Hangi ${match.make.label} ${match.family}?` : `${match.unit.label} yedek parçaları`;
  const text = choose ? `Aramanla eşleşen ${match.total} model var. Modelini seç, o araca bağlı parçaları gör.`
    : "Bu araca bağlı parçalar model sayfasında. Motor tipini seçersen liste aracına göre daralır.";
  return <section aria-labelledby="vehicle-search-title" className="mb-5 rounded-xl border border-border bg-tint px-6 py-5 max-[600px]:px-4 max-[600px]:py-4">
    <p className="mb-2 inline-flex items-center gap-1.5 text-xs leading-4 font-semibold tracking-[.6px] text-primary"><StoreIcon name="car-front" size={14}/>ARAÇ MODELİ</p>
    <h2 id="vehicle-search-title" className="mb-1.5 font-display text-xl leading-7 font-extrabold tracking-[-.01em] text-balance italic">{title}</h2>
    <p className="mb-4 text-sm leading-[22px] text-muted-foreground">{text}</p>
    {choose
      ? <>
        <ul className="grid grid-cols-2 gap-2.5 max-[600px]:grid-cols-1">
          {match.units.map(unit => <li key={unit.slug}><Link href={unit.path} prefetch={false} className={row}><span className="min-w-0">{unit.label}{unit.years && ` (${unit.years})`}</span><StoreIcon name="chevron-right" size={14} className="shrink-0 text-primary"/></Link></li>)}
        </ul>
        {match.total > match.units.length && <Link href={match.make.path} prefetch={false} className={cn(storeButton({ intent: "secondary", size: "md" }), "mt-3 inline-flex items-center justify-center max-[600px]:w-full")}>Tüm {match.make.label} modelleri<StoreIcon name="chevron-right" size={14}/></Link>}
      </>
      : <Link href={match.unit.path} prefetch={false} className={cn(storeButton({ intent: "primary", size: "md" }), "inline-flex items-center justify-center max-[600px]:w-full")}>Modele git<StoreIcon name="chevron-right" size={14}/></Link>}
    <p className="mt-4 text-[13px] leading-[18px] text-muted-foreground">Aşağıda “{query}” adını içeren ürünler listeleniyor.</p>
  </section>;
}
