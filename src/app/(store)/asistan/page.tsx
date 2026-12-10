import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AssistantForm } from "@/components/assistant-form";
import { currentAccount } from "@/modules/auth/session";
import { loginPath } from "@/modules/auth/return-to";
import { assistantEnabled } from "@/modules/search/assistant";
import { privatePageRobots } from "@/modules/seo/crawlers";
import { currentVehicle, garageVehicleLabel } from "@/modules/store/garage";

export const metadata: Metadata = { title: "Parça Asistanı", robots: privatePageRobots };

export default async function Assistant() {
  if (!assistantEnabled()) notFound();
  // The proxy only records the return path of /yonetim, so the way back to the assistant is named here.
  if (!(await currentAccount())?.approved) redirect(loginPath("/asistan"));
  const vehicle = await currentVehicle();
  return <section className="mx-auto min-h-[55vh] w-full max-w-[860px] px-8 pt-7 pb-14 max-[600px]:px-5 max-[600px]:pt-6 max-[600px]:pb-10">
    <h1 className="mb-2 text-[32px] leading-[42px] font-semibold tracking-[-0.7px] max-[600px]:text-[27px] max-[600px]:leading-[35px]">Parça Asistanı</h1>
    <p className="mb-5 text-sm leading-[22px] text-muted-foreground">
      {vehicle ? <>Garajındaki araç: <strong className="text-foreground">{garageVehicleLabel(vehicle)}</strong>. “Aracım için…” diye sorabilirsin.</>
        : <>Aracına uyan ürünleri görmek için <Link href="/garaj" className="font-semibold text-primary hover:underline">araç seç</Link>.</>}
    </p>
    <AssistantForm/>
  </section>;
}
