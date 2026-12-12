"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/modules/auth/session";
import { saveCategoryFitSetting } from "@/modules/store/category-fit-settings.server";
import { loadStoreCategories } from "@/modules/store/categories";
import { invalidateListings } from "@/modules/store/listing-epoch";

const input = z.object({
  categoryId: z.number().int().positive(),
  field: z.enum(["vehicleIndependent", "hideUnverified"]),
  value: z.boolean(),
});

/** Sets one fit switch of a store category (#1875); the independent switch bumps the listing epoch, the other waits for the settings' one-minute cache. */
export async function setCategoryFitSetting(raw: z.input<typeof input>): Promise<{ ok: boolean }> {
  const admin = await requireAdmin();
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false };
  const known = (await loadStoreCategories()).some(category => category.id === parsed.data.categoryId);
  if (!known) return { ok: false };
  const changed = await saveCategoryFitSetting(parsed.data, admin.id);
  // The independent switch changes what garage listings show: every process reloads the settings and the listings that read them (#1905).
  if (changed && parsed.data.field === "vehicleIndependent") await invalidateListings();
  revalidatePath("/yonetim/uyumluluk-kapsami");
  return { ok: true };
}
