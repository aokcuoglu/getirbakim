import "server-only";
import type { Pool } from "pg";
import { z } from "zod";
import { brandTierValues, type BrandTier } from "./brand-tiers";

type Database = Pick<Pool, "query">;

/** The "Marka sınıfı" form: an empty tier clears the brand's class. */
export const brandTierInput = z.object({ id: z.string().regex(/^\d{1,18}$/), tier: z.union([z.literal(""), z.enum(brandTierValues)]) });

/**
 * Sets a master brand's curated class (db/product-matching.sql brand_tiers, #1681), or clears it with `null` (the row
 * goes; the brand falls back to its REPXPERT majority class). False when no such brand exists; nothing is written then.
 */
export async function setBrandTier(database: Database, brandId: string, tier: BrandTier | null, adminId: string): Promise<boolean> {
  if (tier === null) {
    if (!(await database.query("SELECT 1 FROM brands WHERE id=$1", [brandId])).rowCount) return false;
    await database.query("DELETE FROM brand_tiers WHERE brand_id=$1", [brandId]);
    return true;
  }
  const saved = await database.query(`INSERT INTO brand_tiers(brand_id,tier,updated_by) SELECT id,$2,$3 FROM brands WHERE id=$1
    ON CONFLICT (brand_id) DO UPDATE SET tier=EXCLUDED.tier,updated_by=EXCLUDED.updated_by,updated_at=now()`, [brandId, tier, adminId]);
  return saved.rowCount === 1;
}
