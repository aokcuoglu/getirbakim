"use client";

import { useState } from "react";
import Image from "next/image";
import { X, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { CatalogProductImage } from "@/modules/store/product-enrichment";
import {storeButton} from "@/components/store-button";
import {cn} from "@/lib/utils";

/** The product page's images (#581): the selected one large (zoomable), thumbnails below when there are several. */
// `compact` (#1757): the three-column product page, where the gallery shares the row with the facts and the purchase card.
export function ProductGallery({ images, alt, compact = false }: { images: CatalogProductImage[]; alt: string; compact?: boolean }) {
  const [selected, setSelected] = useState(0);
  const index = Math.min(selected, images.length - 1);
  const image = images[index];
  const label = images.length > 1 ? `${alt} (${index + 1}/${images.length})` : alt;
  const main = <Dialog>
    <DialogTrigger className={cn("group/zoom relative flex rounded-none border-0 w-full cursor-zoom-in items-center justify-center bg-white px-6 py-[30px] text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-[750px]:p-3",
      compact ? "h-[400px] rounded-xl min-[1450px]:h-[440px] max-[1000px]:h-[360px] max-[750px]:h-[300px]" : "h-[540px] min-[1450px]:h-[600px] max-[1000px]:h-[440px] max-[750px]:h-[340px]")} aria-label={`${label} görselini büyüt`}>
      <Image key={image.src} className="block size-full object-contain" src={image.src} alt={label} width={image.width} height={image.height} sizes="(max-width: 750px) 95vw, 600px" preload={index === 0} />
      <span className="absolute right-5 bottom-4 opacity-0 transition-opacity group-hover/zoom:opacity-100 group-focus-visible/zoom:opacity-100 motion-reduce:transition-none"><ZoomIn size={19}/></span>
    </DialogTrigger>
    <DialogContent showCloseButton={false} overlayClassName="bg-[#172331b3] supports-backdrop-filter:backdrop-blur-none" className="w-[min(900px,95vw)] max-w-none rounded-lg bg-white p-10 ring-0 sm:max-w-none max-[750px]:px-3 max-[750px]:pt-10 max-[750px]:pb-3 data-open:zoom-in-100">
      <DialogTitle className="sr-only">{label}</DialogTitle>
      <DialogClose render={<Button variant="ghost" size="icon" className={cn(storeButton({intent:"ghost",size:"icon"}),"absolute top-2 right-2")}/>} aria-label="Görseli kapat"><X className="size-6"/></DialogClose>
      <Image className="block h-[min(700px,72vh)] w-full object-contain" src={image.src} alt={label} width={image.width} height={image.height} sizes="90vw" />
    </DialogContent>
  </Dialog>;
  if (images.length < 2) return main;
  return <div className="flex flex-col gap-3">
    {main}
    <div className="flex gap-2 overflow-x-auto overscroll-x-contain p-1" role="group" aria-label="Ürün görselleri">
      {images.map((thumbnail, position) => <button key={thumbnail.src} type="button" aria-label={`${alt} — görsel ${position + 1}/${images.length}`} aria-pressed={position === index}
        onClick={() => setSelected(position)}
        className="flex size-[72px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border bg-white p-1.5 outline-none transition-colors hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-2 aria-pressed:border-primary motion-reduce:transition-none max-[750px]:size-16">
        <Image className="block size-full object-contain" src={thumbnail.src} alt="" width={72} height={72} />
      </button>)}
    </div>
  </div>;
}
