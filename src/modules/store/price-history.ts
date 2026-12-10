import type { Pool, PoolClient } from "pg";

// Daily lowest selling price of every priced catalog row (#1871), stored as change points (db/price-history.sql).
// No server-only import: scripts/record-price-history.ts runs this on the AWS operations task without react-server.

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

/** The Istanbul calendar day of `at` as YYYY-MM-DD. */
export function istanbulDay(at: Date): string {
  return dayFormat.format(at);
}

export type RecordResult = { priced: number; written: number; closed: number };

/**
 * Samples commerce_catalog's priced rows (only `itemIds` when given) and writes the change points in one transaction:
 * - a row without history, or whose latest earlier row differs, gets a row for today;
 * - a row whose latest row is today keeps the lowest price seen today (a NULL marker of today is replaced);
 * - a row whose latest earlier row has a price but is no longer priced gets a NULL marker for today.
 * Rows whose latest day is after `at`'s day are left alone. `dryRun` returns the same counts and rolls back.
 */
export async function recordPriceHistory(client: PoolClient, options: { at?: Date; itemIds?: string[]; dryRun?: boolean } = {}): Promise<RecordResult> {
  const day = istanbulDay(options.at ?? new Date());
  const ids = options.itemIds ?? null;
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL statement_timeout='120s'");
    const sample = await client.query(`CREATE TEMP TABLE ph_sample ON COMMIT DROP AS
      SELECT id AS item_id,price_kurus FROM commerce_catalog WHERE price_kurus IS NOT NULL AND ($1::uuid[] IS NULL OR id=ANY($1))`, [ids]);
    await client.query(`CREATE TEMP TABLE ph_latest ON COMMIT DROP AS
      SELECT DISTINCT ON (item_id) item_id,day,min_price_kurus FROM commerce_price_history
      WHERE $1::uuid[] IS NULL OR item_id=ANY($1) ORDER BY item_id,day DESC`, [ids]);
    const written = await client.query(`INSERT INTO commerce_price_history AS h(item_id,day,min_price_kurus)
      SELECT s.item_id,$1::date,s.price_kurus FROM ph_sample s LEFT JOIN ph_latest l USING (item_id)
      WHERE l.item_id IS NULL
        OR (l.day<$1::date AND l.min_price_kurus IS DISTINCT FROM s.price_kurus)
        OR (l.day=$1::date AND (l.min_price_kurus IS NULL OR s.price_kurus<l.min_price_kurus))
      ON CONFLICT (item_id,day) DO UPDATE SET min_price_kurus=LEAST(h.min_price_kurus,excluded.min_price_kurus)`, [day]);
    const closed = await client.query(`INSERT INTO commerce_price_history(item_id,day,min_price_kurus)
      SELECT l.item_id,$1::date,NULL FROM ph_latest l
      WHERE l.day<$1::date AND l.min_price_kurus IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ph_sample s WHERE s.item_id=l.item_id)
      ON CONFLICT (item_id,day) DO NOTHING`, [day]);
    await client.query(options.dryRun ? "ROLLBACK" : "COMMIT");
    return { priced: sample.rowCount ?? 0, written: written.rowCount ?? 0, closed: closed.rowCount ?? 0 };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

/**
 * Drops history older than `keepDays` before `at`'s day. Each item keeps the row that was current at the cutoff (the
 * anchor), so a series still starts with a price; an item whose only row left is an old NULL marker, and runs older
 * than the cutoff, go. Returns the number of history rows removed.
 */
export async function prunePriceHistory(client: PoolClient, options: { at?: Date; keepDays?: number } = {}): Promise<number> {
  const cutoff = istanbulDay(new Date((options.at ?? new Date()).getTime() - (options.keepDays ?? 45) * 86_400_000));
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL statement_timeout='300s'");
    const superseded = await client.query(`DELETE FROM commerce_price_history h WHERE h.day<$1::date
      AND EXISTS (SELECT 1 FROM commerce_price_history n WHERE n.item_id=h.item_id AND n.day>h.day AND n.day<=$1::date)`, [cutoff]);
    const markers = await client.query(`DELETE FROM commerce_price_history h WHERE h.min_price_kurus IS NULL AND h.day<$1::date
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
  /** One entry per day, oldest first; null: no price that day (none recorded, or not priced). */
  series: { day: string; minPriceKurus: number | null }[];
  /** First day the recorder ran: earlier days are unknown, not "unchanged". */
  coveredSince: string | null;
};

/** The lowest recorded price per day over the last `days` days (the lowest across `itemIds`, a product's offers). */
export async function loadPriceHistory(database: Pick<Pool, "query">, itemIds: string[], options: { days?: number; at?: Date } = {}): Promise<PriceHistory> {
  const end = istanbulDay(options.at ?? new Date());
  const [series, covered] = await Promise.all([
    database.query<{ day: string; min_price_kurus: number | null }>(`SELECT to_char(d.day,'YYYY-MM-DD') AS day,
        (SELECT min(p.price) FROM unnest($1::uuid[]) AS id CROSS JOIN LATERAL (SELECT h.min_price_kurus AS price FROM commerce_price_history h
          WHERE h.item_id=id AND h.day<=d.day ORDER BY h.day DESC LIMIT 1) p) AS min_price_kurus
      FROM (SELECT generate_series($2::date-($3::int-1),$2::date,interval '1 day')::date AS day) d ORDER BY d.day`, [itemIds, end, options.days ?? 30]),
    database.query<{ day: string | null }>("SELECT to_char(min(day),'YYYY-MM-DD') AS day FROM commerce_price_history_runs"),
  ]);
  return { series: series.rows.map(row => ({ day: row.day, minPriceKurus: row.min_price_kurus })), coveredSince: covered.rows[0]?.day ?? null };
}
