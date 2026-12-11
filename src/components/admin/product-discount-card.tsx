import { Target, TriangleAlert } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/admin/status-badge";
import { formatDateTime, formatNumber } from "@/modules/admin/format";
import { closeReasonLabels, discountDisplay, hiddenText, type DiscountHidden } from "@/modules/admin/product-discount-state";
import { priceText, type ProductPriceValues } from "@/modules/admin/product-override-fields";
import { campaignWindowText } from "@/modules/store/discount-rule";
import type { DiscountRow, ListingDiscount } from "@/modules/store/price-discount";

const dayText = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("tr-TR", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const istanbulDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });
/** The campaign's days as it ran: from its stored start (or the discount's own start when it had none) to its end. */
/** Reasons the admin can fix on the product itself: they get the one Alert; the others are notes. */
const actionableReasons: DiscountHidden[] = ["no-end-date", "unlisted", "not-below-regular", "price-at-reference", "under-min-percent"];
const period = (row: DiscountRow) => row.campaignUntil ? campaignWindowText(row.campaignFrom ? istanbulDay.format(row.campaignFrom) : row.since, row.campaignUntil) : "Bitiş tarihi yok";

/**
 * Whether and why the product's campaign shows a struck-through reference price in the store (#1907), with the proof behind it
 * and the closed discounts. `listing` is null when the campaign runs without a found listing; `label` names the source when
 * the product has several. Renders nothing for a product without a campaign and without discount history.
 */
