import Link from "next/link";
import { StoreIcon } from "@/components/site/store-icon";
import { GarageButton } from "@/components/garage/garage-button";
import { storeButton } from "@/components/store-button";
import { cn } from "@/lib/utils";
import { kitCountLabel, kitKindLabel, kitPackages } from "@/modules/store/maintenance-kit";
import type { KitSearchTarget } from "@/modules/store/kit-search.server";
import type { ShownVehicle } from "@/modules/store/vehicle-catalog";

/** The ready-made packages; with `href` each is a link to its builder, `size` marks the one the search asked for. */
export function KitPackageList({ href, size = null, className }: { href?: (size: 3 | 4 | 5 | null) => string; size?: 3 | 4 | 5 | null; className?: string }) {
  return <ul className={cn("grid gap-2.5", className)}>
    {kitPackages.map(pack => {
      const body = <>
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary text-[15px] leading-none font-bold text-white">{kitCountLabel(pack.size, true)}</span>
        <span className="min-w-0"><strong className="block text-[15px] leading-5 font-semibold">{kitCountLabel(pack.size)} {kitKindLabel(pack.slots)}{pack.size === size && <span className="ml-2 rounded-full bg-accent px-2 py-0.5 align-middle text-xs leading-4 font-semibold text-primary">Aradığın</span>}</strong><span className="block text-[13px] leading-[18px] text-muted-foreground">{pack.description}</span></span>
      </>;
      const tile = "flex items-center gap-3.5 rounded-lg border bg-white px-4 py-3";
      return <li key={pack.size}>{href
        ? <Link href={href(pack.size)} prefetch={false} className={cn(tile, "hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", pack.size === size ? "border-primary ring-1 ring-primary" : "border-border")}>{body}</Link>
        : <div className={cn(tile, "border-border")}>{body}</div>}</li>;
    })}
  </ul>;
}

const copy = {
  ready: { text: "Aracının motor tipine uyan filtre ve yağlar hazır; parçalarını seç, markalarını kendin belirle.", cta: "Setini kur" },
  engine: { text: "Set motor tipine göre kurulur; motorunu seç, uyan filtre ve yağlar hazır gelsin.", cta: "Motorunu seç" },
  pick: { text: "Aracını seç; 3'lü, 4'lü veya 5'li setini markalarını seçerek kur.", cta: "" },
};

/** Above a maintenance-kit search's results (#1862): leads to the Bakım Robotu for the garage vehicle, another vehicle's engine pick or the vehicle pick. */
export function KitSearchBlock({ target, size, href, vehicle }: { target: KitSearchTarget; size: 3 | 4 | 5 | null; href: (size: 3 | 4 | 5 | null) => string; vehicle: ShownVehicle | null }) {
  const { text, cta } = copy[target.state];
  const title = target.state === "ready" ? <>Garajındaki <strong className="font-bold">{target.vehicleName}</strong> için bakım setin hazır</>
    : target.state === "engine" ? <><strong className="font-bold">{target.label}</strong> için bakım setini kur</>
    : "Bakım seti aracına göre kurulur";
  return <section aria-labelledby="kit-search-title" className="mb-5 grid grid-cols-[minmax(0,1fr)_minmax(0,360px)] gap-x-8 gap-y-4 rounded-xl border border-border bg-tint px-6 py-5 max-[900px]:grid-cols-1 max-[600px]:px-4 max-[600px]:py-4">
    <div className="min-w-0">
      <p className="mb-2 inline-flex items-center gap-1.5 text-xs leading-4 font-semibold tracking-[.6px] text-primary"><StoreIcon name="wrench" size={14}/>BAKIM ROBOTU</p>
      <h2 id="kit-search-title" className="mb-1.5 font-display text-xl leading-7 font-extrabold tracking-[-.01em] text-balance italic">{title}</h2>
      <p className="mb-4 text-sm leading-[22px] text-muted-foreground">{text}</p>
      {target.state === "pick"
        ? <div className="[&>button]:w-full [&>button]:max-w-[340px]"><GarageButton vehicle={vehicle} variant="hero"/></div>
        : <Link href={href(size)} prefetch={false} className={cn(storeButton({ intent: "primary", size: "md" }), "inline-flex items-center justify-center max-[600px]:w-full")}>{cta}<StoreIcon name="chevron-right" size={14}/></Link>}
    </div>
    <KitPackageList href={href} size={size} className={cn(target.state === "ready" && "max-[600px]:hidden", target.state === "engine" && !size && "max-[600px]:hidden")}/>
  </section>;
}
