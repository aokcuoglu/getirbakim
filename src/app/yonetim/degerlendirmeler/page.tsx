import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleAlert, CircleCheck, Clock, Info, Star } from "lucide-react";
import { normalizeSearchParams, type SearchParams } from "@/lib/search-params";
import { requireAdmin } from "@/modules/auth/session";
import { formatDateTime, formatNumber } from "@/modules/admin/format";
import { loadReviews, reviewCounts, type ReviewFilter } from "@/modules/admin/reviews";
import { approveReviewAction } from "@/modules/admin/review-actions";
import { productIdPath } from "@/modules/seo/product-id";
import { reviewStatusLabel } from "@/modules/store/review-text";
import { StatusBadge } from "@/components/admin/status-badge";
import { SubmitButton } from "@/components/admin/submit-button";
import { ReviewDeleteDialog } from "@/components/admin/review-delete-dialog";
import { ReviewRejectDialog } from "@/components/admin/review-reject-dialog";
import { SupplierPagination } from "@/components/admin/supplier-pagination";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHelp } from "@/components/admin/page-help";

export const metadata = { title: "Değerlendirmeler" };
const base = "/yonetim/degerlendirmeler";
const filters: { key: ReviewFilter; label: string }[] = [
  { key: "pending", label: reviewStatusLabel.pending }, { key: "approved", label: reviewStatusLabel.approved },
  { key: "rejected", label: reviewStatusLabel.rejected }, { key: "all", label: "Tümü" },
];

