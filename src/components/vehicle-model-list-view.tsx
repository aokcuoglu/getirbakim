"use client";
import Link from "next/link";
import { listingPath } from "@/modules/seo/paths";
import { cn } from "@/lib/utils";
import type { VehicleModelSection } from "@/modules/store/vehicle-model-sections";

export type { VehicleModelFamily, VehicleModelSection } from "@/modules/store/vehicle-model-sections";

// Rendered on the server from compact props (#1212): a client view's markup goes out once as HTML, while a server
// component's goes out twice (HTML and the RSC payload), so the long model lists of a make page stay a client view.
// With a category the links lead to the make × model × category pages (#1706).
export function VehicleModelListView({ makeSlug, categorySlug, sections, className }: { makeSlug: string; categorySlug?: string; sections: VehicleModelSection[]; className?: string }) {
  return sections.map(section => <section key={section.id} className={cn("mb-8 max-[768px]:mb-6", className)} aria-labelledby={section.id}>
    <h2 id={section.id} className="mb-[15px] text-xl leading-7 font-medium tracking-[-.4px]">{section.title}</h2>
    <div className="columns-4 gap-8 max-[992px]:columns-3 max-[768px]:columns-2 max-[420px]:columns-1">
      {/* A family's first unit slug is unique within the make (readable titles may coincide). */}
      {section.families.map(([title, models]) => <div key={models[0]?.[0] ?? title} className="model-family">
        <h3 className="model-family-title">{title}</h3>
        <ul className="model-family-list">{models.map(([slug, label, years]) => <li key={slug}><Link prefetch={false} className="model-link" href={listingPath({ makeSlug, modelSlug: slug, categorySlug })}>
          {label}{years && <span>{years}</span>}
        </Link></li>)}</ul>
      </div>)}
    </div>
  </section>);
}
