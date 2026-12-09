import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewForm } from "@/components/review-form";
import { Alert } from "@/components/ui/alert";
import { legalSectionHref } from "@/content/legal";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { privatePageRobots } from "@/modules/seo/crawlers";
import { viewableOrder } from "@/modules/store/order-read";
import { maskReviewerName, reviewableOrder, reviewStatusLabel } from "@/modules/store/review-rules";
import { orderReviewLines } from "@/modules/store/reviews";

export const metadata: Metadata = { title: "Ürünlerini değerlendir", robots: privatePageRobots };

const panel = "rounded-2xl border border-border bg-white p-[25px] text-sm max-[600px]:p-5";
const noticeBox = "rounded-md border-0 bg-accent p-[15px] text-sm leading-5 text-muted-foreground";
const muted = "text-[13px] leading-[1.7] text-muted-foreground";
const back = "inline-flex min-h-11 items-center text-sm leading-5 font-medium text-primary hover:underline";

// Verified-purchase reviews (#1716): the buyer rates each delivered line. Also the target of the review e-mail (#1718).
export default async function OrderReviews({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await viewableOrder(id);
  if (!result) notFound();
  const { order, access } = result;
  const orderLink = <Link href={`/siparis/${order.id}`} className={back}>← Siparişe dön</Link>;
  const canReview = (access === "owner" || access === "link") && reviewableOrder(order);
  const lines = canReview ? await orderReviewLines(order.id) : [];
  const rulesHref = legalSectionHref("uyelik-ve-kullanim-kosullari", "Ürün Değerlendirmeleri");
  const maskedDefault = maskReviewerName(order.customer_name, false);
  const maskedFirstName = maskReviewerName(order.customer_name, true);
  return <section className="mx-auto min-h-[55vh] w-full max-w-[900px] px-8 pt-7 pb-14 max-[600px]:px-5 max-[600px]:pt-6 max-[600px]:pb-10">
    <p className="mb-2 block text-[11px] leading-[18px] font-medium tracking-[1.2px] text-muted-foreground max-[600px]:text-[10px]">SİPARİŞ #{order.number}</p>
    <h1 className="mb-2 text-[32px] leading-[42px] font-semibold tracking-[-0.7px] wrap-anywhere max-[600px]:text-[27px] max-[600px]:leading-[35px]">Ürünlerini değerlendir</h1>
    {!canReview ? <Card className={cn(panel, "mt-4 gap-3 ring-0")}>
      <p className="m-0 text-[15px] leading-6">{access === "admin" ? "Bu siparişi yalnızca siparişi veren müşteri değerlendirebilir."
        : "Ürünler yalnızca teslim edilen siparişlerden değerlendirilebilir. Sipariş teslim edildiğinde buradan değerlendirebilirsin."}</p>
      <div>{orderLink}</div>
    </Card> : <>
      <p className="mb-5 text-base leading-[1.8] text-muted-foreground">Teslim aldığın ürünler için puan ver; yorum yazmak isteğe bağlı.</p>
      <div className="grid gap-5">
        {lines.map(line => {
          const review = line.review;
          return <Card key={line.product_id} className={cn(panel, "min-w-0 gap-4 ring-0")}>
            <div className="min-w-0"><h2 className="text-lg leading-7 font-semibold wrap-anywhere">{line.name}</h2><p className={muted}>{line.code}</p></div>
            {review && review.status !== "rejected" && <p className="m-0 text-[13px] leading-5 font-medium">{reviewStatusLabel[review.status]}</p>}
            {review?.status === "rejected" && <Alert role="note" className={noticeBox}><p className="font-medium">{reviewStatusLabel.rejected}</p>{review.reject_reason && <p>Neden: {review.reject_reason}</p>}<p>Düzenleyip yeniden gönderebilirsin.</p></Alert>}
            {review?.status === "approved" ? <div className="flex flex-col gap-1">
              <p className="m-0 text-[13px] leading-5 font-medium">Puanın: {review.rating} / 5</p>
              {review.title && <p className="m-0 font-semibold wrap-anywhere">{review.title}</p>}
              {review.body && <p className="m-0 text-[13px] leading-[1.7] whitespace-pre-wrap wrap-anywhere">{review.body}</p>}
              <p className={muted}>Görünen ad: {review.display_name} · Yayınlanan değerlendirme değiştirilemez.</p>
            </div> : <ReviewForm orderId={order.id} productId={line.product_id} productName={line.name}
              saved={review ? { rating: review.rating, title: review.title, body: review.body, showFirstName: review.show_first_name } : null}
              maskedDefault={maskedDefault} maskedFirstName={maskedFirstName} rulesHref={rulesHref}/>}
          </Card>;
        })}
      </div>
      <div className="mt-5">{orderLink}</div>
    </>}
  </section>;
}
