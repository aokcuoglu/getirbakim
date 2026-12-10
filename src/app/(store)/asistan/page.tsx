import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssistantForm } from "@/components/assistant-form";
import { requireService } from "@/modules/auth/session";
import { assistantEnabled } from "@/modules/search/assistant";
import { privatePageRobots } from "@/modules/seo/crawlers";
import { currentVehicle, garageVehicleLabel } from "@/modules/store/garage";

export const metadata: Metadata = { title: "Parça Asistanı", robots: privatePageRobots };

export default async function Assistant() {
  if (!assistantEnabled()) notFound();
  await requireService();
  const vehicle = await currentVehicle();
  return <section className="mx-auto min-h-[55vh] w-full max-w-[860px] px-8 pt-7 pb-14 max-[600px]:px-5 max-[600px]:pt-6 max-[600px]:pb-10">
    <h1 className="mb-2 text-[32px] leading-[42px] font-semibold tracking-[-0.7px] max-[600px]:text-[27px] max-[600px]:leading-[35px]">Parça Asistanı</h1>
    <p className="mb-5 text-sm leading-[22px] text-muted-foreground">
      {vehicle ? <>Garajındaki araç: <strong className="text-foreground">{garageVehicleLabel(vehicle)}</strong>. “Aracım için…” diye sorabilirsin.</>
        : <>Aracına uyan ürünleri görmek için <Link href="/garaj" className="font-semibold text-primary hover:underline">araç seç</Link>.</>}
    </p>
    <AssistantForm/>
    <p className="mt-8 text-[13px] leading-5 text-muted-foreground">Sorun, aramaya çevrilmesi için yapay zekâ hizmetine (Anthropic, yurt dışı) gönderilir; kişisel bilgi yazma.</p>
  </section>;
}
