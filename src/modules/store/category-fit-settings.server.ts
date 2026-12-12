import "server-only";
import { db } from "@/lib/db";
import { staleCache } from "@/lib/stale-cache";
import { listingEpoch } from "./listing-epoch";
import { listsIndependent, type CategoryFitField, type CategoryFitSetting } from "./category-fit-settings";

/** The plain read (admin page, tests): no cache. */
export async function readCategoryFitSettings(): Promise<CategoryFitSetting[]> {
  return (await db.query<CategoryFitSetting>(`SELECT category_id AS "categoryId", vehicle_independent AS "vehicleIndependent",
    hide_unverified AS "hideUnverified" FROM storefront_category_fit_settings ORDER BY category_id`)).rows;
}

const cached = staleCache<CategoryFitSetting[]>(60_000, 1, { name: "category-fit-settings", epoch: listingEpoch, weigh: rows => 64 * rows.length });
/** The storefront's read: shared for a minute and reloaded at once by a listing epoch bump (#1905); last good value when the database fails. */
export const getCategoryFitSettings = () => cached("all", readCategoryFitSettings);

const columns: Record<CategoryFitField, string> = { vehicleIndependent: "vehicle_independent", hideUnverified: "hide_unverified" };

/** Sets one switch of a category, keeping the other; the row is created on first use. Whether the value changed (a missing row reads as off). */
export async function saveCategoryFitSetting({ categoryId, field, value }: { categoryId: number; field: CategoryFitField; value: boolean }, adminId: string): Promise<boolean> {
  const column = columns[field];
  const { rows } = await db.query<{ changed: boolean }>(`WITH before AS (SELECT ${column} AS value FROM storefront_category_fit_settings WHERE category_id=$1),
    saved AS (INSERT INTO storefront_category_fit_settings(category_id, ${column}, updated_by) VALUES($1,$2,$3)
     ON CONFLICT (category_id) DO UPDATE SET ${column}=EXCLUDED.${column}, updated_at=now(), updated_by=EXCLUDED.updated_by RETURNING 1)
    SELECT COALESCE((SELECT value FROM before), false) <> $2::boolean AS changed FROM saved`, [categoryId, value, adminId]);
  return rows[0]?.changed ?? false;
}

/** LISTING_INDEPENDENT_FITS=0 (read per call) turns the independent-products union off in the listings and in the status line (#1905). */
export const independentFitsEnabled = () => process.env.LISTING_INDEPENDENT_FITS !== "0";
/** Whether a garage-narrowed listing of the category (the whole tree without one) keeps vehicle-independent products. */
export const keepsIndependent = (settings: readonly CategoryFitSetting[], categories: readonly { id: number; path: readonly number[] }[], selectedId?: number) =>
  independentFitsEnabled() && listsIndependent(settings, categories, selectedId);
