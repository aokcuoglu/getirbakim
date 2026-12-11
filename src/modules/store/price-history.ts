import type { Pool, PoolClient } from "pg";

// Daily lowest selling price of every priced catalog row (#1871), stored as change points (db/price-history.sql).
// No server-only import: scripts/record-price-history.ts runs this on the AWS operations task without react-server.

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

/** The Istanbul calendar day of `at` as YYYY-MM-DD. */
export function istanbulDay(at: Date): string {
  return dayFormat.format(at);
}

export type RecordResult = { priced: number; written: number; closed: number; skipped: string[] };

/** A full run that would close an implausible share of the catalog (a stale supplier feed, a broken view). */
export class PriceHistoryGuardError extends Error {}

/**
 * Samples commerce_catalog's priced rows (only `itemIds` when given) and writes the change points in one transaction.
 * A row stores the day's lowest price (including the price it entered the day with) and the last price seen:
 * - a row without history, or whose last price or product differs, gets a row for today;
 * - a row whose latest row is today keeps the lowest price seen today and the last one;
 * - a row that is no longer priced gets today's row closed (last price NULL).
 * Rows whose latest day is after `at`'s day are left alone. A full run refuses (PriceHistoryGuardError) when nothing is
 * priced, and skips closing a supplier whose rows would drop by over 20% and by more than `guardFloor` rows (default 50;
 * reported in `skipped`). `force: true` lifts both guards, `force: [suppliers]` closes just those suppliers.
 * `dryRun` returns the same counts and rolls back.
 */
