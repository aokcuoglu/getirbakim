import { Fragment } from "react";
import Link from "next/link";
import { StoreIcon } from "@/components/site/store-icon";
import { PartArt } from "@/components/part-art";
import { ProductGallery } from "@/components/product-gallery";
import { CopyCodeButton } from "@/components/copy-code-button";
import { ProductReviewsSection, RatingStars } from "@/components/product-reviews";
import { storeButton } from "@/components/store-button";
import { Button } from "@/components/ui/button";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { legalSectionHref } from "@/content/legal";
import { cn } from "@/lib/utils";
import type { Crumb } from "@/modules/seo/structured-data";
import type { CatalogProductImage } from "@/modules/store/product-enrichment";
import { ratingText, reviewsAnchor, type ProductReviews } from "@/modules/store/review-display";

/**
 * The page of a product the store no longer sells (#1728): name, image, codes, a "no longer sold" note with a way to
 * similar products, and the approved reviews, which stay published (REVIEW_PUBLISHED_KEEP_MONTHS). Nothing to buy: no
 * price, stock, cart, restock request or garage check, and no structured data (the page is noindex).
 */
export function DiscontinuedProduct({ title, brand, partNumber, images, art, trail, similar, reviews, path }: {
  title: string; brand: string; partNumber: string; images: CatalogProductImage[]; art?: string; trail: Crumb[];
  similar: { href: string; label: string }; reviews: ProductReviews | null; path: string;
}) {
  const crumbLink = "transition-colors hover:text-brand-strong max-[750px]:inline-flex max-[750px]:min-h-11 max-[750px]:items-center";
  const sectionTitle = "mb-7 text-[26px] leading-[34px] font-semibold tracking-[-.6px] max-[750px]:mb-5 max-[750px]:text-[23px] max-[750px]:leading-[30px]";
  const shell = "mx-auto w-full max-w-[1440px] px-3.5 min-[1450px]:px-8 max-[750px]:px-4";
  return <div className="text-sm leading-5 text-foreground"><section className={shell}>
    <Breadcrumb aria-label="Sayfa yolu" className="py-3 max-[750px]:py-0">
      <BreadcrumbList className="gap-[7px] text-[13px] leading-5 text-muted-foreground max-[750px]:flex-nowrap max-[750px]:overflow-x-auto max-[750px]:whitespace-nowrap max-[750px]:[scrollbar-width:none] max-[750px]:[&::-webkit-scrollbar]:hidden">
        {trail.map((crumb, index) => index === trail.length - 1
          ? <BreadcrumbItem key={crumb.path} className="max-[750px]:shrink-0"><BreadcrumbPage className="text-inherit max-[750px]:block max-[750px]:max-w-[60vw] max-[750px]:truncate">{crumb.name}</BreadcrumbPage></BreadcrumbItem>
          : <Fragment key={crumb.path}><BreadcrumbItem className="max-[750px]:shrink-0"><BreadcrumbLink className={crumbLink} render={<Link href={crumb.path}/>}>{crumb.name}</BreadcrumbLink></BreadcrumbItem>
            <BreadcrumbSeparator className="max-[750px]:shrink-0 [&>svg]:size-[13px]"><StoreIcon name="chevron-right" aria-hidden="true"/></BreadcrumbSeparator></Fragment>)}
      </BreadcrumbList>
    </Breadcrumb>
    <div className="grid grid-cols-2 items-start gap-4 max-[750px]:grid-cols-1 max-[750px]:gap-3">
      <div className="min-w-0">
        {images.length ? <ProductGallery images={images} alt={`${brand} ${partNumber} ${title}`.trim()}/>
          : <div className="flex h-[540px] items-center justify-center p-12 max-[1000px]:h-[440px] max-[750px]:h-[340px] max-[750px]:p-3"><PartArt kind={art} className="h-[400px] w-full"/></div>}
      </div>
      <div className="pb-10 max-[750px]:pb-6">
        <h1 className="mb-2 text-[36px] leading-[42px] font-semibold tracking-[-1px] wrap-anywhere max-[1000px]:text-[30px] max-[1000px]:leading-9 max-[750px]:text-[27px] max-[750px]:leading-[34px] max-[750px]:tracking-[-.7px]">{title}</h1>
        {reviews && <a className="mb-3 inline-flex min-h-11 items-center gap-2 text-[13px] text-primary hover:underline" href={`#${reviewsAnchor}`}><RatingStars value={reviews.average} small/>{ratingText(reviews.average)} · {reviews.total} değerlendirme</a>}
        <dl className="my-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
          {brand && <div className="flex items-center gap-2"><dt className="text-muted-foreground">Marka</dt><dd className="m-0 font-semibold">{brand}</dd></div>}
          {partNumber && <div className="flex min-w-0 items-center gap-2"><dt className="text-muted-foreground">Ürün kodu</dt><dd className="m-0 flex min-w-0 items-center gap-1"><span className="min-w-0 rounded-lg border border-border bg-tint px-2.5 py-1 font-mono text-sm font-semibold wrap-anywhere">{partNumber}</span><CopyCodeButton code={partNumber}/></dd></div>}
        </dl>
        <div className="my-5 flex items-start gap-3 rounded-[5px] border border-border bg-tint px-4 py-4">
          <StoreIcon name="info" size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-primary"/>
          <div><h2 className="text-base leading-6 font-semibold">Bu ürün artık satılmıyor</h2>
            <p className="mt-1 text-muted-foreground">Bu ürünü artık satışa sunmuyoruz.{reviews?.total ? " Daha önce satın alan müşterilerimizin değerlendirmelerini aşağıda okuyabilirsin." : ""}</p></div>
        </div>
        <Button nativeButton={false} className={cn(storeButton({ intent: "primary" }), "max-[750px]:w-full")} render={<Link href={similar.href}/>}>{similar.label}<StoreIcon name="chevron-right" size={16} aria-hidden="true"/></Button>
      </div>
    </div>
  </section>
  {reviews && <div className="border-t border-border bg-tint pt-2 pb-[60px] max-[750px]:pt-0 max-[750px]:pb-10"><div className={shell}>
    <div className="max-w-[960px]"><ProductReviewsSection reviews={reviews} path={path} rulesHref={legalSectionHref("uyelik-ve-kullanim-kosullari", "Ürün Değerlendirmeleri")} titleClassName={sectionTitle}/></div>
  </div></div>}
  </div>;
}
