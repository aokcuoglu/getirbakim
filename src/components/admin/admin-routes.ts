import { BadgePercent, Building2, LayoutDashboard, Layers3, Package, PlugZap, ReceiptText, type LucideIcon } from "lucide-react";

export type AdminNavStatus = {
  orders: number; services: number; enrichment: number; brands: number;
  /** Restock requests whose product can be ordered again ("Bildirilecek", #475). */
  restock: number;
  /** Verified-purchase reviews waiting for moderation (#1716). */
  reviews: number;
  basbug: "success" | "warning" | "danger" | "neutral";
  dinamik: "success" | "warning" | "danger" | "neutral";
  seta: "success" | "warning" | "danger" | "neutral";
};
type CountKey = keyof Pick<AdminNavStatus, "orders" | "services" | "enrichment" | "brands" | "restock" | "reviews">;
type DotKey = "basbug" | "dinamik" | "seta";

/** One page of a section: a tab of the section's tab bar. */
export type AdminTab = { href: string; label: string; count?: CountKey; dot?: DotKey; exact?: boolean };
/** A sidebar entry (#1826): one job of the workspace, its pages as tabs. The first tab is where the entry leads. */
export type AdminSection = { label: string; icon: LucideIcon; tabs: AdminTab[] };

/**
 * The one list of /yonetim pages (#1825): seven sections in the sidebar, each section's pages in its tab bar; the header
 * breadcrumb takes its labels from it. URLs did not change with the regrouping.
 */
export const adminNav: AdminSection[] = [
  { label: "Genel bakış", icon: LayoutDashboard, tabs: [{ href: "/yonetim", label: "Genel bakış", exact: true }] },
  { label: "Siparişler", icon: ReceiptText, tabs: [
    { href: "/yonetim/siparisler", label: "Siparişler", count: "orders" },
    { href: "/yonetim/sepetler", label: "Sepetler" },
    { href: "/yonetim/stok-bildirimleri", label: "Stok bildirimleri", count: "restock" },
    { href: "/yonetim/degerlendirmeler", label: "Değerlendirmeler", count: "reviews" },
  ] },
  { label: "Müşteriler", icon: Building2, tabs: [
    { href: "/yonetim/servisler", label: "Servisler", count: "services" },
    { href: "/yonetim/partnerler", label: "Partnerler", exact: true },
    { href: "/yonetim/partnerler/musteriler", label: "Partner müşterileri" },
  ] },
  { label: "Ürünler", icon: Package, tabs: [
    { href: "/yonetim/urunler", label: "Ürünler" },
    { href: "/yonetim/urun-eslestirme", label: "Eşleştirme", count: "brands" },
  ] },
  { label: "Katalog verisi", icon: Layers3, tabs: [
    { href: "/yonetim/urun-verileri", label: "Zenginleştirme", count: "enrichment" },
    { href: "/yonetim/ortak-gorseller", label: "Ortak görseller" },
    { href: "/yonetim/yag-verileri", label: "Yağ verileri" },
    { href: "/yonetim/uyumluluk-kapsami", label: "Uyumluluk kapsamı" },
    { href: "/yonetim/arama", label: "Arama" },
  ] },
  { label: "Tedarikçiler", icon: PlugZap, tabs: [
    { href: "/yonetim/tedarikciler", label: "Durum", exact: true },
    { href: "/yonetim/tedarikciler/basbug", label: "Başbuğ", dot: "basbug" },
    { href: "/yonetim/tedarikciler/dinamik", label: "Dinamik", dot: "dinamik" },
    { href: "/yonetim/tedarikciler/seta", label: "SETA", dot: "seta" },
    { href: "/yonetim/tedarikciler/manuel", label: "Manuel" },
  ] },
  { label: "Ayarlar", icon: BadgePercent, tabs: [{ href: "/yonetim/fiyatlandirma", label: "Fiyatlandırma" }] },
];

/** Whether a tab is the current page: its own address, or a page below it unless `exact`. */
export const isAdminTabActive = (tab: AdminTab, pathname: string) =>
  pathname === tab.href || (!tab.exact && pathname.startsWith(`${tab.href}/`));

/** The section the page belongs to: the one with the longest matching tab, so /partnerler/musteriler stays in Müşteriler. */
export function adminSectionOf(pathname: string): AdminSection | undefined {
  let best: { section: AdminSection; length: number } | undefined;
  for (const section of adminNav) for (const tab of section.tabs) {
    const hit = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
    if (hit && tab.href.length > (best?.length ?? 0)) best = { section, length: tab.href.length };
  }
  return best?.section;
}

/** The sidebar badge of a section: its tabs' pending counts summed. */
export const sectionCount = (section: AdminSection, status: AdminNavStatus) =>
  section.tabs.reduce((sum, tab) => sum + (tab.count ? status[tab.count] : 0), 0);

const toneRank = { neutral: 0, success: 1, warning: 2, danger: 3 } as const;
/** The worst supplier dot of a section, or null when it has none. */
export function sectionTone(section: AdminSection, status: AdminNavStatus): AdminNavStatus["basbug"] | null {
  const tones = section.tabs.flatMap(tab => tab.dot ? [status[tab.dot]] : []);
  return tones.length ? tones.reduce((worst, tone) => toneRank[tone] > toneRank[worst] ? tone : worst) : null;
}

const labels = new Map(adminNav.flatMap(section => section.tabs).map(tab => [tab.href, tab.label]));
// The supplier overview's tab is "Durum"; in the trail it names the section.
labels.set("/yonetim/tedarikciler", "Tedarikçiler");

/** Breadcrumb trail for the route segments below /yonetim (as useSelectedLayoutSegments reports them). */
export function adminBreadcrumb(segments: string[]): { label: string; href?: string }[] {
  if (!segments.length) return [{ label: "Genel bakış" }];
  const trail: { label: string; href?: string }[] = [{ label: "Yönetim", href: "/yonetim" }];
  let href = "/yonetim", matched = 0;
  for (const segment of segments.slice(0, 2)) {
    href += `/${segment}`;
    const label = labels.get(href);
    if (!label) break;
    trail.push({ label, href });
    matched += 1;
  }
  // Only product detail pages carry a generic leaf: urunler/<id> and tedarikciler/<supplier>/urun/<id>.
  const detail = (segments[0] === "urunler" && segments.length === 2 && matched === 1)
    || (segments[0] === "tedarikciler" && segments.length === 4 && segments[2] === "urun" && matched === 2);
  if (detail) trail.push({ label: "Ürün ayrıntısı" });
  delete trail[trail.length - 1].href;
  return trail;
}
