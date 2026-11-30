import { isDeepStrictEqual } from "node:util";
import type { Pool, PoolClient } from "pg";
import { enrichmentDataSchema } from "./enrichment-contract";
import { FITMENT_MATCHER_VERSION, type FitmentMatch, type SourceVehicle } from "./fitment-matcher";
import { loadFitmentMatcher, lockFitmentSync, matchPayloadVehicles, writeProductFitments, type FitmentMatcher } from "./fitment-sync";

// Bounded rebuild of product_vehicle_fitments (#1523): keyset batches capped by stored (compressed) payload bytes, one short
// transaction (and one advisory-lock hold) per batch, and a write only for products whose matches actually change.

export const NIL_UUID = "00000000-0000-0000-0000-000000000000";
const vehiclesSchema = enrichmentDataSchema.shape.vehicles;

export type BatchKey = { id: string; bytes: number };
/** The longest prefix whose cumulative bytes stay within maxBytes; always at least one key (a single huge payload still runs alone). */
export function takeBatch(keys: BatchKey[], maxBytes: number): BatchKey[] {
  let total = 0, count = 0;
  for (const key of keys) {
    if (count > 0 && total + key.bytes > maxBytes) break;
    total += key.bytes; count++;
  }
  return keys.slice(0, count);
}

/** One stored row as read by the batch query: [source_index, vehicle_type_id, match_status, candidate_type_ids, matcher_version, source_vehicle unchanged]. */
export type StoredFitment = [number, number | null, string, number[], string, boolean];
const sortedCopy = (ids: number[]) => [...ids].sort((a, b) => a - b);
/**
 * Compares the stored rows with what the matcher derives now: "differs" on a count, type, status, candidate set or matcher version
 * difference; "source-unknown" when everything matches but the stored source_vehicle is not byte-equal to the raw payload (the caller
 * then compares it with the parsed vehicle); otherwise "same". Candidates compare as sets: the matcher reads the catalogue
 * without ORDER BY, so their order follows heap order and nothing reads it.
 */
export function fitmentsDiffer(stored: StoredFitment[], matches: FitmentMatch[]): "same" | "differs" | "source-unknown" {
  if (stored.length !== matches.length) return "differs";
  let sourceUnknown = false;
  for (let i = 0; i < matches.length; i++) {
    const [index, typeId, status, candidates, version, sourceSame] = stored[i], match = matches[i];
    if (index !== match.sourceIndex || typeId !== match.typeId || status !== match.status || version !== FITMENT_MATCHER_VERSION
      || !isDeepStrictEqual(sortedCopy(candidates), sortedCopy(match.candidateTypeIds))) return "differs";
    if (!sourceSame) sourceUnknown = true;
  }
  return sourceUnknown ? "source-unknown" : "same";
}

/** The default name Postgres gave the supplier_item_id -> product_enrichments FK (db/product-fitments.sql leaves it unnamed). */
export const ENRICHMENT_FK = "product_vehicle_fitments_supplier_item_id_fkey";
/** A foreign-key violation on the enrichment FK only: the product vanished. The vehicle_types FK (also 23503) is a real error. */
export function isVanishedProduct(error: unknown) {
  const { code, constraint } = error as { code?: string; constraint?: string };
  return code === "23503" && constraint === ENRICHMENT_FK;
}

export type BoundedRebuildProgress = { batch: number; lastId: string; scanned: number; changed: number; invalid: number; rssMb: number; elapsedMs: number };
export type BoundedRebuildOptions = {
  dryRun?: boolean; after?: string; pageSize?: number; batchBytes?: number; onProgress?: (progress: BoundedRebuildProgress) => void | Promise<void>;
};
export type BoundedRebuildResult = {
  mode: "bounded"; dryRun: boolean; scanned: number; changed: number; unchanged: number; invalid: string[]; invalidCount: number; vanished: number;
  counts: Partial<Record<FitmentMatch["status"], number>>; lastId: string; batches: number; sourceFallbacks: number; peakRssMb: number; revision: string;
};

type BatchRow = { id: string; vehicles: unknown; stored: StoredFitment[] };
const mb = (bytes: number) => Math.round(bytes / 1048576);

