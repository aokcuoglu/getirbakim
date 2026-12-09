import Link from "next/link";
import { ArrowLeft, CircleAlert, CircleCheck, Search, ShieldOff, TriangleAlert, Users } from "lucide-react";
import { adminPartnerCustomers } from "@/modules/admin/partner-customers";
import { customerRateFilters, partnerCustomerListKeys, partnerCustomersHref, percentText } from "@/modules/admin/partner-input";
import { formatDateTime, formatNumber } from "@/modules/admin/format";
import { normalizeSearchParams, type SearchParams } from "@/lib/search-params";
import { setPartnerCustomerRequired } from "@/modules/admin/partner-actions";
import { requireAdmin } from "@/modules/auth/session";
import { customerRefPattern } from "@/modules/partner/customer-ref";
import { partnerDiscountTtlMs } from "@/modules/partner/discounts";
import { PartnerCustomerRequiredDialog } from "@/components/admin/partner-customer-required-dialog";
import { PartnerCustomerDialog } from "@/components/admin/partner-customer-dialog";
import { SubmitButton } from "@/components/admin/submit-button";
import { StatusBadge } from "@/components/admin/status-badge";
import { SupplierPagination } from "@/components/admin/supplier-pagination";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHelp } from "@/components/admin/page-help";

const listPath = "/yonetim/partnerler/musteriler";
/** A change line's rate; null = the customer followed the partner's rate. */
const rateText = (bps: number | null) => bps == null ? "partner oranı" : `%${percentText(bps)}`;
const sourceLabel = { customer: "Müşteri oranı", panel: "Partner oranı", env: "Varsayılan", none: "İndirim yok" } as const;

