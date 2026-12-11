import type { Metadata } from "next";
import Link from "next/link";
import { Car } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHelp } from "@/components/admin/page-help";
import { Badge } from "@/components/ui/badge";
import { CategoryFitSwitch } from "@/components/admin/category-fit-switch";
import { StatusBadge } from "@/components/admin/status-badge";
import { requireAdmin } from "@/modules/auth/session";
import { loadFitmentCoverage } from "@/modules/admin/fitment-coverage";
import { coverageLabel, coverageShare, coverageSummary, coverageTableRows, coverageTone, uncategorisedId } from "@/modules/admin/fitment-coverage-view";
import { formatDateTime, formatDecimal, formatNumber } from "@/modules/admin/format";
import { getStoreCategories } from "@/modules/store/categories";
import { readCategoryFitSettings } from "@/modules/store/category-fit-settings.server";
import { categoryFitRule } from "@/modules/store/category-fit-settings";
import { categoryPath } from "@/modules/seo/paths";

export const metadata: Metadata = { title: "Uyumluluk kapsamı" };

const indent = ["", "pl-4", "pl-8", "pl-12"];
const percent = (part: number, whole: number) => whole ? `%${formatDecimal(part / whole * 100, 1)}` : "%0,0";

export default async function FitmentCoverage() {
  await requireAdmin();
  const [coverage, categories, fitSettings] = await Promise.all([loadFitmentCoverage(), getStoreCategories(), readCategoryFitSettings()]);
  const summary = coverageSummary(coverage.rows);
  const rows = coverageTableRows(coverage.rows, categories);

  return <div className="flex flex-col gap-6">
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex items-center gap-2"><h1 className="font-display text-3xl font-extrabold tracking-tight italic">Uyumluluk kapsamı</h1><PageHelp>
        <p>Motor düzeyi: ürün en az bir araç motoruna bağlı. Yalnız açıklama: araç modeli yalnız tedarikçi açıklamasından okunmuş.</p>
        <p>Kapsam = (motor düzeyi + yalnız açıklama) / listelenen ürün. Bir kategori alt kategorilerini de sayar.</p>
        <p>Kategori bilgisi de zenginleştirmeden geldiği için kategorili ürünlerde kapsam yüksek görünür; asıl açık Kategorisiz satırındadır.</p>
        <p>Sayfa açıldığında veri 30 dakikadan eskiyse arka planda yeniden hesaplanır; güncel sonuç için sayfayı yenileyin.</p>
        <p>Araçtan bağımsız: kategori ve alt kategorileri garajdaki araca göre daraltılmaz, ürünlerinde “uyumu doğrulanamadı” uyarısı gösterilmez.</p>
        <p>Doğrulanmamış bölümünü gizle: kapsamı yeterli gördüğünüz kategoride “Uyumluluğu doğrulanmamış” bölümü ve bağlantısı kaldırılır. Kategorisiz ürünler ve aramalar etkilenmez.</p>
        <p>Araçtan bağımsız ürünler, garajda araç varken katalog, arama ve marka listelerinde de gösterilir.</p>
        <p>Araçtan bağımsız değişikliği birkaç saniye, doğrulanmamış bölümü ayarı yaklaşık bir dakika içinde yansır.</p>
        <p>Eşikler: %80 ve üzeri yüksek, %50–80 orta, %50 altı düşük.</p>
      </PageHelp></div>
      <p className="text-muted-foreground tabular-nums">Hesaplandı: {formatDateTime(coverage.computedAt)}</p>
    </div>
    {rows.length ? <>
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Uyumluluk kapsamı özeti">
        <Card size="sm"><CardHeader><dt><CardDescription>Listelenen ürün</CardDescription></dt><dd><CardTitle className="text-2xl tabular-nums">{formatNumber(summary.listed)}</CardTitle></dd></CardHeader></Card>
        <Card size="sm"><CardHeader><dt><CardDescription>Motor düzeyi uyumlu</CardDescription></dt><dd><CardTitle className="text-2xl tabular-nums">{formatNumber(summary.engine)} · {percent(summary.engine, summary.listed)}</CardTitle></dd></CardHeader></Card>
        <Card size="sm"><CardHeader><dt><CardDescription>Yalnız açıklamadan</CardDescription></dt><dd><CardTitle className="text-2xl tabular-nums">{formatNumber(summary.descriptionOnly)} · {percent(summary.descriptionOnly, summary.listed)}</CardTitle></dd></CardHeader></Card>
        <Card size="sm"><CardHeader><dt><CardDescription>Kategorisiz ürün</CardDescription></dt><dd><CardTitle className="text-2xl tabular-nums">{formatNumber(summary.uncategorised)} · {percent(summary.uncategorised, summary.listed)}</CardTitle></dd></CardHeader></Card>
      </dl>
      <Card>
        <CardContent>
          <Table>
            <TableHeader><TableRow>
              <TableHead>Kategori</TableHead><TableHead>Üst kategori</TableHead><TableHead className="text-right">Listelenen</TableHead><TableHead className="text-right">Motor düzeyi</TableHead>
              <TableHead className="text-right">Yalnız açıklama</TableHead><TableHead className="text-right">Uyumsuz</TableHead><TableHead>Kapsam</TableHead><TableHead>Araçtan bağımsız</TableHead><TableHead>Doğrulanmamış bölümünü gizle</TableHead>
            </TableRow></TableHeader>
            <TableBody>{rows.map(row => {
              const share = coverageShare(row), tone = coverageTone(share, row.products);
              const rule = categoryFitRule(row.path, fitSettings);
              const ownIndependent = rule.independentFrom === row.categoryId, ownHide = rule.hideFrom === row.categoryId;
              const inherited = (from: number | null, own: boolean) => from !== null && !own;
              return <TableRow key={row.categoryId}>
                <TableCell value={row.name} className={indent[Math.min(row.depth, indent.length - 1)]}>{row.slug
                  ? <Button variant="link" size="sm" nativeButton={false} render={<Link href={categoryPath(row.slug)} target="_blank"/>}>{row.name}</Button>
                  : <span className="font-medium">{row.name}</span>}</TableCell>
                <TableCell className="text-muted-foreground">{row.parent ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums" value={row.products}>{formatNumber(row.products)}</TableCell>
                <TableCell className="text-right tabular-nums" value={row.engine}>{formatNumber(row.engine)}</TableCell>
                <TableCell className="text-right tabular-nums" value={row.descriptionOnly}>{formatNumber(row.descriptionOnly)}</TableCell>
                <TableCell className="text-right tabular-nums" value={row.products - row.engine - row.descriptionOnly}>{formatNumber(row.products - row.engine - row.descriptionOnly)}</TableCell>
                <TableCell value={share.toFixed(1)}><StatusBadge tone={tone}>%{formatDecimal(share, 1)} · {coverageLabel(tone)}</StatusBadge></TableCell>
                {row.categoryId !== uncategorisedId ? <>
                  <TableCell value={!rule.vehicleIndependent ? "Kapalı" : inherited(rule.independentFrom, ownIndependent) ? "Açık (üst kategoriden)" : "Açık"}><div className="flex items-center gap-2">
                    <CategoryFitSwitch categoryId={row.categoryId} categoryName={row.name} field="vehicleIndependent" checked={rule.vehicleIndependent} inherited={inherited(rule.independentFrom, ownIndependent)}/>
                    {inherited(rule.independentFrom, ownIndependent) && <Badge variant="outline">Üst kategoriden</Badge>}
                  </div></TableCell>
                  <TableCell value={!rule.hideUnverified ? "Kapalı" : inherited(rule.hideFrom, ownHide) ? "Açık (üst kategoriden)" : "Açık"}><div className="flex items-center gap-2">
                    <CategoryFitSwitch categoryId={row.categoryId} categoryName={row.name} field="hideUnverified" checked={rule.hideUnverified} disabled={rule.vehicleIndependent} inherited={inherited(rule.hideFrom, ownHide)}/>
                    {!rule.vehicleIndependent && inherited(rule.hideFrom, ownHide) && <Badge variant="outline">Üst kategoriden</Badge>}
                  </div></TableCell>
                </> : <><TableCell value="" className="text-muted-foreground">—</TableCell><TableCell value="" className="text-muted-foreground">—</TableCell></>}
              </TableRow>;
            })}</TableBody>
          </Table>
        </CardContent>
      </Card>
    </> : <Empty><EmptyHeader><EmptyMedia variant="icon"><Car/></EmptyMedia><EmptyTitle>Kapsam verisi henüz hesaplanamadı.</EmptyTitle><EmptyDescription>Katalog verisi hazır olduğunda burada görünür.</EmptyDescription></EmptyHeader></Empty>}
  </div>;
}
