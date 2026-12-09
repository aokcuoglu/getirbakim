import type { CSSProperties } from "react";
import Link from "next/link";
import { StoreIcon } from "@/components/site/store-icon";
import { Button } from "@/components/ui/button";
import { storeButton } from "@/components/store-button";
import { cn } from "@/lib/utils";
import { ratingText, reviewsAnchor, reviewsHref, type ProductReviews } from "@/modules/store/review-display";

const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeZone: "Europe/Istanbul" });

/** Five stars filled to `value` (see .rating-stars); the label carries the meaning. */
export function RatingStars({ value, small = false }: { value: number; small?: boolean }) {
  return <span className={cn("rating-stars", small && "rating-stars-sm")} style={{ "--rating": value } as CSSProperties} role="img" aria-label={`5 üzerinden ${ratingText(value)}`}/>;
}

/** The approved reviews of a product (#1717); paging is server-side (`?yorumlar=`), so this ships no script. */
export function ProductReviewsSection({ reviews, path, rulesHref, titleClassName }: { reviews: ProductReviews; path: string; rulesHref: string; titleClassName: string }) {
  const { page, pages } = reviews;
  const nav = "justify-center";
  const off = cn(storeButton({ intent: "outline" }), nav, "pointer-events-none inline-flex items-center opacity-50 select-none");
  return <section className="mt-[42px] scroll-mt-[110px]" id={reviewsAnchor} aria-labelledby="reviews-title">
    <h2 id="reviews-title" className={titleClassName}>Müşteri değerlendirmeleri</h2>
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <RatingStars value={reviews.average}/>
      <span className="font-semibold">5 üzerinden {ratingText(reviews.average)}</span>
      <span className="text-muted-foreground">{reviews.total} değerlendirme</span>
    </div>
    <p className="mb-5 text-[13px] leading-5 text-muted-foreground">Yalnızca bu ürünü satın alan müşteriler değerlendirebilir. Değerlendirmeler olumlu ya da olumsuz olmasına bakılmaksızın, en yeniden eskiye sıralanır. <Link className="font-medium whitespace-nowrap text-primary hover:underline" href={rulesHref}>Değerlendirme kuralları</Link></p>
    <ol className="flex flex-col">{reviews.rows.map(review => <li key={review.id} className="flex flex-col gap-1.5 border-t border-border py-5">
      <RatingStars value={review.rating} small/>
      {review.title && <h3 className="text-base leading-6 font-semibold wrap-anywhere">{review.title}</h3>}
      {review.body && <p className="whitespace-pre-wrap wrap-anywhere">{review.body}</p>}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-muted-foreground">
        <span className="font-medium text-foreground wrap-anywhere">{review.display_name}</span>
        <time dateTime={review.created_at.toISOString()}>{dateFormat.format(review.created_at)}</time>
        <span className="inline-flex items-center gap-1 text-success"><StoreIcon name="circle-check" size={15}/>Doğrulanmış satın alma</span>
      </p>
    </li>)}</ol>
    {pages > 1 && <nav className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4" aria-label="Değerlendirme sayfaları">
      {page > 1 ? <Button nativeButton={false} className={cn(storeButton({ intent: "outline" }), nav)} aria-label="Önceki sayfa" render={<Link prefetch={false} href={reviewsHref(path, page - 1)}/>}>Önceki</Button>
        : <span aria-disabled="true" className={off}>Önceki</span>}
      <span className="text-sm text-muted-foreground">Sayfa {page} / {pages}</span>
      {page < pages ? <Button nativeButton={false} className={cn(storeButton({ intent: "primary" }), nav)} aria-label="Sonraki sayfa" render={<Link prefetch={false} href={reviewsHref(path, page + 1)}/>}>Sonraki</Button>
        : <span aria-disabled="true" className={off}>Sonraki</span>}
    </nav>}
  </section>;
}
