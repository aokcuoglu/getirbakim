import { StoreIcon } from "@/components/site/store-icon";
import { pageMetadata } from "@/lib/site";
import { oilGuideData } from "@/modules/store/oil-guide.server";
import { currentVehicle } from "@/modules/store/garage";
import { shownVehicle } from "@/modules/store/vehicle-label";
import { OilGuide } from "@/components/oil-guide";
import { GarageButton } from "@/components/garage/garage-button";
import { VehicleHeroImage } from "@/components/garage/vehicle-image";

export const metadata = pageMetadata({
  title: "Motor yağı rehberi: kalınlık, sınıf ve litre",
  description: "Motor yağında 5W-30, 5W-40 gibi kalınlıkların ne anlama geldiğini öğren; markaları kullanım tipine göre karşılaştır, aracına yetecek litreyi seç ve sepete ekle.",
  path: "/motor-yagi-rehberi",
});

export default async function OilGuidePage() {
  const [data, saved] = await Promise.all([oilGuideData(), currentVehicle()]);
  const vehicle = shownVehicle(saved);
  return <div className="bg-tint pb-16">
    <section className="hero-gradient pt-12 pb-16 text-white max-md:pt-8 max-md:pb-12">
      <div className="mx-auto flex w-full max-w-[1350px] flex-col items-center px-[15px] text-center">
        <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-white/15"><StoreIcon name="droplet" size={24} aria-hidden="true" /></span>
        <h1 className="m-0 font-display text-[40px] leading-[48px] font-extrabold tracking-[-.02em] italic max-md:text-[28px] max-md:leading-9">Motor yağı rehberi</h1>
        <p className="mt-3 mb-0 max-w-[640px] text-base leading-6 text-white/85 max-md:text-sm">Adım adım aracınıza uygun yağı beraber seçelim.</p>
      </div>
    </section>
    <div className="mx-auto -mt-8 w-full max-w-[1100px] px-[15px]">
      {/* Step 1: the vehicle. With it the grade, oil class and litres are marked for the customer; it opens the site's vehicle picker. */}
      <section aria-labelledby="oil-vehicle-title" className="mb-8 rounded-2xl border border-border bg-white p-6 shadow-[0_8px_24px_#13235e14] max-md:p-4">
        {vehicle ? <div className="flex items-center gap-5 max-md:flex-col max-md:items-stretch">
          <div className="w-[220px] shrink-0 overflow-hidden rounded-xl max-md:w-full [&>span]:px-2"><VehicleHeroImage image={data.vehicleImage} alt={`${vehicle.makeLabel} ${vehicle.modelLabel}`} /></div>
          <div className="min-w-0 flex-1">
            <h2 id="oil-vehicle-title" className="m-0 flex items-center gap-2 text-[13px] font-semibold text-primary"><StoreIcon name="check" size={16} aria-hidden="true" />1. Aracın seçili</h2>
            <p className="mt-1 mb-3 text-xl leading-7 font-bold">{[vehicle.makeLabel, vehicle.modelLabel].join(" ")} <span className="font-medium text-muted-foreground">{[vehicle.engine, vehicle.year].filter(Boolean).join(" · ")}</span></p>
            {data.vehicle ? <div className="flex flex-wrap gap-2 text-sm">
              {data.vehicle.grades.length > 0 && <span className="rounded-full bg-accent px-3 py-1 text-accent-foreground">{data.vehicle.estimated ? "Bu modelde genellikle" : "Önerilen kalınlık"}: <strong>{data.vehicle.grades.join(", ")}</strong></span>}
              {data.vehicle.acea.length > 0 && <span className="rounded-full bg-accent px-3 py-1 text-accent-foreground">ACEA: <strong>{data.vehicle.acea.join(", ")}</strong></span>}
              {data.vehicle.capacity && <span className="rounded-full bg-accent px-3 py-1 text-accent-foreground">Yağ miktarı: <strong>{data.vehicle.capacity}</strong></span>}
            </div> : <p className="m-0 flex w-fit items-start gap-2 rounded-xl bg-warning-subtle px-3 py-2 text-[13px] leading-5 text-warning" role="status"><StoreIcon name="circle-alert" size={16} className="mt-0.5 shrink-0" aria-hidden="true" />Bu araç için yağ bilgisi bulamadık; aşağıdan motorunu en iyi anlatan seçeneği işaretle.</p>}
            {data.vehicle?.estimated && <p className="mt-2 mb-0 text-xs text-muted-foreground">Motorunu eklersen önerimiz kesinleşir.</p>}
          </div>
          <div className="flex shrink-0 flex-col gap-2 max-md:flex-row max-md:flex-wrap">
            {!vehicle.engine && <GarageButton vehicle={vehicle} variant="home" searchFirst label="Motorunu ekle" className="min-h-11 rounded-full border-primary bg-primary px-5 text-sm text-primary-foreground shadow-cta hover:border-brand-strong hover:bg-brand-strong hover:text-primary-foreground" />}
            <GarageButton vehicle={vehicle} variant="home" searchFirst label="Aracı değiştir" className="min-h-11 rounded-full border-transparent bg-muted px-5 text-sm text-foreground shadow-none hover:border-transparent hover:bg-accent hover:text-foreground" />
          </div>
        </div> : <div className="flex flex-col items-center gap-4 py-2 text-center">
          <span className="grid size-14 place-items-center rounded-full bg-accent text-primary"><StoreIcon name="car-front" size={28} aria-hidden="true" /></span>
          <div>
            <h2 id="oil-vehicle-title" className="m-0 text-xl font-bold">1. Önce aracını seç</h2>
            <p className="mt-1 mb-0 max-w-[520px] text-sm text-muted-foreground">Aracını seçersen önerilen kalınlığı, yağ sınıfını ve yetecek litreyi biz işaretleriz. Motorunu da seçmen yeterli.</p>
          </div>
          <GarageButton vehicle={vehicle} variant="home" searchFirst label="Aracını seç" className="min-h-12 rounded-full border-primary bg-primary px-6 text-[15px] text-primary-foreground shadow-cta hover:border-brand-strong hover:bg-brand-strong hover:text-primary-foreground" />
          <a href="#oil-grade-title" className="text-[13px] text-muted-foreground underline-offset-4 hover:text-primary hover:underline">Aracımı seçmeden devam et</a>
        </div>}
      </section>
      {data.lines.length ? <OilGuide key={[saved?.make, saved?.model, saved?.year, saved?.vehicleId].join("|")} data={data} /> : <p className="rounded-2xl bg-white p-8 text-center text-sm text-muted-foreground">Motor yağı ürünleri şu an yüklenemedi.</p>}
    </div>
  </div>;
}
