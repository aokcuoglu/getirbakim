// The assistant hub's content (#1934): which rows the floating card shows, where its contact rows point and which links
// close it. Pure data, so the card (a lazy client chunk) stays presentation and the rules are testable.

import { contactEmail } from "@/lib/site";
import { aboutContact } from "@/content/about";

export type HubView = "menu" | "ai" | "support" | "faq";
export type HubIcon = "ai" | "orders" | "oil" | "kit" | "support" | "faq";
export type HubRow = { id: HubIcon; title: string; subtitle: string } & ({ href: string } | { view: Exclude<HubView, "menu"> });

const rows: Record<HubIcon, HubRow> = {
  ai: { id: "ai", title: "Parça sor", subtitle: "Yapay zekâ ile parçanı bul", view: "ai" },
  orders: { id: "orders", title: "Siparişim nerede?", subtitle: "Siparişlerini ve kargo durumunu gör", href: "/siparisler" },
  oil: { id: "oil", title: "Motor yağı rehberi", subtitle: "Kalınlığı ve litreyi adım adım seç", href: "/motor-yagi-rehberi" },
  kit: { id: "kit", title: "Bakım Robotu", subtitle: "Bakım setini birkaç adımda oluştur", href: "/bakim-robotu" },
  support: { id: "support", title: "Destek / İletişim", subtitle: "Telefon ve e-posta ile ulaş", view: "support" },
  faq: { id: "faq", title: "Sık Sorulanlar", subtitle: "En çok merak edilenler", view: "faq" },
};

/** The menu's rows in order; the AI row is first and only there while the assistant is on. */
export function hubMenu({ ai }: { ai: boolean }): HubRow[] {
  return [...(ai ? [rows.ai] : []), rows.orders, rows.oil, rows.kit, rows.support, rows.faq];
}

/** The view a request opens: the AI step needs the assistant to be on, otherwise the card starts at its menu. */
export function hubStartView(requested: "menu" | "ai", ai: boolean): HubView {
  return requested === "ai" && ai ? "ai" : "menu";
}

/** Phone and e-mail links from the one source of the shop's contact details (src/lib/site.ts, src/content/about.ts). */
export function hubContacts(): { phone: { label: string; href: string }; email: { label: string; href: string } } {
  return {
    phone: { label: aboutContact.phone, href: `tel:${aboutContact.phoneHref}` },
    email: { label: contactEmail, href: `mailto:${contactEmail}` },
  };
}

export const hubHours = aboutContact.hours;

/** A same-site path ends the card (the page changes); tel:, mailto: and other sites keep it open. */
export function hubClosesOnLink(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("//");
}

/**
 * Where a Tab press must jump to keep focus in the card: the index of the control to focus, or null when the browser's own
 * move stays inside. `index` is the focused control's place among `count` tabbable controls (-1: focus is on the card itself).
 */
export function tabWrapTarget(count: number, index: number, shift: boolean): number | null {
  if (count === 0) return null;
  if (shift) return index <= 0 ? count - 1 : null;
  return index === -1 || index === count - 1 ? 0 : null;
}
