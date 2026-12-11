// Client-safe: why a product's campaign does or does not show a struck-through reference price (#1906, #1907). Pure; the
// loader is loadDiscountStatus (src/modules/store/price-discount.ts), the card is components/admin/product-discount-card.tsx.
import { campaignWindowText, shownReference } from "@/modules/store/discount-rule";
import type { DiscountRow, ListingDiscount } from "@/modules/store/price-discount";
import type { ProductPriceValues } from "./product-override-fields";

/** A campaign price without an end date: the store applies it but may not strike the old price through (the law requires both dates). */
export function missingCampaignEnd(values: Pick<ProductPriceValues, "sale_price_kurus" | "sale_until">): boolean {
  return values.sale_price_kurus !== null && !values.sale_until;
}

export type DiscountHidden = "not-started" | "ended" | "unlisted" | "not-below-regular" | "no-end-date" | "out-of-stock" | "price-at-reference"
  | "under-min-percent" | "short-history" | "unsampled-day" | "unpriced-day" | "raised-since-start" | "pending";

export type DiscountTone = "warning" | "info" | "neutral";
export const hiddenTone: Record<DiscountHidden, DiscountTone> = {
  "no-end-date": "warning", "not-started": "info", ended: "neutral", unlisted: "warning", "not-below-regular": "warning", "out-of-stock": "info",
  "price-at-reference": "warning", "under-min-percent": "warning", "short-history": "warning", "unsampled-day": "warning", "unpriced-day": "warning",
  "raised-since-start": "warning", pending: "info",
};

/** The reason's text; `reference` and `coveredSince` fill the placeholders of "under-min-percent" and "short-history". */
export function hiddenText(reason: DiscountHidden, { reference, coveredSince }: { reference?: string; coveredSince?: string | null } = {}): string {
  switch (reason) {
    case "no-end-date": return "Kampanyanın bitiş tarihi yok. Üstü çizili fiyat yasa gereği başlangıç ve bitiş tarihiyle birlikte gösterilir; bitiş tarihi girin.";
    case "not-started": return "Kampanya henüz başlamadı; indirim başladığı gün değerlendirilir.";
    case "ended": return "Kampanya sona erdi.";
    case "unlisted": return "Ürün şu anda fiyatlı olarak satışta değil (gizli ya da tedarikçi verisi eksik).";
    case "not-below-regular": return "Kampanya fiyatı normal fiyatın altında değil; kampanya uygulanmıyor.";
    case "out-of-stock": return "Ürün stokta yok; stok gelince gösterilir.";
    case "price-at-reference": return "Kampanya fiyatı, önceki 10 günün en düşük fiyatından düşük değil.";
    case "under-min-percent": return `İndirim %5'in altında${reference ? ` (referans ${reference})` : ""}.`;
    case "short-history": return `Fiyat geçmişi kampanyadan önceki 10 günü kapsamıyor${coveredSince ? ` (kayıt ${coveredSince} tarihinde başladı)` : ""}.`;
    case "unsampled-day": return "Önceki 10 günün en az birinde fiyat kaydı alınmadı.";
    case "unpriced-day": return "Ürün önceki 10 günün en az birinde fiyatsızdı.";
    case "raised-since-start": return "Kampanya başladıktan sonra fiyat referansa ulaştı ya da aştı.";
    case "pending": return "Koşullar sağlanıyor; indirim en geç bir saat içinde açılır.";
  }
}

export const closeReasonLabels: Record<NonNullable<DiscountRow["closeReason"]>, string> = {
  price: "Fiyat referansa ulaştı", campaign: "Kampanya bitti ya da değişti", unlisted: "Satıştan kalktı",
};

export type DiscountDisplay =
  | { state: "none" }
  | { state: "shown"; referenceKurus: number; since: string; until: Date; windowText: string }
  | { state: "hidden"; reasons: DiscountHidden[]; referenceKurus?: number; coveredSince?: string | null };

/**
 * What the store does with the product's campaign for one listing. `campaign` is the stored override (campaign times are Istanbul
 * wall clock text), `now` is the same clock as such text, `at` the same moment as a Date; `listing` is null when the campaign runs
 * but no listing was found. Reasons are in the order an admin acts on them.
 */
export function discountDisplay({ campaign, now, listing, at }: {
  campaign: Pick<ProductPriceValues, "sale_price_kurus" | "sale_from" | "sale_until"> | null; now: string; listing: ListingDiscount | null; at: Date;
}): DiscountDisplay {
  if (!campaign || campaign.sale_price_kurus === null) return { state: "none" };
  if (campaign.sale_from && campaign.sale_from > now) return { state: "hidden", reasons: ["not-started"] };
  if (campaign.sale_until && campaign.sale_until <= now) return { state: "hidden", reasons: ["ended"] };
  if (!listing || !listing.listed) return { state: "hidden", reasons: ["unlisted"] };
  if (!listing.onSale) return { state: "hidden", reasons: ["not-below-regular"] };
  const noEnd: DiscountHidden[] = missingCampaignEnd(campaign) ? ["no-end-date"] : [];
  if (listing.open) {
    const row = listing.open;
    const reference = listing.shown && shownReference({ ...listing.shown, discount: { referenceKurus: row.referenceKurus, since: row.since } }, { now: at });
    if (reference) return { state: "shown", ...reference, windowText: campaignWindowText(reference.since, reference.until) };
    const reasons: DiscountHidden[] = [...noEnd];
    if (listing.price !== null && listing.price >= row.referenceKurus) reasons.push("price-at-reference");
    if (listing.shown && !listing.shown.available) reasons.push("out-of-stock");
    return { state: "hidden", reasons: reasons.length ? reasons : ["unlisted"], referenceKurus: row.referenceKurus };
  }
  const verdict = listing.verdict;
  const reasons: DiscountHidden[] = [...noEnd];
  if (!verdict || verdict.ok) reasons.push("pending");
  else reasons.push(verdict.reason === "no-discount" ? "price-at-reference" : verdict.reason);
  return { state: "hidden", reasons, ...verdict && { referenceKurus: verdict.referenceKurus }, ...verdict && !verdict.ok && { coveredSince: verdict.coveredSince } };
}
