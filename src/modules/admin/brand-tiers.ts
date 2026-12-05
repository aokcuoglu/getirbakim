/**
 * A master brand's curated class for Bakım Robotu (db/product-matching.sql brand_tiers, #1681). The values are the
 * REPXPERT "Brand class" values the kit tiers rank by (src/modules/store/maintenance-kit.ts kitTiers). No zod here: the
 * brand dialog (a client component) imports this module; the form schema lives with the store (brand-tier-store.ts).
 */
export const brandTierValues = ["Budget", "Price/Performance", "Premium"] as const;
export type BrandTier = (typeof brandTierValues)[number];
export const brandTierLabels: Record<BrandTier, string> = { Budget: "Ekonomik", "Price/Performance": "Fiyat/Performans", Premium: "Premium" };