/** A partner's own customers (#1535): who the partner names in X-Partner-Customer-Id and the rate each one gets. */
export default async function PartnerCustomers({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin();
  const params = normalizeSearchParams(await searchParams);
  const data = await adminPartnerCustomers(params);
  const { partner, filters, summary } = data;
  // The list's own params, carried by the search form, the dialogs and the pager.
  const list: Record<string, string | undefined> = { partner: partner ?? undefined, q: filters.q, rate: filters.rate, sort: params.sort, dir: params.dir };
  const saved = params.saved && customerRefPattern.test(params.saved) ? params.saved : null;
  const requiredSwitch = params.required === "on" || params.required === "off" ? params.required : null;
  const { required } = data;
  const atCap = summary.registered >= summary.cap;
  const filtered = Boolean(filters.q || filters.rate);

  return <div className="flex min-w-0 flex-col gap-6">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 max-w-3xl flex-col gap-1">
        <div className="flex items-center gap-2"><h1 className="font-display text-3xl font-extrabold tracking-tight italic">Partner müşterileri</h1><PageHelp><p>Partner, kendi müşterisini <code>X-Partner-Customer-Id</code> başlığıyla bildirir; referans ilk görüldüğünde buraya otomatik kaydedilir ve partnerin oranıyla fiyatlanır. Müşteriye kendi oranınızı verirseniz o oran geçerli olur. Oran sırası: müşteri, partner, varsayılan.</p></PageHelp></div>
        <p className="text-muted-foreground">Partnerlerin kendi müşterileri ve oranları.</p>
      </div>
      <Button variant="outline" nativeButton={false} render={<Link href="/yonetim/partnerler"/>}><ArrowLeft data-icon="inline-start" aria-hidden="true"/>Partnerler</Button>
    </div>

    {data.partners.length > 1 && partner && <Tabs value={partner}><ScrollArea className="w-full pb-2">
      <TabsList variant="line" aria-label="Partner">{data.partners.map(code =>
        <TabsTrigger key={code} value={code} nativeButton={false} render={<Link href={partnerCustomersHref({ partner: code })} scroll={false}/>}>{code}</TabsTrigger>)}</TabsList>
      <ScrollBar orientation="horizontal"/>
    </ScrollArea></Tabs>}

    {saved && partner && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>{saved} kaydedildi; teklifler ve siparişler hemen, ürün fiyatları en geç {partnerDiscountTtlMs / 1000} saniye içinde bu oranla hesaplanır.</AlertDescription></Alert>}
    {requiredSwitch === "on" && partner && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>{partner} için müşteri başlığı zorunlu; başlıksız istekler 400 hatasıyla reddedilir (ürün aramasında en geç {partnerDiscountTtlMs / 1000} saniye içinde).</AlertDescription></Alert>}
    {requiredSwitch === "off" && partner && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>{partner} için müşteri başlığı artık isteğe bağlı (ürün aramasında en geç {partnerDiscountTtlMs / 1000} saniye içinde).</AlertDescription></Alert>}
    {params.error === "required" && <Alert variant="destructive"><CircleAlert aria-hidden="true"/><AlertDescription>Ayar kaydedilemedi. Sayfayı yenileyip yeniden deneyin.</AlertDescription></Alert>}
    {summary.unregisteredRefs > 0 && <Alert variant="warning" role="status"><TriangleAlert aria-hidden="true"/><AlertDescription>{formatNumber(summary.unregisteredOrders)} sipariş, kayıtlı olmayan {formatNumber(summary.unregisteredRefs)} müşteri referansı taşıyor. Bu müşteriler {formatNumber(summary.cap)} müşteri sınırı dolduğu için kaydedilmedi ve partnerin oranıyla fiyatlandırıldı; listede görünmezler.</AlertDescription></Alert>}
    {atCap && summary.unregisteredRefs === 0 && <Alert variant="warning" role="status"><TriangleAlert aria-hidden="true"/><AlertDescription>Müşteri sınırına ulaşıldı ({formatNumber(summary.cap)}). Yeni referanslar kaydedilmez ve partnerin oranıyla fiyatlanır.</AlertDescription></Alert>}

    {partner && <Card size="sm">
      <CardHeader>
        <CardTitle>Müşteri başlığı zorunluluğu</CardTitle>
        <CardDescription>Açıkken <code>X-Partner-Customer-Id</code> göndermeyen ürün, teklif ve sipariş istekleri 400 VALIDATION_ERROR ile reddedilir; hiçbir sipariş yanlışlıkla partner oranıyla fiyatlanmaz. Kapalıyken başlık isteğe bağlıdır.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-2">
        {required.on ? <>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info">Zorunlu</StatusBadge>
            <span className="text-muted-foreground tabular-nums">{required.at ? formatDateTime(required.at, { year: true }) : "—"} · {required.by ?? "—"}</span>
          </div>
          <form action={setPartnerCustomerRequired}>
            <input type="hidden" name="partner" value={partner}/>
            <input type="hidden" name="required" value="0"/>
            <SubmitButton variant="outline" icon={<ShieldOff data-icon="inline-start" aria-hidden="true"/>}>Zorunluluğu kaldır</SubmitButton>
          </form>
        </> : <>
          <div className="flex flex-wrap items-center gap-2"><StatusBadge tone="neutral">İsteğe bağlı</StatusBadge></div>
          <PartnerCustomerRequiredDialog partner={partner}/>
        </>}
      </CardContent>
    </Card>}

    {partner ? <Card>
      <CardHeader>
        <CardTitle>Müşteriler</CardTitle>
        <CardDescription>{formatNumber(summary.registered)} kayıtlı müşteri · {formatNumber(summary.rated)} müşterinin kendi oranı var · partner oranı %{percentText(data.partnerDiscount.discountBps)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form key={`${filters.q}:${filters.rate}`} method="get" action={listPath} className="flex flex-wrap items-center gap-2">
          {(["partner", "rate", "sort", "dir"] as const).map(key => list[key] && <input key={key} type="hidden" name={key} value={list[key]}/>)}
          <InputGroup className="w-full sm:w-96"><InputGroupAddon><Search aria-hidden="true"/></InputGroupAddon>
            <InputGroupInput name="q" maxLength={80} aria-label="Müşteri referansı veya adı ara" defaultValue={filters.q} placeholder="Referans veya ad ara…"/></InputGroup>
          <Button type="submit">Ara</Button>
          {filters.q && <Button variant="ghost" nativeButton={false} render={<Link href={partnerCustomersHref({ ...list, q: undefined })}/>}>Temizle</Button>}
        </form>
        {data.customers.length ? <Table server><caption className="sr-only">{partner} müşterileri</caption>
          <TableHeader><TableRow>
            <TableHead sortKey="ref">Referans</TableHead>
            <TableHead sortKey="label">Ad</TableHead>
            <TableHead sortKey="rate" filter={{ param: "rate", options: Object.entries(customerRateFilters).map(([value, label]) => ({ value, label })) }}>Geçerli indirim</TableHead>
            <TableHead sortKey="first">İlk görülme</TableHead>
            <TableHead sortKey="last">Son görülme</TableHead>
            <TableHead sortKey="orders" className="text-right">Sipariş</TableHead>
            <TableHead><span className="sr-only">İşlem</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{data.customers.map(customer => <TableRow key={customer.id}>
            <TableCell className="max-w-56 whitespace-normal font-mono text-sm break-all">{customer.ref}</TableCell>
            <TableCell className="max-w-56 whitespace-normal break-all" value={customer.label}>{customer.label || <span className="text-muted-foreground">—</span>}</TableCell>
            <TableCell className="whitespace-normal" value={customer.effective.discountBps}><div className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums">%{percentText(customer.effective.discountBps)}</span>
              <StatusBadge tone={customer.effective.source === "customer" ? "info" : "neutral"}>{sourceLabel[customer.effective.source]}</StatusBadge>
            </div></TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(customer.firstSeenAt, { year: true })}</TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{formatDateTime(customer.lastSeenAt, { year: true })}</TableCell>
            <TableCell className="text-right" value={customer.orders}>
              <div className="tabular-nums">{formatNumber(customer.orders)}</div>
              {customer.lastOrderAt && <div className="whitespace-nowrap text-muted-foreground tabular-nums">{formatDateTime(customer.lastOrderAt, { year: true })}</div>}
            </TableCell>
            <TableCell className="text-right"><PartnerCustomerDialog list={{ ...list, page: params.page }}
              customer={{ partner, ref: customer.ref, label: customer.label, discountBps: customer.discountBps, partnerDiscountBps: data.partnerDiscount.discountBps }}/></TableCell>
          </TableRow>)}</TableBody>
        </Table> : <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Users/></EmptyMedia>
            <EmptyTitle>{filtered ? "Aramayla eşleşen müşteri yok" : "Henüz müşteri yok"}</EmptyTitle>
            <EmptyDescription>{filtered ? "Aramayı ya da oran filtresini değiştirin." : "Partner X-Partner-Customer-Id başlığıyla istek gönderince müşteriler burada belirir."}</EmptyDescription>
          </EmptyHeader>
          {filtered && <Button variant="outline" nativeButton={false} render={<Link href={partnerCustomersHref({ partner })}/>}>Filtreyi temizle</Button>}
        </Empty>}
      </CardContent>
      {data.pages > 1 && <CardFooter>
        <SupplierPagination base={listPath} params={list} keys={partnerCustomerListKeys} page={data.page} pages={data.pages} label="Müşteri sayfaları"/>
      </CardFooter>}
    </Card> : <Card><CardContent><Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon"><Users/></EmptyMedia>
        <EmptyTitle>Henüz partner yok</EmptyTitle>
        <EmptyDescription>Partner tanımlanınca müşterileri burada görünür.</EmptyDescription>
      </EmptyHeader>
    </Empty></CardContent></Card>}

    {data.changes.length > 0 && <Card size="sm" className="py-0"><CardContent><Accordion><AccordionItem value="history">
      <AccordionTrigger>İndirim değişiklik geçmişi (son {formatNumber(data.changes.length)})</AccordionTrigger>
      <AccordionContent>
        <Table controls={false}>
          <TableHeader><TableRow><TableHead>Zaman · Yapan</TableHead><TableHead>Müşteri</TableHead><TableHead>Eski → Yeni</TableHead></TableRow></TableHeader>
          <TableBody>{data.changes.map((change, index) => <TableRow key={`${change.ref}-${index}`}>
            <TableCell className="whitespace-normal"><div className="tabular-nums">{formatDateTime(change.changedAt, { year: true })}</div><div className="text-muted-foreground">{change.changedBy ?? "—"}</div></TableCell>
            <TableCell className="whitespace-normal"><div className="font-mono text-sm break-all">{change.ref}</div>{change.label && <div className="text-muted-foreground break-all">{change.label}</div>}</TableCell>
            <TableCell className="whitespace-normal tabular-nums">{rateText(change.oldBps)} → {rateText(change.newBps)}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </AccordionContent>
    </AccordionItem></Accordion></CardContent></Card>}
  </div>;
}
