import type { StatusTone } from "@/modules/suppliers/run-status";
import type { StoreCategory } from "@/modules/store/category-tree";

/** One category's listed products and how many have a vehicle fit; ids -1 (no category) and 0 (any category) are the summary rows. */
export type CoverageRow = { categoryId: number; products: number; engine: number; descriptionOnly: number };
export type FitmentCoverage = { computedAt: string; rows: CoverageRow[] };

export const uncategorisedId = -1;
export const categorisedId = 0;
/** A coverage of at least `success` is high, of at least `warning` medium, below that low (owner decision, #1874). */
export const coverageBands = { success: 80, warning: 50 } as const;

/** Share (0-100) of the listed products with an engine-level or description fit; 0 for no products. */
export const coverageShare = (row: Pick<CoverageRow, "products" | "engine" | "descriptionOnly">) =>
  row.products ? (row.engine + row.descriptionOnly) / row.products * 100 : 0;

export const coverageTone = (share: number, products: number): StatusTone =>
  !products ? "neutral" : share >= coverageBands.success ? "success" : share >= coverageBands.warning ? "warning" : "error";

export const coverageLabel = (tone: StatusTone) =>
  tone === "success" ? "Yüksek" : tone === "warning" ? "Orta" : tone === "error" ? "Düşük" : "Ürün yok";

export type CoverageTableRow = CoverageRow & { name: string; slug: string | null; parent: string | null; depth: number; path: number[] };

/**
 * The table's rows: "Kategorisiz" first, then the store's categories in tree order (siblings by position), each with its
 * parent's name and depth. Counted ids the store does not show are dropped, and so are categories without a listed product.
 */
export function coverageTableRows(rows: readonly CoverageRow[], categories: readonly StoreCategory[]): CoverageTableRow[] {
  const byId = new Map(rows.map(row => [row.categoryId, row]));
  const names = new Map(categories.map(category => [category.id, category.name]));
  const children = new Map<number | null, StoreCategory[]>();
  for (const category of categories) {
    const parent = category.parentId !== null && names.has(category.parentId) ? category.parentId : null;
    children.set(parent, [...children.get(parent) ?? [], category]);
  }
  const ordered: CoverageTableRow[] = [];
  const walk = (parent: number | null, depth: number) => {
    for (const category of [...children.get(parent) ?? []].sort((a, b) => a.position - b.position || a.id - b.id)) {
      const row = byId.get(category.id);
      if (row) ordered.push({ ...row, name: category.name, slug: category.slug, parent: parent === null ? null : names.get(parent) ?? null, depth, path: category.path });
      walk(category.id, depth + 1);
    }
  };
  walk(null, 0);
  const none = byId.get(uncategorisedId);
  return none ? [{ ...none, name: "Kategorisiz", slug: null, parent: null, depth: 0, path: [] }, ...ordered] : ordered;
}

export function coverageSummary(rows: readonly CoverageRow[]) {
  const none = rows.find(row => row.categoryId === uncategorisedId);
  const some = rows.find(row => row.categoryId === categorisedId);
  const listed = (none?.products ?? 0) + (some?.products ?? 0);
  const engine = (none?.engine ?? 0) + (some?.engine ?? 0);
  const descriptionOnly = (none?.descriptionOnly ?? 0) + (some?.descriptionOnly ?? 0);
  return { listed, engine, descriptionOnly, uncategorised: none?.products ?? 0 };
}
