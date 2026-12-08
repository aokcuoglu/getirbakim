import Link from "next/link";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { Suspense, type ReactNode } from "react";
import { requireAdmin } from "@/modules/auth/session";
import { adminPriceAnomalies, adminRejectedImports, adminSupplierCatalogMetrics, adminSupplierFeeds, adminSupplierRefreshPlan } from "@/modules/admin/data";
import { adminManualLists } from "@/modules/admin/manual";
import { supplierSchedulerManual } from "@/modules/suppliers/health";
import { feedIssueCount, feedStateLabels, feedStateTones, importErrorLabel, type FeedStatus } from "@/modules/suppliers/data-status";
import { SupplierRefreshRunner, type SupplierRefreshScopes } from "@/components/admin/supplier-refresh-runner";
import { SupplierRejectedImports } from "@/components/admin/supplier-rejected-imports";
import { SupplierPriceAnomalies } from "@/components/admin/supplier-price-anomalies";
import { formatAgo, formatDate, formatInterval, formatNumber } from "@/modules/admin/format";
import { StatusBadge } from "@/components/admin/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const number = formatNumber;
const percent = (part: number, whole: number) => whole
  ? `%${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: part === whole || part === 0 ? 0 : 1 }).format(Math.floor(part / whole * 1000) / 10)}` : "—";
const time = (value: Date | null | undefined) => formatDate(value);
const duration = (minutes: number | null) => !minutes ? "—" : minutes % 1440 === 0 && minutes > 1440 ? `${minutes / 1440} gün` : `${Math.round(minutes / 60)} saat`;
const issueLooks = {
  destructive: { color: "text-destructive", icon: CircleAlert }, warning: { color: "text-warning", icon: TriangleAlert }, info: { color: "text-info", icon: Info },
} as const;
const sample = (names: string[], limit = 6) => names.length > limit ? `${names.slice(0, limit).join(", ")} ve ${number(names.length - limit)} diğer` : names.join(", ");

// Issue links open the supplier page already filtered to the products the issue counts (filters of each page's table).
const scopeParam: Record<string, string | undefined> = { basbug: "group", dinamik: "brand" };
const filtered = (href: string, params: Record<string, string | undefined>) => {
  const query = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return query.size ? `${href}?${query}` : href;
};
const scopeHref = (key: string, href: string, scopes: { list_group: string }[]) =>
  filtered(href, scopes.length === 1 && scopeParam[key] ? { [scopeParam[key]!]: scopes[0].list_group } : {});

type CatalogMetrics = Awaited<ReturnType<typeof adminSupplierCatalogMetrics>>;
// The store-side figures (in stock, saleable) read commerce_catalog, which takes seconds; they stream in after the rest.
// A failed read (null) only blanks these cells instead of replacing the whole page with the error screen.
async function CatalogFigure({ catalog, render }: { catalog: Promise<CatalogMetrics | null>; render: (metrics: CatalogMetrics) => ReactNode }) {
  const metrics = await catalog;
  return metrics ? render(metrics) : <span>—<span className="sr-only"> Mağaza verisi alınamadı</span></span>;
}
const streamed = (catalog: Promise<CatalogMetrics | null>, render: (metrics: CatalogMetrics) => ReactNode, size: string) =>
  <Suspense fallback={<Skeleton className={size}><span className="sr-only">Yükleniyor…</span></Skeleton>}><CatalogFigure catalog={catalog} render={render}/></Suspense>;

type Issue = { key: string; tone: keyof typeof issueLooks; title: string; description: string; href: string; action: string };
type Row = {
  key: keyof CatalogMetrics; name: string; source: string; href: string; status: ReactNode; last: Date | null; scope: string; scopeNote: string;
  present: number; priced: number;
};

