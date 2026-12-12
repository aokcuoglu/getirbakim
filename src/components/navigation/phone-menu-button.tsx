"use client";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { storeButton } from "@/components/store-button";
import { cn } from "@/lib/utils";

/**
 * Phones: the catalog button beside the logo (#home-hero). It opens the same category sheet as the strip's catalog button,
 * which phones hide, by pressing that button, so the sheet keeps one owner (CategoryMenu).
 */
export function PhoneMenuButton() {
  return <Button type="button" variant="ghost" size="icon" data-category-trigger aria-label="Tüm kategoriler" aria-controls="category-sheet" className={cn(storeButton({ intent: "ghost", size: "icon" }), "site-phone-menu")}
    onClick={() => document.querySelector<HTMLButtonElement>(".site-nav-catalog")?.click()}><Menu size={24} aria-hidden="true" /></Button>;
}
