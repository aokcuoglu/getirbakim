import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { SupplierTabs } from "@/components/admin/supplier-tabs";
import { PageHelp } from "@/components/admin/page-help";

type SupplierTab = "products" | "transfer";

/**
 * The one rule for the tab a supplier page opens on: the sync tab ("Senkronizasyon ve kalite" / "Yükleme ve kontrol")
 * when the page reports something to act on there (an `?error=`, or Manuel's open draft) or there is no data to
 * browse yet; otherwise the product list. Başbuğ's and SETA's success notice (`?updated=1`) opens the products; Dinamik
 * counts it as attention so a single-brand refresh started on the sync tab stays there.
 */
export function supplierInitialTab({ attention, hasData }: { attention: boolean; hasData: boolean }): SupplierTab {
  return attention || !hasData ? "transfer" : "products";
}

/**
 * Skeleton of every supplier page (Başbuğ, Dinamik, SETA, Manuel) on the one-job template (#1830): title, help and the
 * primary action (refresh or upload) with the status badge on the right, alerts, at most four fact tiles, then the tabs
 * [Ürünler, <syncLabel>, Ayrıntılar]: the product table is the page's body, the sync tab a compact summary, history and
 * charts sit under Ayrıntılar. Supplier-specific parts are passed in as slots.
 */
export function SupplierPage({ title, description, help, badge, action, alerts, facts, products, sync, details, tabsLabel, syncLabel, attention, hasData, tabKey = "" }: {
  title: string;
  description: ReactNode;
  /** The supplier's operating rules, behind the "Nasıl çalışır?" icon next to the title. */
  help?: ReactNode;
  badge?: ReactNode;
  /** The page's primary action, e.g. the refresh dialog. */
  action?: ReactNode;
  alerts?: ReactNode;
  facts?: ReactNode;
  products: ReactNode;
  sync: ReactNode;
  details?: ReactNode;
  tabsLabel: string;
  syncLabel?: string;
  attention: boolean;
  hasData: boolean;
  /** Changes when a redirect brings new state (error, update, draft) so the tabs reopen on the rule's tab. */
  tabKey?: string;
}) {
  const initialTab = supplierInitialTab({ attention, hasData });
  return <div className="flex flex-col gap-6">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 max-w-3xl flex-col gap-1">
        <div className="flex items-center gap-2"><h1 className="font-display text-3xl font-extrabold tracking-tight italic">{title}</h1>{help && <PageHelp>{help}</PageHelp>}</div>
        <p className="text-muted-foreground">{description}</p>
      </div>
      {(badge || action) && <div className="flex flex-wrap items-center gap-2">{badge}{action}</div>}
    </div>
    {alerts}
    {facts}
    <SupplierTabs key={`${initialTab}|${tabKey}`} label={tabsLabel} transferLabel={syncLabel} initialTab={initialTab} transfer={sync} products={products} details={details}/>
  </div>;
}

/**
 * The API supplier's refresh (#1830): a "Güncelle" button in the page head opening the source's forms (one scope, the
 * whole list) and its automatic plan in a dialog, instead of a card on the sync tab.
 */
export function SupplierRefreshDialog({ title, description, badge, schedule, children, footer }: {
  title: string;
  description: ReactNode;
  badge?: ReactNode;
  /** Plan lines read from supplier_sync_scopes (see scheduleLines). */
  schedule?: string[];
  children: ReactNode;
  footer?: ReactNode;
}) {
  return <Dialog>
    <DialogTrigger render={<Button/>}><RefreshCw data-icon="inline-start" aria-hidden="true"/>Güncelle</DialogTrigger>
    <DialogContent className="max-h-5/6 overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        {badge && <div>{badge}</div>}
        {children}
        {footer && <><Separator/>{footer}</>}
        {schedule && <p className="text-sm text-muted-foreground">Otomatik plan: {schedule.length ? schedule.join(" · ") : "kapsam tanımlı değil"}</p>}
      </div>
    </DialogContent>
  </Dialog>;
}
