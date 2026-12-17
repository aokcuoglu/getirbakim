import Image from "next/image";
import { PartArtImage } from "@/components/part-art-image";
import { cn } from "@/lib/utils";
import type { KitCandidate } from "@/modules/store/maintenance-kit.server";

/** A kit product's photo on a white tile (the tier cards and the product dialog rows), else the slot's part drawing. */
export function KitProductThumb({ candidate, art, className }: { candidate: KitCandidate; art: string; className?: string }) {
  return <span aria-hidden="true" className={cn("grid shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-white", className)}>
    {candidate.image ? <Image src={candidate.image.src} width={96} height={96} alt="" sizes="96px" className="size-full object-contain p-1"/> : <PartArtImage kind={art} className="w-4/5"/>}
  </span>;
}
