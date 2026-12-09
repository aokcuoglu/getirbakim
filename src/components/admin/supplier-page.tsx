import type { ReactNode } from "react";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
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
 * Skeleton of every supplier page (Başbuğ, Dinamik, SETA, Manuel): title and description, a badge slot on
 * the right (activity badge + FeedStatusBadge, or Manuel's template download), alerts, fact cards, then two tabs
 * [Ürünler, <syncLabel>]. Supplier-specific parts are passed in as slots.
 */
export function SupplierPage({ title, description, help, badge, alerts, facts, products, sync, tabsLabel, syncLabel, attention, hasData, tabKey = "" }: {
  title: string;
  description: ReactNode;
  /** The supplier's operating rules, behind the "Nasıl çalışır?" icon next to the title. */
  help?: ReactNode;
  badge?: ReactNode;
  alerts?: ReactNode;
  facts?: ReactNode;
  products: ReactNode;
  sync: ReactNode;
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
      {badge}
    </div>
    {alerts}
    {facts}
    <SupplierTabs key={`${initialTab}|${tabKey}`} label={tabsLabel} transferLabel={syncLabel} initialTab={initialTab} transfer={sync} products={products}/>
  </div>;
}

/** First card of every API supplier's sync tab: refresh one scope (or the whole list) now, and the automatic plan. */
export function SupplierSourceCard({ description, help, badge, schedule, children, footer }: {
  description: ReactNode;
  help?: ReactNode;
  badge?: ReactNode;
  /** Plan lines read from supplier_sync_scopes (see scheduleLines). */
  schedule?: string[];
  children: ReactNode;
  footer?: ReactNode;
}) {
  return <Card>
    <CardHeader><CardTitle><h2>Kaynağı güncelle</h2></CardTitle><CardDescription>{description}</CardDescription>{(badge || help) && <CardAction className="flex items-center gap-2">{badge}{help && <PageHelp>{help}</PageHelp>}</CardAction>}</CardHeader>
    <CardContent className="flex flex-col gap-3">
      {children}
      {schedule && <p className="text-muted-foreground">Otomatik plan: {schedule.length ? schedule.join(" · ") : "kapsam tanımlı değil"}</p>}
    </CardContent>
    {footer && <CardFooter>{footer}</CardFooter>}
  </Card>;
}