export async function recordPriceHistory(client: PoolClient, options: { at?: Date; itemIds?: string[]; dryRun?: boolean; force?: boolean | string[]; guardFloor?: number } = {}): Promise<RecordResult> {
  const day = istanbulDay(options.at ?? new Date());
  const ids = options.itemIds ?? null;
  await client.query("BEGIN");
  try {
    await client.query(`SET LOCAL statement_timeout='${ids ? "5s" : "120s"}'`);
    const sample = await client.query(`CREATE TEMP TABLE ph_sample ON COMMIT DROP AS
      SELECT id AS item_id,price_kurus,supplier FROM commerce_catalog WHERE price_kurus IS NOT NULL AND ($1::uuid[] IS NULL OR id=ANY($1))`, [ids]);
    await client.query(`CREATE TEMP TABLE ph_latest ON COMMIT DROP AS
      SELECT DISTINCT ON (item_id) item_id,day,min_price_kurus,last_price_kurus,product_id FROM commerce_price_history
      WHERE $1::uuid[] IS NULL OR item_id=ANY($1) ORDER BY item_id,day DESC`, [ids]);
    await client.query(`CREATE TEMP TABLE ph_close ON COMMIT DROP AS
      SELECT l.item_id,l.day,l.min_price_kurus,l.last_price_kurus,l.product_id,COALESCE(si.supplier,sp.supplier,'') AS supplier
      FROM ph_latest l LEFT JOIN supplier_items si ON si.id=l.item_id LEFT JOIN store_products sp ON sp.id=l.item_id
      WHERE l.day<=$1::date AND l.last_price_kurus IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ph_sample s WHERE s.item_id=l.item_id)`, [day]);
    let skipped: string[] = [];
    const forced = Array.isArray(options.force) ? options.force : [];
    if (!ids && options.force !== true) {
      if (!sample.rowCount) throw new PriceHistoryGuardError("The catalog has no priced rows; refusing to close every item (use --force)");
      // Rows deleted from their supplier table (supplier '') are not an outage symptom and always close.
      skipped = (await client.query<{ supplier: string }>(`WITH c AS (SELECT supplier,count(*)::int AS n FROM ph_close WHERE supplier<>'' GROUP BY 1),
        s AS (SELECT supplier,count(*)::int AS n FROM ph_sample GROUP BY 1)
        SELECT c.supplier FROM c LEFT JOIN s USING (supplier) WHERE c.n*5>c.n+COALESCE(s.n,0) AND c.n>$1 AND NOT c.supplier=ANY($2) ORDER BY 1`, [options.guardFloor ?? 50, forced])).rows.map(row => row.supplier);
      if (skipped.length) await client.query("DELETE FROM ph_close WHERE supplier=ANY($1)", [skipped]);
    }
    const written = await client.query(`INSERT INTO commerce_price_history AS h(item_id,day,min_price_kurus,last_price_kurus,product_id)
      SELECT s.item_id,$1::date,CASE WHEN l.day<$1::date THEN LEAST(l.last_price_kurus,s.price_kurus) ELSE s.price_kurus END,s.price_kurus,ps.product_id
      FROM ph_sample s LEFT JOIN ph_latest l ON l.item_id=s.item_id LEFT JOIN product_sources ps ON ps.supplier_item_id=s.item_id
      WHERE l.item_id IS NULL
        OR (l.day<=$1::date AND (s.price_kurus IS DISTINCT FROM l.last_price_kurus OR ps.product_id IS DISTINCT FROM l.product_id
          OR (l.day=$1::date AND s.price_kurus<l.min_price_kurus)))
      ORDER BY s.item_id
      ON CONFLICT (item_id,day) DO UPDATE SET min_price_kurus=LEAST(h.min_price_kurus,excluded.min_price_kurus),
        last_price_kurus=excluded.last_price_kurus,product_id=excluded.product_id`, [day]);
    const closed = await client.query(`INSERT INTO commerce_price_history AS h(item_id,day,min_price_kurus,last_price_kurus,product_id)
      SELECT c.item_id,$1::date,CASE WHEN c.day=$1::date THEN c.min_price_kurus ELSE c.last_price_kurus END,NULL,c.product_id
      FROM ph_close c ORDER BY c.item_id
      ON CONFLICT (item_id,day) DO UPDATE SET last_price_kurus=NULL`, [day]);
    await client.query(options.dryRun ? "ROLLBACK" : "COMMIT");
    return { priced: sample.rowCount ?? 0, written: written.rowCount ?? 0, closed: closed.rowCount ?? 0, skipped };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/**
 * Drops history older than `keepDays` before `at`'s day. Each item keeps the row that was current at the cutoff (the
 * anchor), so a series still starts with a price; an item whose only row left is an old closing row, and runs older
 * than the cutoff, go. Returns the number of history rows removed.
 */
export async function prunePriceHistory(client: PoolClient, options: { at?: Date; keepDays?: number } = {}): Promise<number> {
  const cutoff = istanbulDay(new Date((options.at ?? new Date()).getTime() - (options.keepDays ?? 45) * 86_400_000));
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL statement_timeout='300s'");
    const superseded = await client.query(`DELETE FROM commerce_price_history h WHERE h.day<$1::date
      AND EXISTS (SELECT 1 FROM commerce_price_history n WHERE n.item_id=h.item_id AND n.day>h.day AND n.day<=$1::date)`, [cutoff]);
    const markers = await client.query(`DELETE FROM commerce_price_history h WHERE h.last_price_kurus IS NULL AND h.day<$1::date
      AND NOT EXISTS (SELECT 1 FROM commerce_price_history n WHERE n.item_id=h.item_id AND n.day>h.day)`, [cutoff]);
    await client.query("DELETE FROM commerce_price_history_runs WHERE day<$1::date", [cutoff]);
    await client.query("COMMIT");
    return (superseded.rowCount ?? 0) + (markers.rowCount ?? 0);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

export type PriceHistory = {
  /**
   * One entry per day, oldest first: the lowest price of the day, null when the offers had no price (never recorded, or
   * closed on an earlier day). A day an offer closed on shows the price it had before.
   */
  series: { day: string; minPriceKurus: number | null }[];
  /** First day the recorder ran: earlier days are unknown, not "unchanged". */
  coveredSince: string | null;
  /** Days of the window without a recorder run: their prices are unknown. */
  unsampledDays: string[];
};

/**
 * The lowest recorded price per day over the last `days` days across a product's offers. With `productId` the offers
 * are the rows written under that product (an offer regrouped later keeps its earlier days with the old product);
 * `itemIds` adds the given catalog rows and serves rows written without a product.
 */
export async function loadPriceHistory(database: Pick<Pool, "query">, ref: { productId?: string; itemIds: string[] }, options: { days?: number; at?: Date } = {}): Promise<PriceHistory> {
  const end = istanbulDay(options.at ?? new Date());
  const days = options.days ?? 30;
  // One after the other: `database` may be a transaction's client, which runs a single query at a time.
  const series = await database.query<{ day: string; min_price_kurus: number | null }>(`WITH items AS (
        SELECT item_id FROM commerce_price_history WHERE product_id=$4::uuid UNION SELECT unnest($1::uuid[]))
      SELECT to_char(d.day,'YYYY-MM-DD') AS day,
        (SELECT min(CASE WHEN r.day=d.day THEN r.min_price_kurus ELSE r.last_price_kurus END) FROM items i CROSS JOIN LATERAL (
          SELECT h.day,h.min_price_kurus,h.last_price_kurus,h.product_id FROM commerce_price_history h
          WHERE h.item_id=i.item_id AND h.day<=d.day ORDER BY h.day DESC LIMIT 1) r
          WHERE r.product_id=$4::uuid OR (r.product_id IS NULL AND i.item_id=ANY($1::uuid[])) OR ($4::uuid IS NULL AND i.item_id=ANY($1::uuid[]))) AS min_price_kurus
      FROM (SELECT generate_series($2::date-($3::int-1),$2::date,interval '1 day')::date AS day) d ORDER BY d.day`,
    [ref.itemIds, end, days, ref.productId ?? null]);
  const covered = await database.query<{ day: string | null }>("SELECT to_char(min(day),'YYYY-MM-DD') AS day FROM commerce_price_history_runs");
  const unsampled = await database.query<{ day: string }>(`SELECT to_char(d.day,'YYYY-MM-DD') AS day
      FROM (SELECT generate_series($1::date-($2::int-1),$1::date,interval '1 day')::date AS day) d
      WHERE NOT EXISTS (SELECT 1 FROM commerce_price_history_runs r WHERE r.day=d.day) ORDER BY d.day`, [end, days]);
  return { series: series.rows.map(row => ({ day: row.day, minPriceKurus: row.min_price_kurus })), coveredSince: covered.rows[0]?.day ?? null,
    unsampledDays: unsampled.rows.map(row => row.day) };
}
