import Link from "next/link";
import { CircleAlert, Droplets } from "lucide-react";
import { normalizeSearchParams, type SearchParams } from "@/lib/search-params";
import { LiveRefresh } from "@/components/admin/live-refresh";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/modules/auth/session";
import { formatDateTime, formatExact, formatNumber } from "@/modules/admin/format";
import { StatusBadge } from "@/components/admin/status-badge";
import { vehicleOilsData, VEHICLE_OILS_ROWS } from "@/modules/admin/vehicle-oils";
import { PageHelp } from "@/components/admin/page-help";

const number = formatNumber;
const time = (value: Date) => formatDateTime(value, { seconds: true });
const duration = (minutes: number) => minutes >= 1440 ? `${Math.floor(minutes / 1440)} gün ${Math.floor(minutes % 1440 / 60)} sa`
  : minutes >= 60 ? `${Math.floor(minutes / 60)} sa ${minutes % 60} dk` : `${minutes} dk`;
const share = (part: number, whole: number) => whole ? Math.round(part / whole * 100) : 0;
const SHOWN_SPECIFICATIONS = 4;
// Clock time `minutes` from now in Istanbul; another day's finish also names the day.
const finishAt = (minutes: number) => {
  const at = new Date(Date.now() + minutes * 60000), day = (value: Date) => value.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" });
  return at.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", ...(day(at) === day(new Date()) ? {} : { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit" });
};

