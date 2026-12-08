"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { applyRejectedImport } from "@/app/yonetim/tedarikciler/actions";
import { StatusBadge } from "@/components/admin/status-badge";
import type { AdminRejectedImport, AdminRejectedImportQuality } from "@/modules/admin/data";
import { formatDate, formatNumber } from "@/modules/admin/format";
import { supplierRunError } from "@/modules/suppliers/run-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const names = { basbug: "Başbuğ", dinamik: "Dinamik", seta: "SETA" } as const;
const unexpected = "Beklenmeyen bir hata oluştu; yeniden deneyin.";
const errors: Record<string, string> = {
  superseded: "Bu kapsam için daha yeni bir çekim var; sayfayı yenileyip güncel sonucu inceleyin.",
  rejected: "Yeni çekilen liste onaylanan sayılardan farklı; çekim yeniden reddedildi. Güncel sayıları inceleyin.",
  busy: "Bu tedarikçide başka bir çekim sürüyor; biraz sonra yeniden deneyin.",
  missing: "Bu çekim artık uygulanamaz.",
  unsupported: "Bu çekim artık uygulanamaz.",
  paused: "API çekimleri durduruldu.",
  config: "Bağlantı ayarları eksik.",
  contract: "İstek veya yanıt doğrulanamadı.",
  upstream: "Tedarikçiden veri alınamadı; önceki veriler korundu.",
  forbidden: "Tedarikçi bu sunucunun IP adresine izin vermiyor.",
};

const share = (part: number, whole: number) => whole ? ` (%${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(Math.round(part / whole * 1000) / 10)})` : "";
const count = (quality: AdminRejectedImportQuality | null, key: "missingStocks" | "missingPrices") =>
  quality ? `${formatNumber(quality[key])}${share(quality[key], quality.uniqueProducts)}` : "—";

function ApplyDialog({ row, scope }: { row: AdminRejectedImport; scope: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function apply() {
    setError(null);
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof applyRejectedImport>>;
      try { result = await applyRejectedImport(row.import_id); }
      catch { setError(unexpected); return; }
      if (result.ok) { setOpen(false); router.refresh(); return; }
      setError(errors[result.code] ?? unexpected);
      // A rejection or a newer run changes the numbers shown; the item is keyed by scope, so the dialog stays open on its Alert.
      if (result.code === "rejected" || result.code === "superseded") router.refresh();
    });
  }
  return <AlertDialog open={open} onOpenChange={next => { if (!pending) { setOpen(next); if (!next) setError(null); } }}>
    <AlertDialogTrigger render={<Button variant="outline" size="sm" aria-label={`${scope}: reddedilen çekimi yine de uygula`}/>}>Yine de uygula</AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{scope} için reddedilen çekim yine de uygulansın mı?</AlertDialogTitle>
        <AlertDialogDescription>Liste tedarikçiden yeniden çekilir; bu kapsam için kalite kontrolü bir kez atlanır. Yeni listede olmayan ürünler mağazadan kalkar, stok bilgisi gelmeyenler satışa kapatılır. Yeni liste aşağıdaki sayılardan çok farklıysa çekim yeniden reddedilir.</AlertDialogDescription>
      </AlertDialogHeader>
      {row.error_reason && <div><StatusBadge tone="warning">{supplierRunError(row.error_reason, row.supplier)}</StatusBadge></div>}
      <Table controls={false}>
        <TableHeader><TableRow><TableHead>Ölçüt</TableHead><TableHead>Son başarılı çekim</TableHead><TableHead>Reddedilen çekim</TableHead></TableRow></TableHeader>
        <TableBody>
          <TableRow><TableCell>Farklı ürün</TableCell>
            <TableCell className="tabular-nums">{row.previous_quality ? formatNumber(row.previous_quality.uniqueProducts) : "—"}</TableCell>
            <TableCell className="tabular-nums">{formatNumber(row.quality.uniqueProducts)}</TableCell></TableRow>
          <TableRow><TableCell>Stok bilgisi olmayan</TableCell>
            <TableCell className="tabular-nums">{count(row.previous_quality, "missingStocks")}</TableCell>
            <TableCell className="tabular-nums">{count(row.quality, "missingStocks")}</TableCell></TableRow>
          <TableRow><TableCell>Fiyatı olmayan</TableCell>
            <TableCell className="tabular-nums">{count(row.previous_quality, "missingPrices")}</TableCell>
            <TableCell className="tabular-nums">{count(row.quality, "missingPrices")}</TableCell></TableRow>
        </TableBody>
      </Table>
      {error && <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true"/><AlertDescription>{error}</AlertDescription></Alert>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Vazgeç</AlertDialogCancel>
        <Button variant="destructive" onClick={apply} disabled={pending}>{pending && <Spinner data-icon="inline-start" aria-hidden="true"/>}Yine de uygula</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

/** Rejected full runs an admin may apply anyway (#1766); renders nothing when there are none. */
export function SupplierRejectedImports({ rows, showSupplier = false }: { rows: AdminRejectedImport[]; showSupplier?: boolean }) {
  if (!rows.length) return null;
  return <ItemGroup>{rows.map(row => {
    const scope = row.supplier === "seta" ? "SETA" : row.list_group;
    const title = `${showSupplier ? `${names[row.supplier]} · ` : ""}${scope}: çekim kalite kontrolünde reddedildi`;
    return <Item key={`${row.supplier}:${row.list_group}`} variant="outline" size="sm">
      <ItemMedia variant="icon"><TriangleAlert aria-hidden="true" className="text-warning"/></ItemMedia>
      <ItemContent>
        <ItemTitle>{title}</ItemTitle>
        <ItemDescription>{[row.error_reason ? supplierRunError(row.error_reason, row.supplier) : null, formatDate(row.started_at),
          `Farklı ürün ${row.previous_quality ? formatNumber(row.previous_quality.uniqueProducts) : "—"} → ${formatNumber(row.quality.uniqueProducts)}`].filter(Boolean).join(" · ")}</ItemDescription>
      </ItemContent>
      <ItemActions>
        {row.error_reason === "empty-products"
          ? <p className="text-muted-foreground">Boş liste uygulanamaz; tedarikçi listesi dolu geldiğinde yeniden deneyin.</p>
          : <ApplyDialog row={row} scope={scope}/>}
      </ItemActions>
    </Item>;
  })}</ItemGroup>;
}
