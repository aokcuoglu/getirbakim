"use client";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { listingPath } from "@/modules/seo/paths";
import { cn } from "@/lib/utils";
import type { VehicleModelSection } from "@/modules/store/vehicle-model-sections";

export type { VehicleModelFamily, VehicleModelSection } from "@/modules/store/vehicle-model-sections";

// Rendered on the server from compact props (#1212): a client view's markup goes out once as HTML, while a server
// component's goes out twice (HTML and the RSC payload), so the long model lists of a make page stay a client view.
// With a category the links lead to the make × model × category pages (#1706).
// `collapsed` (a make × category page's block below the products, #1709) wraps the families in a native <details>, closed by
// default: the links stay in the server HTML, and the summary carries the title and the number of generations.
export function VehicleModelListView({ makeSlug, categorySlug, sections, className, collapsed = false }: { makeSlug: string; categorySlug?: string; sections: VehicleModelSection[]; className?: string; collapsed?: boolean }) {
  const heading = "text-xl leading-7 font-medium tracking-[-.4px]";
  const units = (section: VehicleModelSection) => section.families.reduce((sum, [, models]) => sum + models.length, 0);
  return sections.map(section => <section key={section.id} className={cn("mb-8 max-[768px]:mb-6", className)} aria-labelledby={section.id}>
    {collapsed ? <details className="group border-t border-border pt-4">
      <summary className="flex cursor-pointer items-center justify-between gap-3 pb-4 focus-visible:outline-2 focus-visible:outline-ring"><h2 id={section.id} className={heading}>{section.title}</h2><span className="shrink-0 text-[13px] leading-[18px] text-muted-foreground">{units(section)} nesil<ChevronDown aria-hidden size={18} className="ml-2 inline transition-transform group-open:rotate-180" /></span></summary>
      <Families makeSlug={makeSlug} categorySlug={categorySlug} section={section} />
    </details> : <>
      <h2 id={section.id} className={cn("mb-[15px]", heading)}>{section.title}</h2>
      <Families makeSlug={makeSlug} categorySlug={categorySlug} section={section} />
    </>}
  </section>);
}

function Families({ makeSlug, categorySlug, section }: { makeSlug: string; categorySlug?: string; section: VehicleModelSection }) {
  return <>
    <div className="columns-4 gap-8 max-[992px]:columns-3 max-[768px]:columns-2 max-[420px]:columns-1">
      {/* A family's first unit slug is unique within the make (readable titles may coincide). */}
      {section.families.map(([title, models]) => <div key={models[0]?.[0] ?? title} className="model-family">
        <h3 className="model-family-title">{title}</h3>
        <ul className="model-family-list">{models.map(([slug, label, years]) => <li key={slug}><Link prefetch={false} className="model-link" href={listingPath({ makeSlug, modelSlug: slug, categorySlug })}>
          {label}{years && <span>{years}</span>}
        </Link></li>)}</ul>
      </div>)}
    </div>
  </>;
}
