import { z } from "zod";

/**
 * A master brand's curated class for Bakım Robotu (db/product-matching.sql brand_tiers, #1681). The values are the
 * REPXPERT "Brand class" values the kit tiers rank by (src/modules/store/maintenance-kit.ts kitTiers).
 */
export const brandTierValues = ["Budget", "Price/Performance", "Premium"] as const;
export type BrandTier = (typeof brandTierValues)[number];
export const brandTierLabels: Record<BrandTier, string> = { Budget: "Ekonomik", "Price/Performance": "Fiyat/Performans", Premium: "Premium" };

/** The "Marka sınıfı" form: an empty tier clears the brand's class. */
export const brandTierInput = z.object({ id: z.string().regex(/^\d{1,18}$/), tier: z.union([z.literal(""), z.enum(brandTierValues)]) });
