import type { ComponentProps } from "react";
import Image from "next/image";
import Link from "next/link";
import { StoreIcon } from "@/components/site/store-icon";
import { currentVehicle, garageVehicleLabel } from "@/modules/store/garage";
import { shownVehicle } from "@/modules/store/vehicle-label";
import { fitmentVehicle } from "@/modules/store/fitment-level.server";
import { maintenanceKitOptions } from "@/modules/store/maintenance-kit.server";
import { familyVehicleRef } from "@/modules/store/vehicle-catalog.server";
import { kitSearchModels } from "@/modules/store/kit-search.server";
import { KitPackageList } from "@/components/kit-search-block";
import { catalogPath } from "@/modules/seo/paths";
import { GarageButton } from "@/components/garage/garage-button";
import { z } from "zod";
import { pageMetadata } from "@/lib/site";
import { KitBuilder } from "./kit-builder";

export const metadata = pageMetadata({
  title: "Bakım Robotu: aracına uygun bakım seti",
  description: "Garajındaki araç için filtre ve motor yağı bakım setini parça parça kur, her parçada ürününü seç; set görselini ve toplam fiyatı anında gör, tek tıkla sepete ekle.",
  path: "/bakim-robotu",
});

const steps: { icon: ComponentProps<typeof StoreIcon>["name"]; title: string; text: string }[] = [
  { icon: "car-front", title: "Aracını seç", text: "Motor tipine uyan ürünler listelenir." },
  { icon: "layers", title: "Parçaları belirle", text: "Filtreleri ve motor yağını ekle ya da çıkar." },
  { icon: "images", title: "Ürünleri seç", text: "Ekonomik, Ustaların Tercihi, Premium ya da Diğer." },
  { icon: "shopping-cart", title: "Sepete ekle", text: "Tüm parçalar araç bilginle sepete girer." },
];
const perks = ["Yalnız aracına uyan filtre ve yağlar", "Her parçada Ekonomik, Ustaların Tercihi veya Premium öneri", "Set görseli ve toplam fiyat anında"];

// A kit search ("clio 6 bakım seti", #1862) links here with the vehicle words and the package size; anything else is ignored.
const kitQuery = z.object({
  arac: z.string().trim().max(120).catch(""),
  paket: z.enum(["3", "4", "5"]).transform(size => Number(size) as 3 | 4 | 5).optional().catch(undefined),
});

type PageState = "ready" | "engine" | "freeText" | "stale" | "noParts" | "none";
/** The explanation shown instead of the builder when there is no kit to build. */
function emptyCopy(state: PageState, vehicleName: string | null): { title: string; text: string } {
  switch (state) {
    case "engine": return { title: "Motor hacmini seç", text: `“${vehicleName}” motor bilgisi olmadan kaydedilmiş. Bakım seti motora göre kurulur; motor hacmini seç, uyan parçalar hemen listelensin.` };
    case "freeText": return { title: "Aracını katalogdan seç", text: `“${vehicleName}” serbest metinle kaydedilmiş. Bakım seti için aracını marka, model ve motor tipiyle katalogdan seçmen gerekiyor.` };
    case "stale": return { title: "Aracını yeniden seç", text: "Kayıtlı aracın katalogda bulunamadı. Marka, model ve motorunu yeniden seç." };
    case "noParts": return { title: "Bu araç için bakım parçası bulunamadı", text: "Şu an bu motora bağlı filtre ya da yağ listelenmiyor. Katalogdan arayabilir ya da başka bir araç seçebilirsin." };
    default: return { title: "Önce aracını seç", text: "Bakım seti aracın motor tipine göre kurulur. Garajından marka, model ve motor tipini seçerek başla." };
  }
}

