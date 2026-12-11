import { db } from "@/lib/db";
import { requireAdmin } from "@/modules/auth/session";
import { loadDiscountStatus } from "@/modules/store/price-discount";

/** The lawful-discount state of a product for its admin price tab (#1907); read-only. */
export async function getProductDiscountStatus(productId: string, at: Date) {
  await requireAdmin();
  return loadDiscountStatus(db, productId, at);
}