export default async function VehicleOils({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin();
  const params = normalizeSearchParams(await searchParams);
  const data = await vehicleOilsData(params);
  const { summary, run, host } = data;
  const percent = summary.target ? Math.floor(summary.collected / summary.target * 1000) / 10 : 0;
  const remaining = Math.max(0, summary.target - summary.collected);
  const running = run?.status === "running" && summary.lastTen > 0;
  const left = summary.lastHour ? Math.round(remaining / summary.lastHour * 60) : 0;
  const withoutOil = summary.collected - summary.withOil;

  return <div className="flex flex-col gap-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2"><h1 className="font-display text-3xl font-extrabold tracking-tight italic">Yağ verileri</h1><PageHelp>
          <p>Trodo&apos;dan (TecRMI) toplanan araç tipi motor yağı verileri; yeni gelenler en üstte, değerler kaynağın yazdığı gibi. Dışa aktarımda normalize edilip data/vehicle_type_oil_specs.csv dosyasına yazılır.</p>
          <p>Verisiz: Trodo&apos;da araç için yağ bilgisi yok. Başarısız istekler sonraki koşuda yeniden denenir.{host ? ` İstek aralığı ${formatExact(host.interval_ms / 1000)} sn + 0–${formatExact(host.jitter_ms / 1000)} sn.` : ""}</p>
          <p>Komutlar: <code>npm run vehicles:oil-trodo -- collect</code>, <code>npm run vehicles:oil-trodo -- export</code>, <code>npm run db:vehicle-oils</code>.</p>
        </PageHelp></div>
        <p className="text-muted-foreground tabular-nums">{running && remaining && summary.lastHour ? `Tahmini bitiş: ${finishAt(left)} (${duration(left)})` : summary.lastFetch ? `Son çekim: ${time(summary.lastFetch)}` : "Henüz çekim yok"}</p>
      </div>
      <LiveRefresh seconds={30}/>
    </div>
    {host?.blocked && <Alert variant="destructive" role="alert">
      <CircleAlert aria-hidden="true"/>
      <AlertTitle>Trodo erişimi engellendi</AlertTitle>
      <AlertDescription>{host.last_error ?? "Kaynak engel bildirdi."}{host.challenge_since ? ` · ${time(host.challenge_since)} itibarıyla` : ""}</AlertDescription>
    </Alert>}
    <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Yağ verisi özeti">
      <Card size="sm"><CardHeader><dt><CardDescription>İlerleme</CardDescription></dt><dd><CardTitle className="text-2xl tabular-nums" title={`${number(summary.collected)} / ${number(summary.target)} araç tipi`}>%{percent.toLocaleString("tr-TR")}</CardTitle></dd></CardHeader></Card>
      <Card size="sm"><CardHeader><dt><CardDescription>Hız</CardDescription></dt><dd><CardTitle className="text-2xl tabular-nums">{number(summary.lastHour)} / saat</CardTitle></dd><CardAction>{run?.status === "complete" && !remaining ? <StatusBadge tone="success">Tamamlandı</StatusBadge>
            : run?.status === "blocked" ? <StatusBadge tone="error">Engellendi</StatusBadge>
            : running ? <StatusBadge tone="success">Çalışıyor</StatusBadge>
            : run?.status === "running" ? <StatusBadge tone="warning">Son 10 dk sessiz</StatusBadge>
            : <StatusBadge tone="warning">{run ? "Durduruldu" : "Henüz koşu yok"}</StatusBadge>}</CardAction></CardHeader></Card>
      <Card size="sm"><CardHeader><dt><CardDescription>Yağ verisi bulunan</CardDescription></dt><dd><CardTitle className="text-2xl tabular-nums" title={`Toplananların %${share(summary.withOil, summary.collected)}'i · ${number(summary.withSpecifications)} tipte şartname/onay`}>{number(summary.withOil)}</CardTitle></dd></CardHeader></Card>
      <Card size="sm"><CardHeader><dt><CardDescription>Verisiz / başarısız</CardDescription></dt><dd><CardTitle className="text-2xl tabular-nums">{number(withoutOil)} / {number(run?.failed ?? 0)}</CardTitle></dd>{run?.failed ? <CardAction><StatusBadge tone="error">Yeniden denenecek</StatusBadge></CardAction> : null}</CardHeader></Card>
    </dl>
    <Card>
      <CardContent className="flex flex-col gap-4">
        <form className="flex flex-wrap items-center gap-2" action="/yonetim/yag-verileri">
          <Input className="w-full sm:w-80" name="q" aria-label="Marka, model, motor veya tip no" defaultValue={data.q} placeholder="Marka, model, motor veya tip no…"/>
          <Button type="submit" variant="outline">Ara</Button>
          {data.q && <Button variant="ghost" nativeButton={false} render={<Link href="/yonetim/yag-verileri"/>}>Temizle</Button>}
          <span className="ml-auto text-sm text-muted-foreground">{data.rows.length >= VEHICLE_OILS_ROWS ? (data.q ? `İlk ${number(VEHICLE_OILS_ROWS)} eşleşme` : `En yeni ${number(VEHICLE_OILS_ROWS)} kayıt`) : `${number(data.rows.length)} kayıt`}</span>
        </form>
        {data.rows.length ? <Table>
          <TableHeader><TableRow>
            <TableHead>Araç</TableHead><TableHead>Hacim (L)</TableHead><TableHead>Viskozite</TableHead><TableHead>Şartname / onay</TableHead><TableHead>Çekim</TableHead>
          </TableRow></TableHeader>
          <TableBody>{data.rows.map(row => <TableRow key={row.vehicle_type_id}>
            <TableCell className="max-w-72"><div className="flex min-w-0 flex-col"><span className="truncate font-medium" title={row.full_name}>{row.full_name}</span><span className="text-xs text-muted-foreground tabular-nums">TA-{row.vehicle_type_id}</span></div></TableCell>
            <TableCell className="tabular-nums">{row.volumes.join(" · ") || <span className="text-muted-foreground">—</span>}</TableCell>
            <TableCell className="min-w-40 whitespace-normal">{row.viscosities.length ? row.viscosities.map(value => value.replace(/^SAE\s*/i, "")).join(", ")
              : <StatusBadge tone="warning">Veri yok</StatusBadge>}</TableCell>
            <TableCell className="min-w-48 whitespace-normal" value={row.specifications.join(", ")}><span className="text-sm" title={row.specifications.join(", ")}>
              {row.specifications.slice(0, SHOWN_SPECIFICATIONS).join(", ") || <span className="text-muted-foreground">—</span>}
              {row.specifications.length > SHOWN_SPECIFICATIONS && <span className="text-muted-foreground"> +{row.specifications.length - SHOWN_SPECIFICATIONS}</span>}
            </span></TableCell>
            <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{time(row.fetched_at)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
          : <Empty><EmptyHeader><EmptyMedia variant="icon"><Droplets/></EmptyMedia><EmptyTitle>{data.q ? "Aramayla eşleşen araç yok." : "Henüz yağ verisi yok."}</EmptyTitle><EmptyDescription>Toplama çalıştıkça araçlar burada belirir.</EmptyDescription></EmptyHeader></Empty>}
      </CardContent>
    </Card>
  </div>;
}
