import Link from "next/link";
import { ShoppingCart } from "lucide-react";
import { normalizeSearchParams, type SearchParams } from "@/lib/search-params";
import { requireAdmin } from "@/modules/auth/session";
import { abandonedAfterHours, cartConversionRate, cartReportLimit, cartReportPeriods, loadAbandonedProducts, loadCartTotals, type CartReportPeriod } from "@/modules/admin/cart-report";
import { formatDateTime, formatNumber } from "@/modules/admin/format";
import { money } from "@/modules/store/catalog";
import { guestCartLineKeepDays } from "@/modules/store/cart-retention";
import { productIdPath } from "@/modules/seo/product-id";
import { PageHelp } from "@/components/admin/page-help";
import { PeriodSwitch } from "@/components/admin/period-switch";
import { StatusBadge } from "@/components/admin/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Sepetler" };
const href = (days: CartReportPeriod) => days === 30 ? "/yonetim/sepetler" : `/yonetim/sepetler?${new URLSearchParams({ days: String(days) })}`;

// Abandoned-cart report (#1866): totals and per-product counts only, no per-shopper view.
export default async function CartReport({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin();
  const params = normalizeSearchParams(await searchParams);
  const days = cartReportPeriods.find(period => String(period) === params.days) ?? 30;
  const [totals, rows] = await Promise.all([loadCartTotals(days), loadAbandonedProducts(days)]);
  const rate = cartConversionRate(totals.converted_owners, totals.abandoned_only);

  return <div className="flex flex-col gap-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2"><h1 className="font-display text-3xl font-extrabold tracking-tight italic">Sepetler</h1><PageHelp>
          <p>Terk edilen ürün: sepete eklenip {abandonedAfterHours} saat içinde satın alınmayan ve hâlâ sepette duran ürün. Ödemesi tamamlanan ürünler sepetten silinir; müşterinin sepetten çıkardığı ürün sayılmaz.</p>
          <p>Ödenen sipariş: dönemde ödemesi alınan (sonradan iade edilenler dahil) mağaza siparişleri; partner siparişleri sayılmaz.</p>
          <p>Sepet → sipariş oranı yaklaşıktır: dönemde ödenmiş siparişi olan sepet sahipleri, bunlara sepetinde ürün bırakıp sipariş vermeyenler eklenerek bölünür.</p>
          <p>Kişi bazlı görünüm yoktur; yalnız toplamlar ve ürün sayıları gösterilir. Süresi dolan misafir sepetlerinin ürünleri {guestCartLineKeepDays} gün sonra gece silinir; bu yüzden en uzun dönem {guestCartLineKeepDays} gündür. Ölçüm bu sürümle başladı; önceki sepet satırlarının ekleme zamanı bilinmez ve sayılmaz.</p>
        </PageHelp></div>
      </div>
      <PeriodSwitch periods={cartReportPeriods} value={days} hrefFor={href}/>
    </div>

    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Özet">
      <Card size="sm"><CardHeader>
        <CardDescription>Terk edilen sepet · son {days} gün</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(totals.abandoned_carts)}</CardTitle>
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Sepette kalan ürün adedi</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(totals.abandoned_quantity)}</CardTitle>
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Ödenen sipariş</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(totals.paid_orders)}</CardTitle>
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Sepet → sipariş oranı{rate === null && " · Veri yok"}</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{rate === null ? "—" : `%${(rate * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`}</CardTitle>
      </CardHeader></Card>
    </section>

    <Card>
      <CardContent>
        {rows.length ? <Table>
          <TableHeader><TableRow>
            <TableHead>Ürün</TableHead><TableHead className="text-right">Sepet</TableHead><TableHead className="text-right">Adet</TableHead>
            <TableHead className="text-right">Güncel fiyat</TableHead><TableHead>Durum</TableHead><TableHead>Son ekleme</TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map(row => <TableRow key={row.product_id}>
            <TableCell className="min-w-56 whitespace-normal">
              {row.code ? <Link className="font-medium underline-offset-4 hover:underline" href={productIdPath(row.product_id)} target="_blank">{row.display_brand} {row.name}<span className="sr-only"> (yeni sekmede açılır)</span></Link> : <span className="font-medium">{row.name}</span>}
              {row.code && <div className="text-muted-foreground">{row.code}</div>}
            </TableCell>
            <TableCell className="text-right tabular-nums" value={String(row.carts)}>{formatNumber(row.carts)}</TableCell>
            <TableCell className="text-right tabular-nums" value={String(row.quantity)}>{formatNumber(row.quantity)}</TableCell>
            <TableCell className="text-right tabular-nums" value={String(row.price_kurus ?? -1)}>{row.price_kurus === null ? "—" : money(row.price_kurus)}</TableCell>
            <TableCell>{row.available ? <StatusBadge tone="success">Satışta</StatusBadge> : <StatusBadge tone="warning">Satışta değil</StatusBadge>}</TableCell>
            <TableCell className="tabular-nums" value={new Date(row.last_added).toISOString()}>{formatDateTime(row.last_added, { year: true })}</TableCell>
          </TableRow>)}</TableBody>
        </Table> : <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ShoppingCart/></EmptyMedia>
            <EmptyTitle>Terk edilen sepet yok</EmptyTitle>
            <EmptyDescription>Seçilen dönemde sepette bekleyen ürün yok.</EmptyDescription>
          </EmptyHeader>
        </Empty>}
        {rows.length >= cartReportLimit && <p className="mt-4 text-muted-foreground">En çok terk edilen ilk {formatNumber(cartReportLimit)} ürün gösteriliyor.</p>}
      </CardContent>
    </Card>
  </div>;
}