async function processBatch(client: PoolClient, ids: string[], matcher: FitmentMatcher, write: boolean) {
  // The vehicles are extracted once per product in a subquery fenced by OFFSET 0: comparing against e.payload->'vehicles' per
  // stored row would detoast and decompress the whole payload for every fitment row (~10x slower, measured).
  const rows = (await client.query<BatchRow>(`SELECT e.id::text AS id, e.vehicles, COALESCE(f.stored,'[]'::jsonb) AS stored
    FROM (SELECT supplier_item_id AS id, payload->'vehicles' AS vehicles FROM product_enrichments WHERE supplier_item_id=ANY($1::uuid[]) OFFSET 0) e
    LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_array(f.source_index,f.vehicle_type_id,f.match_status,to_jsonb(f.candidate_type_ids),f.matcher_version,
        f.source_vehicle = e.vehicles->f.source_index) ORDER BY f.source_index) AS stored
      FROM product_vehicle_fitments f WHERE f.supplier_item_id=e.id) f ON true
    ORDER BY e.id`, [ids])).rows;
  const batch = { scanned: 0, changed: 0, invalid: [] as string[], vanished: 0, fallbacks: 0, counts: {} as BoundedRebuildResult["counts"] };
  for (const row of rows) {
    // A missing key reads as SQL NULL (null here), which the schema rejects: that product is invalid, not empty.
    const parsed = vehiclesSchema.safeParse(row.vehicles);
    if (!parsed.success) { batch.invalid.push(row.id); continue; }
    const vehicles: SourceVehicle[] = parsed.data;
    const matches = matchPayloadVehicles(vehicles, matcher);
    batch.scanned++;
    for (const match of matches) batch.counts[match.status] = (batch.counts[match.status] || 0) + 1;
    let verdict = fitmentsDiffer(row.stored, matches);
    if (verdict === "source-unknown") {
      // The schema strips unknown payload keys, so a stored copy can differ from the raw payload while equal to the parsed vehicle.
      batch.fallbacks++;
      const sources = (await client.query<{ source_vehicle: unknown }>(
        "SELECT source_vehicle FROM product_vehicle_fitments WHERE supplier_item_id=$1 ORDER BY source_index", [row.id])).rows;
      verdict = sources.every((source, i) => isDeepStrictEqual(source.source_vehicle, vehicles[i])) ? "same" : "differs";
    }
    if (verdict === "same") continue;
    if (write) {
      // The enrichment may be deleted (tombstoned) after the batch read; the enrichment FK then refuses the insert (23503). Skip that product only.
      await client.query("SAVEPOINT product_write");
      try { await writeProductFitments(client, row.id, matches); }
      catch (error) {
        if (!isVanishedProduct(error)) throw error;
        await client.query("ROLLBACK TO SAVEPOINT product_write");
        batch.vanished++;
        continue;
      }
      await client.query("RELEASE SAVEPOINT product_write");
    }
    batch.changed++;
  }
  return batch;
}

export async function rebuildFitmentsBounded(pool: Pool, options: BoundedRebuildOptions = {}): Promise<BoundedRebuildResult> {
  const { dryRun = false, pageSize = 500, batchBytes = 4 * 1048576, onProgress } = options;
  const started = Date.now();
  let lastId = options.after ?? NIL_UUID, revision: string | undefined, matcher: FitmentMatcher | undefined, peak = process.memoryUsage().rss;
  const result: BoundedRebuildResult = { mode: "bounded", dryRun, scanned: 0, changed: 0, unchanged: 0, invalid: [], invalidCount: 0, vanished: 0, counts: {},
    lastId, batches: 0, sourceFallbacks: 0, peakRssMb: 0, revision: "" };
  try {
    for (;;) {
      const client = await pool.connect();
      let done = false;
      try {
        await client.query(dryRun ? "BEGIN READ ONLY" : "BEGIN");
        if (!dryRun) await lockFitmentSync(client);
        const current = String((await client.query("SELECT revision FROM vehicle_catalog_revision WHERE id=true")).rows[0].revision);
        if (revision !== undefined && current !== revision) throw new Error("vehicle catalog changed during the run; re-run from the start");
        if (!matcher) { matcher = await loadFitmentMatcher(client); revision = current; }
        const page = (await client.query<{ id: string; bytes: number }>(
          `SELECT supplier_item_id::text AS id, pg_column_size(payload) AS bytes FROM product_enrichments WHERE supplier_item_id>$1 ORDER BY supplier_item_id LIMIT $2`,
          [lastId, pageSize])).rows;
        const keys = takeBatch(page, batchBytes);
        if (!keys.length) done = true;
        else {
          const batch = await processBatch(client, keys.map(key => key.id), matcher, !dryRun);
          result.scanned += batch.scanned; result.changed += batch.changed; result.unchanged += batch.scanned - batch.changed - batch.vanished;
          result.invalidCount += batch.invalid.length; result.sourceFallbacks += batch.fallbacks; result.vanished += batch.vanished;
          for (const id of batch.invalid) if (result.invalid.length < 20) result.invalid.push(id);
          for (const [status, n] of Object.entries(batch.counts) as [FitmentMatch["status"], number][]) result.counts[status] = (result.counts[status] || 0) + n;
        }
        await client.query("COMMIT");
        if (!done) { lastId = keys[keys.length - 1].id; result.batches++; }
      } catch (error) { await client.query("ROLLBACK"); throw error; }
      finally { client.release(); }
      if (done) break;
      const rss = process.memoryUsage().rss;
      peak = Math.max(peak, rss);
      await onProgress?.({ batch: result.batches, lastId, scanned: result.scanned, changed: result.changed, invalid: result.invalidCount, rssMb: mb(rss), elapsedMs: Date.now() - started });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message} (last committed id: ${lastId}, catalog revision: ${revision ?? "unknown"})`, { cause: error });
  }
  return { ...result, lastId, peakRssMb: mb(peak), revision: revision ?? "" };
}
