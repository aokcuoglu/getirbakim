import type { ComponentProps } from "react";
import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { StoreIcon } from "@/components/site/store-icon";
import { IntentLink } from "@/components/intent-link";
import { MaintenanceRobotBanner } from "@/components/maintenance-robot-banner";
import { OilGuideBanner } from "@/components/oil-guide-banner";
import { homeFeatured, homeTrust, type HomeTrustIcon } from "@/content/home";
import { catalogPath, categoryPath } from "@/modules/seo/paths";

const icons: Record<HomeTrustIcon, ComponentProps<typeof StoreIcon>["name"]> = { search: "search", return: "rotate-ccw", truck: "truck" };

/** Three policy-backed facts under the hero; phones show the titles only, one per row. */
export function HomeTrustLine() {
  return <div className="border-b border-border bg-white">
    <ul aria-label="Alışveriş bilgileri" className="mx-auto grid w-full max-w-[1350px] grid-cols-3 gap-4 px-[15px] max-md:gap-2 max-md:py-3">
      {homeTrust.map(({ icon, title, text, href }) => {
        return <li key={icon}>
          <Link href={href} prefetch={false} className="flex min-h-11 items-center gap-3 py-4 text-foreground hover:text-primary max-md:h-full max-md:flex-col max-md:justify-center max-md:gap-1.5 max-md:rounded-xl max-md:bg-tint max-md:px-1.5 max-md:py-3 max-md:text-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary max-md:size-8 max-md:rounded-lg"><StoreIcon name={icons[icon]} size={20}/></span>
            <span className="min-w-0"><strong className="block text-sm leading-5 font-bold max-md:text-xs max-md:leading-4 max-md:font-semibold">{title}</strong><span className="block text-[13px] leading-[18px] text-muted-foreground max-md:hidden">{text}</span></span>
          </Link>
        </li>;
      })}
    </ul>
  </div>;
}

type Category = { id: number; slug: string };

/** The banner plus two static category cards and the full-width engine oil guide row; no carousel. */
export function HomeFeaturedCards({ categories }: { categories: Category[] }) {
  return <section aria-label="Öne çıkanlar" className="grid grid-cols-2 gap-4 xl:grid-cols-[2fr_1fr_1fr]">
    <div className="col-span-2 min-w-0 xl:col-span-1"><MaintenanceRobotBanner/></div>
    {homeFeatured.map(card => {
      const category = categories.find(({ id }) => id === card.category);
      const { props: mobile } = getImageProps({ src: "/media/site/images/" + card.mobileImage, width: 360, height: 292, alt: "", unoptimized: true });
      return <IntentLink key={card.image} href={category ? categoryPath(category.slug) : catalogPath} className="relative block h-[292px] min-w-0 overflow-hidden rounded-2xl bg-foreground text-white after:absolute after:inset-[65%_0_0] after:bg-[linear-gradient(transparent,#0008_30%,#000_90%)] max-md:h-40">
        <picture className="absolute inset-0">
          <source media="(max-width: 767.98px)" srcSet={mobile.srcSet ?? mobile.src} width={360} height={292}/>
          <Image src={"/media/site/images/" + card.image} fill sizes="(max-width:768px) 50vw, (max-width:1279px) 50vw, 322px" alt={card.alt} unoptimized className="object-cover"/>
        </picture>
        <span className="absolute top-5 left-5 z-[1] rounded-full bg-primary px-3 py-1.5 text-sm leading-5 font-semibold text-white max-md:top-3 max-md:left-3 max-md:text-xs">{card.label}</span>
        <div className="absolute inset-x-0 bottom-5 z-[1] px-5 [text-shadow:1px_1px_2px_black] max-md:bottom-3 max-md:px-3"><h2 className="mb-1 font-display text-xl leading-[26px] font-extrabold tracking-[-.02em] italic max-md:text-base max-md:leading-5">{card.title}</h2><p className="text-sm leading-5 max-md:hidden">{card.description}</p></div>
      </IntentLink>;
    })}
    <div className="col-span-2 min-w-0 xl:col-span-3"><OilGuideBanner/></div>
  </section>;
}
