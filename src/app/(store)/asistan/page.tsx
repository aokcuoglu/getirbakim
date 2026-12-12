import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AssistantForm, AssistantVehicleHint } from "@/components/assistant-form";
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
    <AssistantVehicleHint vehicleLabel={vehicle ? garageVehicleLabel(vehicle) : null} className="mb-5"/>
    <AssistantForm/>
  </section>;
}