export function ProductDiscountCard({ campaign, now, at, listing, closed, closedTotal, label }: {
  campaign: Pick<ProductPriceValues, "sale_price_kurus" | "sale_from" | "sale_until"> | null; now: string; at: Date; listing: ListingDiscount | null;
  closed: DiscountRow[]; closedTotal: number; label?: string;
}) {
  const display = discountDisplay({ campaign, now, listing, at });
  if (display.state === "none" && !closedTotal && !listing?.open) return null;
  const open = listing?.open ?? null;
  const hidden = display.state === "hidden" ? display : null;
  const actionable = hidden?.reasons.filter(reason => actionableReasons.includes(reason)) ?? [];
  const noteReasons = hidden?.reasons.filter(reason => !actionable.includes(reason)) ?? [];
  const tone = actionable.length ? "warning" : "info";
  const text = (reason: DiscountHidden) => hiddenText(reason, { reference: hidden?.referenceKurus ? priceText(hidden.referenceKurus) : undefined, coveredSince: hidden?.coveredSince });
  const kept = closed.slice(0, 20);
  return <>
    <Card>
      <CardHeader><CardTitle><h2>İndirim durumu{label ? ` · ${label}` : ""}</h2></CardTitle>
        <CardDescription>Üstü çizili fiyat, kampanyadan önceki 10 günün en düşük fiyatı kanıtlanınca gösterilir.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {display.state === "shown" && <>
          <div><StatusBadge tone="success">Üstü çizili fiyat gösteriliyor</StatusBadge></div>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5" aria-label="İndirim">
            <div className="flex flex-col gap-1"><dt className="text-muted-foreground">Referans fiyat</dt><dd className="tabular-nums">{priceText(display.referenceKurus)}</dd></div>
            <div className="flex flex-col gap-1"><dt className="text-muted-foreground">Kampanya fiyatı</dt><dd className="tabular-nums">{listing?.price != null ? priceText(listing.price) : "—"}</dd></div>
            <div className="flex flex-col gap-1"><dt className="text-muted-foreground">İndirim başlangıcı</dt><dd className="tabular-nums">{dayText(display.since)}</dd></div>
            <div className="flex flex-col gap-1"><dt className="text-muted-foreground">Kampanya dönemi</dt><dd>{display.windowText}</dd></div>
            <div className="flex flex-col gap-1"><dt className="text-muted-foreground">İndirim açılışı</dt><dd className="tabular-nums">{open ? formatDateTime(open.openedAt, { year: true }) : "—"}</dd></div>
          </dl>
          <p className="text-muted-foreground">Servis hesapları kendi fiyatını görür; onlara üstü çizili fiyat gösterilmez.</p>
        </>}
        {hidden && <>
          <div><StatusBadge tone={tone}>Üstü çizili fiyat gösterilmiyor</StatusBadge></div>
          {actionable.length > 0 && <Alert variant="warning"><TriangleAlert aria-hidden="true"/>
            <AlertDescription>{actionable.length === 1 ? text(actionable[0]) : <ul className="flex list-disc flex-col gap-1 pl-4">{actionable.map(reason => <li key={reason}>{text(reason)}</li>)}</ul>}</AlertDescription></Alert>}
          {noteReasons.length > 0 && <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">{noteReasons.map(reason => <li key={reason}>{text(reason)}</li>)}</ul>}
        </>}
        {display.state === "none" && <p className="text-muted-foreground">Şu anda kampanya yok.</p>}
      </CardContent>
    </Card>
    {(open || closedTotal > 0) && <Card size="sm" className="py-0"><CardContent><Accordion>
      {open && <AccordionItem value="proof">
        <AccordionTrigger>Kanıt: önceki 10 günün en düşük fiyatları</AccordionTrigger>
        <AccordionContent className="flex flex-col gap-3">
          <Table controls={false}><caption className="sr-only">Referans penceresindeki günlük en düşük fiyatlar</caption>
            <TableHeader><TableRow><TableHead>Gün</TableHead><TableHead className="text-right">En düşük fiyat</TableHead><TableHead><span className="sr-only">Not</span></TableHead></TableRow></TableHeader>
            <TableBody>{open.window.map(entry => <TableRow key={entry.day}>
              <TableCell className="tabular-nums">{dayText(entry.day)}</TableCell>
              <TableCell className="text-right tabular-nums">{priceText(entry.minPriceKurus)}</TableCell>
              <TableCell>{entry.minPriceKurus === open.referenceKurus && <StatusBadge tone="neutral" icon={Target}>Referans</StatusBadge>}</TableCell>
            </TableRow>)}</TableBody></Table>
          {open.coveredSince && <p className="text-muted-foreground">Fiyat kaydı başlangıcı: {dayText(open.coveredSince)}</p>}
        </AccordionContent>
      </AccordionItem>}
      {closedTotal > 0 && <AccordionItem value="closed">
        <AccordionTrigger>Kapanan indirimler ({formatNumber(closedTotal)})</AccordionTrigger>
        <AccordionContent className="flex flex-col gap-3">
          <Table controls={false}><caption className="sr-only">Kapanan indirimler</caption>
            <TableHeader><TableRow><TableHead>Başlangıç</TableHead><TableHead className="text-right">Referans</TableHead><TableHead className="text-right">Açılış fiyatı</TableHead><TableHead>Kampanya dönemi</TableHead>
              <TableHead>Kapanış</TableHead><TableHead>Neden</TableHead><TableHead className="text-right">Kapanış fiyatı</TableHead></TableRow></TableHeader>
            <TableBody>{kept.map(row => <TableRow key={row.id}>
              <TableCell className="tabular-nums">{dayText(row.since)}</TableCell>
              <TableCell className="text-right tabular-nums">{priceText(row.referenceKurus)}</TableCell>
              <TableCell className="text-right tabular-nums">{priceText(row.openingPriceKurus)}</TableCell>
              <TableCell>{period(row)}</TableCell>
              <TableCell className="tabular-nums">{row.closedAt ? formatDateTime(row.closedAt, { year: true }) : "—"}</TableCell>
              <TableCell>{row.closeReason && <StatusBadge tone={row.closeReason === "campaign" ? "info" : "neutral"}>{closeReasonLabels[row.closeReason]}</StatusBadge>}</TableCell>
              <TableCell className="text-right tabular-nums">{row.closingPriceKurus !== null ? priceText(row.closingPriceKurus) : "—"}</TableCell>
            </TableRow>)}</TableBody></Table>
          {closedTotal > kept.length && <p className="text-muted-foreground">Son {formatNumber(kept.length)} kayıt gösteriliyor.</p>}
        </AccordionContent>
      </AccordionItem>}
    </Accordion></CardContent></Card>}
  </>;
}
