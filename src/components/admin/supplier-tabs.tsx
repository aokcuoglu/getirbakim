"use client";

import { useState, type ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Tab = "transfer" | "products" | "details";

export function SupplierTabs({ transfer, products, details, initialTab = "products", label = "Tedarikçi yönetimi", transferLabel = "Senkronizasyon ve kalite" }: {
  transfer: ReactNode;
  products: ReactNode;
  /** History, charts and source detail (#1830): kept out of the daily view. */
  details?: ReactNode;
  initialTab?: Tab;
  label?: string;
  transferLabel?: string;
}) {
  const [active, setActive] = useState<Tab>(initialTab);
  return <Tabs value={active} onValueChange={value => setActive(value as Tab)} className="gap-4">
    <TabsList variant="line" aria-label={label}>
      <TabsTrigger value="products">Ürünler</TabsTrigger>
      <TabsTrigger value="transfer">{transferLabel}</TabsTrigger>
      {details && <TabsTrigger value="details">Ayrıntılar</TabsTrigger>}
    </TabsList>
    {/* Quality links in the transfer tab filter the product list, so following one also switches tabs. */}
    <TabsContent value="products" keepMounted>{products}</TabsContent>
    <TabsContent value="transfer" keepMounted onClick={event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (target instanceof Element && target.closest('a[data-supplier-tab="products"]')) setActive("products");
    }}>{transfer}</TabsContent>
    {details && <TabsContent value="details">{details}</TabsContent>}
  </Tabs>;
}
