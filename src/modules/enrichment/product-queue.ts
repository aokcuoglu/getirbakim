import type { Pool, PoolClient } from "pg";

/** Preserve all historical observations/checkpoints; retire only queued offers that no longer need a source visit. */
// Queued items whose product no longer needs a visit are skipped before a worker starts. A retry-partial item (marked
// in its checkpoint) is the one case that visits a product already holding partial data.
export async function reconcileProductQueue(pool: Pool | PoolClient, runId: string) {
  await pool.query(`UPDATE enrichment_run_items i SET product_id=s.product_id FROM product_sources s
    WHERE i.run_id=$1 AND s.supplier_item_id=i.supplier_item_id AND i.product_id IS NULL`, [runId]);
  const result = await pool.query(`WITH candidates AS MATERIALIZED (
    SELECT DISTINCT ON (product_id) product_id,status FROM enrichment_product_candidates
    WHERE coherent AND product_id IN(SELECT product_id FROM enrichment_run_items WHERE run_id=$1 AND status IN ('queued','collecting'))
    ORDER BY product_id,priority,present DESC,oem<>'' DESC,supplier_item_id=product_id DESC,supplier_item_id
   ), ranked AS (
    SELECT i.supplier_item_id,c.status AS product_status,c.product_id,
      row_number() OVER(PARTITION BY c.product_id ORDER BY i.status='collecting' DESC,
        i.stage<>'search' DESC,i.ordinal) AS position
    FROM enrichment_run_items i LEFT JOIN enrichment_current_sources ps ON ps.supplier_item_id=i.supplier_item_id AND ps.product_id=i.product_id
    LEFT JOIN candidates c ON c.product_id=ps.product_id
    WHERE i.run_id=$1 AND i.status IN ('queued','collecting')
   ) UPDATE enrichment_run_items i SET status='skipped',finished_at=now(),lease_token=NULL,lease_until=NULL,
    last_error='Source visit superseded by master product scope or existing product outcome'
   FROM ranked r WHERE i.run_id=$1 AND i.supplier_item_id=r.supplier_item_id AND i.status='queued'
    AND (r.product_id IS NULL OR r.position>1
     OR r.product_status<>CASE WHEN i.checkpoint ? 'retry' THEN 'partial' ELSE 'pending' END)
   RETURNING i.supplier_item_id`, [runId]);
  return result.rowCount ?? 0;
}

/** Candidate jobs of enqueueProductSources: products without a job (is_new) or whose code, brand or OEM changed (reset of a finished job). */
const CHANGED_CANDIDATES_SQL = `SELECT c.supplier_item_id,c.supplier_code,c.supplier_brand,c.oem,pj.supplier_item_id IS NULL AS is_new
      FROM enrichment_product_states c
      LEFT JOIN product_enrichment_jobs pj ON pj.supplier_item_id=c.supplier_item_id
      WHERE c.supplier_item_id IS NOT NULL
        AND (pj.supplier_item_id IS NULL OR pj.supplier_code IS DISTINCT FROM c.supplier_code
          OR pj.supplier_brand IS DISTINCT FROM c.supplier_brand OR pj.oem IS DISTINCT FROM c.oem)`;
/** Keeps a candidate only while it still equals the live supplier row (see the doc of enqueueProductSources). */
const LIVE_IDENTITY_SQL = `CROSS JOIN LATERAL (SELECT s.code,COALESCE(NULLIF(s.product_data->>'uk',''),supplier_item_brand(s.supplier,s.product_data),'') AS brand,
      COALESCE(s.product_data->>'oe','') AS oem FROM supplier_items s WHERE s.id=c.supplier_item_id OFFSET 0) s
    WHERE s.code=c.supplier_code AND s.brand=c.supplier_brand AND s.oem=c.oem`;

/** Read-only count of what enqueueProductSources would do now: jobs to insert and finished jobs to reset to pending.
 *  It does not run the states sync, so it reflects the last sync. */
export async function previewProductSources(pool: Pool | PoolClient) {
  const row = (await pool.query<{ inserted: number; reset: number }>(`WITH changed AS MATERIALIZED (${CHANGED_CANDIDATES_SQL})
    SELECT count(*) FILTER (WHERE c.is_new)::int AS inserted,count(*) FILTER (WHERE NOT c.is_new)::int AS reset
    FROM changed c ${LIVE_IDENTITY_SQL}`)).rows[0];
  return { inserted: row.inserted, reset: row.reset };
}

/**
 * Queues each product's representative supplier row, read from the materialized enrichment_product_states (#921/#923):
 * reading the catalog view took seconds. Only rows without a job or whose code, brand or OEM changed are candidates.
 * enrichment_product_states_sync() returns without syncing while another session holds its lock, so a states row may
 * carry an identity the supplier row no longer has (or a deleted supplier row): a candidate is written only while its
 * code, brand and OEM still equal the live supplier row (the expressions of enrichment_product_candidates), so a stale
 * row never resets a finished job or writes an old identity back; the next fill after a sync queues it.
 * The candidates are narrowed first, then each is looked up in supplier_items by primary key (the OFFSET 0 keeps the
 * lookup from being flattened into a hash join that scans every supplier row): the equalities inside an EXISTS dropped
 * the row estimate to 1 and planned a nested loop over the jobs.
 */
export async function enqueueProductSources(pool: Pool | PoolClient) {
  await pool.query("SELECT enrichment_product_states_sync()");
  return (await pool.query(`WITH changed AS MATERIALIZED (${CHANGED_CANDIDATES_SQL})
    INSERT INTO product_enrichment_jobs(supplier_item_id,supplier_code,supplier_brand,oem)
    SELECT c.supplier_item_id,c.supplier_code,c.supplier_brand,c.oem FROM changed c
    ${LIVE_IDENTITY_SQL}
    ON CONFLICT(supplier_item_id) DO UPDATE SET supplier_code=EXCLUDED.supplier_code,supplier_brand=EXCLUDED.supplier_brand,
      oem=EXCLUDED.oem,status='pending',last_error=NULL,updated_at=now()
    WHERE product_enrichment_jobs.supplier_code<>EXCLUDED.supplier_code
      OR product_enrichment_jobs.supplier_brand<>EXCLUDED.supplier_brand
      OR product_enrichment_jobs.oem<>EXCLUDED.oem`)).rowCount ?? 0;
}