export default async function MaintenanceRobot({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { arac, paket } = kitQuery.parse(Object.fromEntries(Object.entries(await searchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value])));
  const vehicle = await currentVehicle();
  const resolved = await fitmentVehicle(vehicle);
  const typeId = resolved?.typeId ?? null;
  // A vehicle saved by model alone has no engine type; its catalog position lets the picker open at the engine step.
  const [options, match, engineRef] = await Promise.all([typeId ? maintenanceKitOptions(typeId) : null, arac ? kitSearchModels(arac, resolved?.modelId ?? null) : null,
    vehicle && !typeId && !vehicle.vehicleId ? familyVehicleRef(vehicle) : null]);
  // The searched vehicle is not the garage one: the vehicle sheet opens with its words so the shopper picks the engine. Words naming no model open nothing.
  const askVehicle = Boolean(match?.total && !(typeId && match.garage));
  const vehicleName = vehicle ? garageVehicleLabel(vehicle) : null;
  const ready = Boolean(options && vehicleName && options.slots.some(slot => slot.candidates.length));
  const state: PageState = ready ? "ready" : engineRef ? "engine" : vehicle && !vehicle.vehicleId ? "freeText" : vehicle && !typeId ? "stale" : typeId ? "noParts" : "none";
  const copy = emptyCopy(state, vehicleName);
  return <div className="bg-white text-sm leading-5 text-foreground">
    <section className="hero-gradient relative overflow-hidden text-white">
      <span aria-hidden="true" className="pointer-events-none absolute -top-40 -right-24 size-[520px] rounded-full bg-white/[.06]"/>
      <span aria-hidden="true" className="pointer-events-none absolute -bottom-48 left-[30%] size-[380px] rounded-full bg-white/[.06]"/>
      <div className="relative mx-auto grid w-full max-w-[1384px] grid-cols-[minmax(0,1fr)_400px] items-center gap-12 px-8 pt-12 pb-14 max-[1000px]:grid-cols-[minmax(0,1fr)_280px] max-[1000px]:gap-8 max-[760px]:grid-cols-1 max-[600px]:px-[15px] max-[600px]:pt-8 max-[600px]:pb-9">
        <div className="min-w-0">
          <p className="mb-4 flex items-center gap-2">
            <span className="rounded-full bg-success-subtle px-2.5 py-1 text-[11px] leading-4 font-bold tracking-[.6px] text-success">YENİ</span>
            <span className="inline-flex items-center gap-1.5 text-[13px] leading-5 font-semibold tracking-[.8px] text-white/80"><StoreIcon name="wrench" size={15}/>BAKIM ROBOTU</span>
          </p>
          <h1 className="mb-3 max-w-[620px] font-display text-balance text-[40px] leading-[48px] font-extrabold tracking-[-.02em] italic max-[1000px]:text-[34px] max-[1000px]:leading-[42px] max-[600px]:text-[28px] max-[600px]:leading-9">Aracının bakım setini dakikalar içinde kur</h1>
          <p className="mb-5 max-w-[560px] text-[15px] leading-6 text-white/85">Parçalarını belirle, her parçada üç öneriden birini ya da dilediğin ürünü seç; set görselin ve toplam fiyatın anında hazırlanır.</p>
          <ul className="mb-7 grid gap-2 text-sm leading-5 text-white/90 max-[600px]:mb-6">
            {perks.map(perk => <li key={perk} className="flex items-center gap-2.5"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-white/15"><StoreIcon name="check" size={13} strokeWidth={2.5}/></span>{perk}</li>)}
          </ul>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 [&>button]:h-14 [&>button]:min-h-14 [&>button]:w-[360px] max-[600px]:[&>button]:w-full">
            <GarageButton vehicle={shownVehicle(vehicle)} variant="catalog" edit requireEngine defaultOpen={askVehicle} initialQuery={askVehicle ? arac : undefined}/>
            <span className="text-[13px] leading-5 text-white/70">{state === "ready" ? "Setin aşağıda hazır; aracını buradan değiştirebilirsin." : state === "engine" ? "Setin için motor hacmini seç." : "Başlamak için aracını seç."}</span>
          </div>
        </div>
        <div className="relative max-[760px]:hidden">
          <div className="rotate-[2.5deg] overflow-hidden rounded-xl bg-white p-2 shadow-[0_24px_60px_#0a254080]">
            <Image src="/media/site/images/bakim-robotu-set.webp" width={720} height={666} alt="Örnek 3'lü filtre seti: hava, yağ ve polen filtresi" priority unoptimized className="h-auto w-full rounded-lg"/>
          </div>
          <p className="absolute -bottom-4 -left-6 flex items-center gap-2 rounded-lg bg-white px-3.5 py-2.5 text-[13px] leading-5 font-semibold text-foreground shadow-[0_10px_30px_#0a254040] max-[1000px]:-left-3">
            <StoreIcon name="images" size={17} className="text-primary"/>Set görselin seçimine göre oluşur</p>
        </div>
      </div>
    </section>
    <section aria-label="Nasıl çalışır" className="border-b border-border bg-muted">
      <ol className="mx-auto grid max-w-[1384px] grid-cols-4 px-8 max-[900px]:grid-cols-2 max-[600px]:px-[15px]">
        {steps.map(({ icon, title, text }, index) => <li key={title} className="flex items-center gap-3 border-border py-5 pr-4 not-first:border-l not-first:pl-6 max-[900px]:nth-3:border-l-0 max-[900px]:nth-3:pl-0 max-[900px]:nth-[n+3]:border-t max-[600px]:gap-2.5 max-[600px]:py-3.5 max-[600px]:pr-2 max-[600px]:not-first:pl-3 max-[600px]:nth-3:pl-0">
          <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-white text-primary ring-1 ring-border max-[600px]:size-9"><StoreIcon name={icon} size={20} strokeWidth={1.6}/>
            <span className="absolute -top-1 -right-1 grid size-[18px] place-items-center rounded-full bg-primary text-[11px] leading-none font-semibold text-white">{index + 1}</span></span>
          <span className="min-w-0"><strong className="block text-[15px] leading-5 font-semibold max-[600px]:text-[13px]">{title}</strong><span className="mt-0.5 block text-[13px] leading-[18px] text-muted-foreground max-[600px]:hidden">{text}</span></span>
        </li>)}
      </ol>
    </section>
    <section className="mx-auto w-[calc(100%-30px)] max-w-[1320px] pb-[60px]">
      <nav aria-label="Sayfa yolu" className="flex min-h-[45px] flex-wrap items-center gap-[5px] pt-2 pb-4 text-[13px] leading-[21px] text-muted-foreground max-[600px]:text-xs">
        <Link href="/" className="hover:text-primary hover:underline underline-offset-4">Ana sayfa</Link><StoreIcon name="chevron-right" size={10}/><span aria-current="page">Bakım Robotu</span>
      </nav>
      {state === "ready" && options && vehicleName ? <KitBuilder key={typeId} slots={options.slots} vehicleName={vehicleName} oilCapacityLabel={options.oilCapacityLabel} oilViscosities={options.oilSpec?.viscosities ?? []} initialSize={paket}/>
        : <div className="mx-auto my-4 grid max-w-[1000px] grid-cols-2 overflow-hidden rounded-xl border border-border bg-white max-[760px]:grid-cols-1">
          <div className="flex flex-col justify-center px-10 py-10 max-[600px]:px-5 max-[600px]:py-7">
            <span className="mb-4 grid size-12 place-items-center rounded-full bg-accent text-primary"><StoreIcon name="car-front" size={26} strokeWidth={1.6}/></span>
            <h2 className="mb-2 text-[24px] leading-[31px] font-semibold tracking-[-.5px]">{copy.title}</h2>
            <p className="mb-6 text-sm leading-[22px] text-muted-foreground">{copy.text}</p>
            {state === "engine" ? <GarageButton vehicle={shownVehicle(vehicle)} variant="home" requireEngine engineStart={engineRef ?? undefined} label="Motor hacmini seç" className="min-h-12 w-fit rounded-full border-primary bg-primary px-6 text-[15px] text-primary-foreground shadow-cta hover:border-brand-strong hover:bg-brand-strong hover:text-primary-foreground"/>
              : <div className="[&>button]:h-12 [&>button]:min-h-12 [&>button]:w-full [&>button]:max-w-[340px] [&>button]:border-border [&>button]:text-foreground"><GarageButton vehicle={shownVehicle(vehicle)} variant="catalog" requireEngine/></div>}
            {state === "noParts" && <Link href={catalogPath} className="mt-4 w-fit text-sm font-semibold text-primary underline-offset-4 hover:underline">Katalogda ara</Link>}
          </div>
          <div className="border-l border-border bg-tint px-8 py-8 max-[760px]:border-t max-[760px]:border-l-0 max-[600px]:px-5 max-[600px]:py-6">
            <p className="mb-4 text-xs leading-4 font-semibold tracking-[.6px] text-muted-foreground uppercase">Örnek setler</p>
            <KitPackageList/>
            <p className="mt-4 text-xs leading-[18px] text-muted-foreground">Aracını seçince uyan parçalar hazır gelir; istediğin parçayı ekleyip çıkarabilirsin.</p>
          </div>
        </div>}
    </section>
  </div>;
}