// Modeled on supplier-feed dashboards: one row per feed answering "is the data current, how complete is it,
// what is open". Freshness is judged per scope against its SLA (stale_minutes), not by whether the scheduler runs.
export default async function Suppliers() {
  await requireAdmin();
  // Started before the fast queries and handled here, so a rejection is never left unobserved.
  const catalog = adminSupplierCatalogMetrics().catch((error: unknown) => {
    console.error("Supplier catalog metrics failed", error);
    return null;
  });
  const [{ status, metrics, attempts, scheduler }, manualLists, plan, anomalies, rejected] = await Promise.all([adminSupplierFeeds(), adminManualLists(), adminSupplierRefreshPlan(), adminPriceAnomalies(), adminRejectedImports()]);
  const now = new Date();
  const feeds = [
    { key: "basbug" as const, name: "Başbuğ", source: "API · ürün, NF maliyet, MRK stoğu, döviz kuru", unit: "grup", href: "/yonetim/tedarikciler/basbug", feed: status.basbug },
    { key: "dinamik" as const, name: "Dinamik", source: "API · marka bazlı ürün, fiyat, bölge stoğu", unit: "marka", href: "/yonetim/tedarikciler/dinamik", feed: status.dinamik },
    { key: "seta" as const, name: "SETA", source: "API · filtre, OEM, bayi fiyatı, stok", unit: "liste", href: "/yonetim/tedarikciler/seta", feed: status.seta },
  ] as const;

  // SETA is one quick list, Başbuğ 15 groups, Dinamik only the brands not refreshed in the last day.
  const refreshScopes: SupplierRefreshScopes[] = [
    ...(plan.seta ? [{ supplier: "seta" as const, groups: ["ALL"] }] : []),
    ...(status.basbug.state !== "unconfigured" ? [{ supplier: "basbug" as const, groups: plan.basbug }] : []),
    ...(status.dinamik.state !== "unconfigured" ? [{ supplier: "dinamik" as const, groups: plan.dinamikStale }] : []),
  ];
  const refreshCount = refreshScopes.reduce((sum, scope) => sum + scope.groups.length, 0);

  const method = (feed: FeedStatus) => feed.automated === 0 ? "Elle güncellenir"
    : feed.automated === feed.tracked ? `Otomatik, ${formatInterval(feed.intervalMinutes)}`
    : `${number(feed.automated)} / ${number(feed.tracked)} kapsam otomatik`;
  const rows: Row[] = feeds.map(({ key, name, source, unit, href, feed }) => {
    const m = metrics[key];
    return {
      key, name, source, href, last: feed.lastSuccess, present: m.present, priced: m.priced,
      status: <StatusBadge tone={feedStateTones[feed.state]}>{feedStateLabels[feed.state]}</StatusBadge>,
      scope: feed.tracked ? `${number(feed.fresh)} / ${number(feed.tracked)} ${unit}` : "—",
      scopeNote: feed.tracked ? `${method(feed)} · süre ${duration(feed.staleMinutes)}` : "Kapsam tanımlı değil",
    };
  });
  const manualPresent = manualLists.reduce((sum, list) => sum + list.present, 0);
  const manualMissing = manualLists.reduce((sum, list) => sum + list.missing_prices, 0);
  const manualLast = manualLists.reduce<Date | null>((latest, list) => list.last_import && (!latest || list.last_import > latest) ? list.last_import : latest, null);
  rows.push({
    key: "manual", name: "Manuel yükleme", source: `Excel · ${manualLists.map(list => list.list_name).join(", ") || "liste yok"}`, href: "/yonetim/tedarikciler/manuel",
    last: manualLast, present: manualPresent, priced: manualPresent - manualMissing,
    status: !manualLists.length ? <StatusBadge tone="neutral">Liste yok</StatusBadge> : manualMissing ? <StatusBadge tone="warning">Fiyat eksik</StatusBadge> : <StatusBadge tone="success">Yüklendi</StatusBadge>,
    scope: `${number(manualLists.length)} liste`, scopeNote: "Onaylı dosya yüklemesi",
  });

  const issues: Issue[] = [];
  for (const { key, name, unit, href, feed } of feeds) {
    if (feed.state === "unconfigured") { issues.push({ key: `${key}-config`, tone: "warning", title: `${name}: bağlantı ayarları eksik`, description: "Ortam değişkenleri tanımlanmadan veri çekilemez.", href, action: "Ayrıntılar" }); continue; }
    if (feed.stale.length) issues.push({ key: `${key}-stale`, tone: "destructive", href: scopeHref(key, href, feed.stale), action: "Yenile",
      title: `${name}: ${number(feed.stale.length)} ${unit} güncellik süresini aştı`,
      description: `${sample(feed.stale.map(scope => scope.list_group))}. En eski başarılı çekim ${time(feed.oldestSuccess)}; mağaza bu ürünleri son bilinen fiyat ve stokla gösteriyor.` });
    if (feed.never.length) issues.push({ key: `${key}-never`, tone: "warning", href: scopeHref(key, href, feed.never), action: "Yenile",
      title: `${name}: ${number(feed.never.length)} ${unit} hiç çekilmedi`, description: sample(feed.never.map(scope => scope.list_group)) });
    const retrying = feed.failing.filter(scope => !feed.stale.includes(scope) && !feed.never.includes(scope));
    if (retrying.length) {
      const reasons = [...new Set(retrying.map(scope => importErrorLabel(scope.error_reason, key)))];
      issues.push({ key: `${key}-failing`, tone: "warning", href: scopeHref(key, href, retrying), action: "İncele",
        title: `${name}: ${number(retrying.length)} ${unit} son denemede güncellenemedi`,
        description: `${sample(retrying.map(scope => scope.list_group))} · ${reasons.join("; ")}. Önceki veri güncellik süresi içinde olduğu için mağazada kullanılmaya devam ediyor.` });
    }
  }
  if (manualMissing) issues.push({ key: "manual-prices", tone: "warning", href: filtered("/yonetim/tedarikciler/manuel", { quality: "missing-price" }), action: "Fiyat gir",
    title: `Manuel yükleme: ${number(manualMissing)} ürünün fiyatı yok`, description: "Fiyatı olmayan ürünler mağazada satışa kapalı kalır." });
  const openAnomalies = anomalies.filter(row => row.status === "open").length;
  if (openAnomalies) issues.push({ key: "price-anomalies", tone: "warning", href: "#fiyat-anomalileri", action: "İncele",
    title: `Başbuğ: ${number(openAnomalies)} üründe fiyat anomalisi`, description: "Bu teklifler fiyatlamadan çıkarıldı; tedarikçiye bildirilmeli." });
  for (const { key, name, href } of feeds) {
    const unstocked = metrics[key].unstocked;
    if (unstocked) issues.push({ key: `${key}-unstocked`, tone: "info", href: filtered(href, { quality: key === "dinamik" ? "price-only" : undefined }), action: "İncele",
      title: `${name}: ${number(unstocked)} ürün stok listesinde yok`, description: "Tedarikçi bu ürünlerin fiyatını gönderiyor ama stok bilgisini göndermiyor; stok bilgisi gelene kadar satışa açılmazlar." });
    const conflicting = metrics[key].conflicting;
    if (conflicting) issues.push({ key: `${key}-conflict`, tone: "info", href: filtered(href, { quality: "conflicts" }), action: "İncele",
      title: `${name}: ${number(conflicting)} ürün kodu çakışıyor`, description: "Tedarikçi aynı kod için birbirini tutmayan satırlar (ör. farklı fiyat) gönderiyor; hangisinin doğru olduğu belirsiz olduğu için satışa açılmaz." });
  }

  const apiFeeds = feeds.map(entry => entry.feed);
  const feedProblems = apiFeeds.reduce((sum, feed) => sum + (feed.state === "unconfigured" ? 1 : feedIssueCount(feed)), 0);
  const lastUpdate = [...apiFeeds.map(feed => feed.lastSuccess), manualLast].filter((value): value is Date => Boolean(value)).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const totals = rows.reduce((sum, row) => ({ present: sum.present + row.present, priced: sum.priced + row.priced }), { present: 0, priced: 0 });
  const catalogTotals = (all: CatalogMetrics) => Object.values(all).reduce((sum, m) => ({ available: sum.available + m.available, saleable: sum.saleable + m.saleable }),
    { available: 0, saleable: 0 });
  const allFresh = apiFeeds.every(feed => feed.state === "fresh");
  const automated = apiFeeds.some(feed => feed.automated > 0);
  const manualScheduler = supplierSchedulerManual();
  const history = feeds.map(({ key, name }) => ({ key, name, ...attempts[key] })).filter(row => row.total);

  const kpis: { label: string; value: ReactNode; note: ReactNode }[] = [
    { label: "Tedarikçi ürünü", value: number(totals.present), note: `${number(rows.length)} kaynağın güncel listelerinde` },
    { label: "Satışa açık", value: streamed(catalog, all => number(catalogTotals(all).saleable), "h-8 w-24"),
      note: streamed(catalog, all => `${percent(catalogTotals(all).saleable, totals.present)} · fiyatlı ve stokta`, "h-4 w-32") },
    { label: "Fiyat bilgisi olan", value: percent(totals.priced, totals.present), note: `${number(totals.priced)} ürün` },
    { label: "Stokta olan", value: streamed(catalog, all => percent(catalogTotals(all).available, totals.present), "h-8 w-24"),
      note: streamed(catalog, all => `${number(catalogTotals(all).available)} ürün`, "h-4 w-32") },
  ];

  return <div className="flex flex-col gap-6">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 max-w-3xl flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Tedarikçi veri akışları</h1>
        <p className="text-muted-foreground">Tedarikçilerden gelen ürün, fiyat ve stok verilerinin güncelliği, kapsamı ve açık sorunları.</p>
      </div>
    </div>

    {feedProblems === 0 && allFresh
      ? <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertTitle>Tüm tedarikçi verileri güncel</AlertTitle>
          <AlertDescription>Son güncelleme {time(lastUpdate)}. API akışlarının bütün kapsamları güncellik süresi içinde çekildi; eksik veya hata veren kapsam yok.</AlertDescription></Alert>
      : <Alert variant="warning"><TriangleAlert aria-hidden="true"/><AlertTitle>{number(feedProblems)} kapsamda veri sorunu var</AlertTitle>
          <AlertDescription>Ayrıntılar “Açık sorunlar” bölümünde. Sorunlu kapsamlarda mağaza son başarılı çekimin verisini kullanıyor.</AlertDescription></Alert>}
    {!scheduler?.alive && <Alert variant="info"><Info aria-hidden="true"/><AlertTitle>{manualScheduler ? "Otomatik güncelleme kapalı" : "Otomatik güncelleme çalışmıyor"}</AlertTitle>
      <AlertDescription>
        {manualScheduler ? "Bu ortamda zamanlayıcı bilerek çalıştırılmıyor (SUPPLIER_SCHEDULER=manual)." : automated ? "Zamanlayıcıdan çalışma sinyali gelmiyor; veriler kendiliğinden yenilenmeyecek." : "Bütün kapsamlarda otomatik çekim kapalı."} Güncellik süresi dolmadan “Tüm tedarikçileri güncelle” ile yenileyin. Son otomatik geçiş: {scheduler ? `${time(scheduler.finished_at ?? scheduler.started_at)}${scheduler.succeeded === false ? " (hatayla bitti)" : ""}` : "kayıt yok"}.
      </AlertDescription></Alert>}

    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Özet">
      {kpis.map(kpi => <Card key={kpi.label}>
        <CardHeader><CardDescription>{kpi.label}</CardDescription><CardTitle className="text-2xl font-semibold tabular-nums">{kpi.value}</CardTitle></CardHeader>
        <CardFooter className="text-muted-foreground">{kpi.note}</CardFooter>
      </Card>)}
    </section>

    <Card role="region" aria-labelledby="supplier-issues">
      <CardHeader><CardTitle><h2 id="supplier-issues">Açık sorunlar</h2></CardTitle>
        <CardDescription>Yalnız şu an geçerli olanlar. Sonradan başarıyla yenilenen kapsamların eski hataları burada yer almaz.</CardDescription></CardHeader>
      <CardContent>
        {issues.length || rejected.length ? <div className="flex flex-col gap-3">
        {issues.length > 0 && <ItemGroup>{issues.map(issue => {
          const { icon: Icon, color } = issueLooks[issue.tone];
          return <Item key={issue.key} variant="outline" size="sm">
            <ItemMedia variant="icon"><Icon aria-hidden="true" className={color}/></ItemMedia>
            <ItemContent><ItemTitle>{issue.title}</ItemTitle><ItemDescription>{issue.description}</ItemDescription></ItemContent>
            <ItemActions><Button variant="outline" size="sm" nativeButton={false} render={<Link href={issue.href}/>}>{issue.action}</Button></ItemActions>
          </Item>;
        })}</ItemGroup>}
        <SupplierRejectedImports rows={rejected} showSupplier/>
        </div>
        : <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><CircleCheck aria-hidden="true" className="text-success"/></EmptyMedia>
            <EmptyTitle>Açık sorun yok</EmptyTitle><EmptyDescription>Tüm akışlar güncellik süresi içinde ve son denemeler başarılı.</EmptyDescription></EmptyHeader></Empty>}
      </CardContent>
    </Card>

    {anomalies.length > 0 && <SupplierPriceAnomalies rows={anomalies}/>}

    <Card role="region" aria-labelledby="supplier-refresh">
      <CardHeader><CardTitle><h2 id="supplier-refresh">Verileri güncelle</h2></CardTitle>
        <CardDescription>Zamanlayıcıyı beklemeden API’lerden çeker: SETA, Başbuğ’un {number(plan.basbug.length)} grubu ve son 24 saatte güncellenmemiş {number(plan.dinamikStale.length)} Dinamik markası.</CardDescription></CardHeader>
      <CardContent><SupplierRefreshRunner scopes={refreshScopes} label="Tüm tedarikçileri güncelle" ariaLabel="Tüm tedarikçileri güncelle"
        description={`${number(refreshCount)} kapsam sırayla yenilenir; Dinamik markaları birkaç saniye, Başbuğ grupları yarım dakikaya kadar sürer. Sayfayı açık tutun.`}/></CardContent>
    </Card>

    <Card role="region" aria-labelledby="supplier-feeds">
      <CardHeader><CardTitle><h2 id="supplier-feeds">Veri akışları</h2></CardTitle>
        <CardDescription>Durum, her kapsamın güncellik süresi içinde çekilip çekilmediğini gösterir; zamanlayıcıdan bağımsızdır. Oranlar tedarikçinin güncel listesindeki ürünlere göredir; satışa açık ürün fiyatlı ve stokta olandır.</CardDescription></CardHeader>
      <CardContent>
        <Table controls={false}>
          <caption className="sr-only">Tedarikçi veri akışları · İstanbul saati</caption>
          <TableHeader><TableRow>
            <TableHead>Tedarikçi</TableHead><TableHead>Durum</TableHead><TableHead className="hidden md:table-cell">Son güncelleme</TableHead><TableHead className="hidden md:table-cell">Güncel kapsam</TableHead>
            <TableHead className="hidden text-right md:table-cell">Ürün</TableHead><TableHead className="hidden text-right md:table-cell">Fiyatlı</TableHead><TableHead className="hidden text-right md:table-cell">Stokta</TableHead>
            <TableHead className="text-right">Satışa açık</TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map(row => <TableRow key={row.key} className="align-top">
            <TableCell className="whitespace-normal md:whitespace-nowrap"><Link href={row.href} className="font-medium underline-offset-4 hover:underline">{row.name}</Link><div className="text-muted-foreground">{row.source}</div>
              <div className="text-muted-foreground md:hidden">Son güncelleme: {formatAgo(row.last, { now, fallback: "Hiç çekilmedi", justNow: "Az önce" })}</div></TableCell>
            <TableCell>{row.status}</TableCell>
            <TableCell className="hidden md:table-cell"><div>{formatAgo(row.last, { now, fallback: "Hiç çekilmedi", justNow: "Az önce" })}</div><div className="text-muted-foreground tabular-nums">{time(row.last)}</div></TableCell>
            <TableCell className="hidden md:table-cell"><div className="tabular-nums">{row.scope}</div><div className="text-muted-foreground">{row.scopeNote}</div></TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">{number(row.present)}</TableCell>
            <TableCell className="hidden text-right md:table-cell"><div className="tabular-nums">{percent(row.priced, row.present)}</div><div className="text-muted-foreground tabular-nums">{number(row.priced)}</div></TableCell>
            <TableCell className="hidden text-right md:table-cell">{streamed(catalog, all => <>
              <div className="tabular-nums">{percent(all[row.key].available, row.present)}</div><div className="text-muted-foreground tabular-nums">{number(all[row.key].available)}</div>
            </>, "ml-auto h-10 w-16")}</TableCell>
            <TableCell className="text-right tabular-nums">{streamed(catalog, all => number(all[row.key].saleable), "ml-auto h-5 w-16")}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </CardContent>
    </Card>

    <Card role="region" aria-labelledby="supplier-history">
      <CardHeader><CardTitle><h2 id="supplier-history">Son 24 saatteki çekimler</h2></CardTitle>
        <CardDescription>Geçmiş kaydıdır. Başarısız ya da kalite kontrolünde reddedilen bir denemeden sonra aynı kapsam başarıyla yenilendiyse çözülmüş sayılır; reddedilen çekimlerde önceki veri korunur.</CardDescription></CardHeader>
      <CardContent>
        {history.length ? <Table controls={false}>
          <caption className="sr-only">Son 24 saatteki tedarikçi çekimleri</caption>
          <TableHeader><TableRow><TableHead>Tedarikçi</TableHead><TableHead className="hidden text-right md:table-cell">Deneme</TableHead><TableHead className="hidden text-right md:table-cell">Başarılı</TableHead>
            <TableHead className="text-right">Başarısız</TableHead><TableHead className="hidden text-right md:table-cell">Kalite reddi</TableHead><TableHead>Çözülmemiş</TableHead></TableRow></TableHeader>
          <TableBody>{history.map(row => <TableRow key={row.key}>
            <TableCell className="whitespace-normal font-medium md:whitespace-nowrap">{row.name}
              <div className="font-normal text-muted-foreground md:hidden">Deneme {number(row.total)} · Başarılı {number(row.succeeded)} · Kalite reddi {number(row.rejected)}</div></TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">{number(row.total)}</TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">{number(row.succeeded)}</TableCell>
            <TableCell className="text-right tabular-nums">{number(row.failed)}</TableCell>
            <TableCell className="hidden text-right tabular-nums md:table-cell">{number(row.rejected)}</TableCell>
            <TableCell>{row.unresolved ? <StatusBadge tone="warning">{number(row.unresolved)} kapsam</StatusBadge> : <StatusBadge tone="success">Yok</StatusBadge>}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
        : <Empty className="border"><EmptyHeader><EmptyMedia variant="icon"><Info aria-hidden="true"/></EmptyMedia>
            <EmptyTitle>Çekim yok</EmptyTitle><EmptyDescription>Son 24 saatte tedarikçi çekimi yapılmadı.</EmptyDescription></EmptyHeader></Empty>}
      </CardContent>
    </Card>
  </div>;
}