// Verified-purchase review moderation (#1716). Nothing is shown in the store until it is approved here; the product page follows in #1717.
export default async function Reviews({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin();
  const params = normalizeSearchParams(await searchParams);
  const status: ReviewFilter = filters.some(filter => filter.key === params.status) ? params.status as ReviewFilter : "pending";
  const page = Math.max(1, Math.floor(Number(params.page)) || 1);
  const [{ rows, pages }, counts] = await Promise.all([loadReviews({ status, page, sort: params.sort, dir: params.dir }), reviewCounts()]);
  // Moderating the last row of a later page leaves it empty: go back to the first page of the same view.
  if (!rows.length && page > 1) redirect(`${base}?${new URLSearchParams({ status, ...(params.sort && { sort: params.sort }), ...(params.dir && { dir: params.dir }) })}`);
  const carried = { status, sort: params.sort, dir: params.dir, page: params.page };
  const tabHref = (key: ReviewFilter) => {
    const query = new URLSearchParams({ status: key });
    for (const name of ["sort", "dir"] as const) if (params[name]) query.set(name, params[name]);
    return `${base}?${query}`;
  };
  return <div className="flex flex-col gap-6">
    <div className="flex min-w-0 max-w-3xl flex-col gap-1">
      <div className="flex items-center gap-2"><h1 className="font-display text-3xl font-extrabold tracking-tight italic">Değerlendirmeler</h1><PageHelp><p>Teslim edilen siparişlerin müşterilerinin bıraktığı ürün değerlendirmeleri. Onaylanana kadar hiçbiri mağazada görünmez. Ret nedeni müşteriye e-postayla bildirilir ve sipariş sayfasında gösterilir; müşteri reddedilen değerlendirmeyi düzenleyip yeniden gönderebilir, onaylanan değerlendirmeyi değiştiremez. Bekleyen ve reddedilen değerlendirmeler son güncellemeden 6 ay sonra kendiliğinden silinir; müşteri silme talebinde “Sil” kullanılır. Olumsuz olması ret nedeni değildir.</p></PageHelp></div>
      <p className="text-muted-foreground">Müşterilerin ürün değerlendirmeleri.</p>
    </div>
    {params.saved === "approved" && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>Değerlendirme onaylandı.</AlertDescription></Alert>}
    {params.saved === "rejected" && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>Değerlendirme reddedildi; müşteriye e-postayla bildirilecek.</AlertDescription></Alert>}
    {params.saved === "deleted" && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>Değerlendirme kalıcı olarak silindi.</AlertDescription></Alert>}
    {params.error === "delete" && <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true"/><AlertDescription>Değerlendirme silinemedi: daha önce silinmiş olabilir. Listeyi yenile.</AlertDescription></Alert>}
    {params.error && params.error !== "delete" && <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true"/><AlertDescription>Değerlendirme güncellenemedi: ret nedeni zorunlu; değerlendirme zaten bu durumda ya da müşteri bu arada değiştirmiş olabilir. Listeyi yenile.</AlertDescription></Alert>}
    <Alert variant="info"><Info aria-hidden="true"/><AlertDescription>Mağazada görünecek ad, müşterinin adından maskelenmiş olarak değerlendirmeyle birlikte saklanır. Sipariş numarasından siparişi açıp teslimi doğrulayabilirsin.</AlertDescription></Alert>

    <Tabs value={status}><ScrollArea className="pb-2">
      <TabsList variant="line" aria-label="Değerlendirme durumları">
        {filters.map(({ key, label }) => <TabsTrigger key={key} value={key} nativeButton={false} render={<Link href={tabHref(key)} scroll={false}/>}>
          {label}<Badge variant="secondary" className="tabular-nums">{formatNumber(counts[key])}</Badge>
        </TabsTrigger>)}
      </TabsList>
      <ScrollBar orientation="horizontal"/>
    </ScrollArea></Tabs>

    <Card>
      <CardContent>
        {rows.length ? <Table server>
          <TableHeader><TableRow>
            <TableHead>Ürün</TableHead>
            <TableHead sortKey="rating">Puan</TableHead>
            <TableHead>Değerlendirme</TableHead>
            <TableHead>Görünen ad</TableHead>
            <TableHead sortKey="created">Tarih</TableHead>
            <TableHead>Durum</TableHead>
            <TableHead className="text-right">İşlem</TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map(row => <TableRow key={row.id} className="align-top">
            <TableCell className="min-w-48 whitespace-normal">
              <Link className="font-medium underline-offset-4 hover:underline" href={productIdPath(row.product_id)} target="_blank">{row.name}</Link>
              <div className="text-muted-foreground">{row.code}</div>
            </TableCell>
            <TableCell className="tabular-nums" value={String(row.rating)}>
              <span className="inline-flex items-center gap-1"><Star className="size-4" aria-hidden="true"/>{row.rating}<span className="sr-only"> / 5</span></span>
            </TableCell>
            <TableCell className="min-w-64 max-w-lg whitespace-normal">
              {row.title && <div className="font-medium break-words">{row.title}</div>}
              {row.body ? <p className="whitespace-pre-wrap break-words">{row.body}</p> : !row.title && <span className="text-muted-foreground">Yorum yazılmadı</span>}
            </TableCell>
            <TableCell className="whitespace-normal">
              <div>{row.display_name}</div>
              <Link className="text-muted-foreground underline-offset-4 hover:underline" href={`/siparis/${row.order_id}`}>#{row.order_number}</Link>
            </TableCell>
            <TableCell className="tabular-nums" value={new Date(row.created_at).toISOString()}>{formatDateTime(row.created_at, { year: true })}</TableCell>
            <TableCell className="whitespace-normal">
              {row.status === "pending" ? <StatusBadge tone="warning" icon={Clock}>{reviewStatusLabel.pending}</StatusBadge>
                : row.status === "approved" ? <StatusBadge tone="success" icon={CircleCheck}>{reviewStatusLabel.approved}</StatusBadge>
                : <div className="flex flex-col items-start gap-1">
                  <StatusBadge tone="error" icon={CircleAlert}>{reviewStatusLabel.rejected}</StatusBadge>
                  {row.reject_reason && <span className="text-muted-foreground break-words">{row.reject_reason}</span>}
                </div>}
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap justify-end gap-2">
                {row.status !== "approved" && <form action={approveReviewAction}>
                  <input type="hidden" name="id" value={row.id}/>
                  <input type="hidden" name="version" value={row.version}/>
                  {Object.entries(carried).map(([key, value]) => value ? <input key={key} type="hidden" name={key} value={value}/> : null)}
                  <SubmitButton aria-label={`Değerlendirmeyi onayla: ${row.name}`}>Onayla</SubmitButton>
                </form>}
                {row.status !== "rejected" && <ReviewRejectDialog reviewId={row.id} version={row.version} product={row.name} back={carried}/>}
                <ReviewDeleteDialog reviewId={row.id} product={row.name} back={carried}/>
              </div>
            </TableCell>
          </TableRow>)}</TableBody>
        </Table> : <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Star/></EmptyMedia>
            <EmptyTitle>{status === "pending" ? "Bekleyen değerlendirme yok" : "Değerlendirme yok"}</EmptyTitle>
            <EmptyDescription>Müşteriler teslim edilen siparişlerinin sayfasından ürünlerini değerlendirebilir.</EmptyDescription>
          </EmptyHeader>
        </Empty>}
      </CardContent>
      {pages > 1 && <CardFooter><SupplierPagination base={base} params={{ status, sort: params.sort, dir: params.dir }} keys={["status"]} page={Math.min(page, pages)} pages={pages} label="Değerlendirme sayfaları"/></CardFooter>}
    </Card>
  </div>;
}
