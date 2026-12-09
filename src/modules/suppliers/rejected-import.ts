import type { Pool } from "pg";
import { BasbugImportError, importBasbug } from "./basbug-import";
import { DinamikImportError, importDinamik, type DinamikFetch } from "./dinamik-import";
import { importSeta, SetaImportError } from "./seta-import";
import { SupplierApprovalError, type SyncStats } from "./sync";

export type AppliedRejectedImport =
  | { ok: true; already?: false; id: string; products: number; stats: SyncStats; supplier: "basbug" | "dinamik" | "seta" }
  | { ok: true; already: true }
  | { ok: false; code: string };

/**
 * Applies an admin's approval of a rejected full run (#1766). A rejected run keeps no rows (the importers ROLLBACK), so
 * the approval is honoured by one fresh fetch through the normal import path, judged against the approved run's
 * quality. This is the only caller that passes `approval` to an importer.
 */
export async function applyRejectedImport(pool: Pool, input: { importId: string; accountId: string },
  deps: { dinamikFetch?: DinamikFetch } = {}): Promise<AppliedRejectedImport> {
  const run = (await pool.query<{ supplier: "basbug" | "dinamik" | "seta" | "manual"; company: string; list_group: string; warehouse: string }>(
    "SELECT supplier,company,list_group,warehouse FROM supplier_imports WHERE id=$1", [input.importId])).rows[0];
  if (!run || run.supplier === "manual") return { ok: false, code: "missing" };
  const approval = { importId: input.importId, accountId: input.accountId };
  try {
    if (run.supplier === "dinamik") {
      const result = await importDinamik(pool, { brand: run.list_group, approval }, deps.dinamikFetch);
      return { ok: true, id: result.id, products: result.uniqueProducts, stats: result.stats, supplier: "dinamik" };
    }
    if (run.supplier === "basbug") {
      const result = await importBasbug(pool, { group: run.list_group, warehouse: "MRK", company: run.company, mode: "full", approval });
      return { ok: true, id: result.id, products: result.uniqueProducts, stats: result.stats, supplier: "basbug" };
    }
    const result = await importSeta(pool, { mode: "full", approval });
    return { ok: true, id: result.id, products: result.uniqueProducts, stats: result.stats, supplier: "seta" };
  } catch (cause) {
    if (cause instanceof SupplierApprovalError) return cause.code === "applied" ? { ok: true, already: true } : { ok: false, code: cause.code };
    // Dinamik answers 401/403 to hosts outside its IP allow-list; same mapping as refreshSupplierScope.
    if (cause instanceof DinamikImportError && cause.reason === "upstream" && /HTTP 40[13]\b/.test(cause.message)) return { ok: false, code: "forbidden" };
    const known = cause instanceof BasbugImportError || cause instanceof DinamikImportError || cause instanceof SetaImportError;
    return { ok: false, code: known ? cause.reason : "upstream" };
  }
}
