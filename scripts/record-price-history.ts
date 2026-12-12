// Daily lowest selling price history of the catalog (#1871).
//   record [--dry-run] [--force[=a,b]]  samples commerce_catalog and writes the change points (hourly); prunes once per Istanbul
//                                 day (45 days kept). --dry-run counts in a rolled-back transaction. Prints one JSON line.
//   report <product-id|item-id> [--days=30]   prints the stored daily series of a product's offers or of one catalog row, and
//                                 its campaign discount rows (#1872: the lawful 10-day reference) or why none is open
// A recorded run then reconciles the campaign discounts (evaluateDiscounts, #1872) under the same lock; a failure there is
// printed as discountError with exit 1, the history stays.
// The logic lives in src/modules/store/price-history.ts, which imports no server-only module, so the AWS operations
// task runs without --conditions=react-server, from getirbakim-infra:
//   ./scripts/run-task.sh production -- node --import tsx scripts/record-price-history.ts record
// A full run refuses (exit 1) when nothing is priced and skips closing a supplier that would lose over 20% of its rows
// (listed in `skipped`; status "partial", exit 2: the rest was recorded, the skipped suppliers stay open until their
// feed recovers or `--force=<supplier>[,<supplier>]` closes them); a plain --force lifts both guards.
// Exit codes: 0 ok, 1 error, 2 partial (a supplier skipped), 3 another run holds the lock, 64 usage.
import { Pool } from "pg";
import { istanbulDay, loadPriceHistory, prunePriceHistory, recordPriceHistory } from "../src/modules/store/price-history";
import { decide, evaluateDiscounts } from "../src/modules/store/price-discount";

const usage = "Usage: record-price-history.ts record [--dry-run] [--force[=supplier,...]] | report <product-id|item-id> [--days=30]";
const [command, ...rest] = process.argv.slice(2);
const flags = rest.filter(arg => arg.startsWith("--"));
const [target] = rest.filter(arg => !arg.startsWith("--"));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function record(pool: Pool) {
  const at = new Date();
  const dryRun = flags.includes("--dry-run");
  const forceFlag = flags.find(flag => flag === "--force" || flag.startsWith("--force="));
  const force = forceFlag === "--force" ? true : forceFlag ? forceFlag.slice(8).split(",").filter(Boolean) : undefined;
  const client = await pool.connect();
  try {
    const lock = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock(20261001,schema_lock_key(13)) AS locked");
    if (!lock.rows[0].locked) {
      console.log(JSON.stringify({ job: "price-history", status: "busy" }));
      process.exitCode = 3;
      return;
    }
    try {
      const result = await recordPriceHistory(client, { at, dryRun, force });
      const status = result.skipped.length ? "partial" : "ok";
      if (result.skipped.length) process.exitCode = 2;
      if (dryRun) {
        console.log(JSON.stringify({ job: "price-history", status, dryRun, seconds: seconds(at), ...result, discounts: await evaluateDiscounts(client, { at, dryRun }) }));
        return;
      }
      const day = istanbulDay(at);
      const pruneDue = !(await client.query("SELECT 1 FROM commerce_price_history_runs WHERE day=$1::date AND pruned IS NOT NULL LIMIT 1", [day])).rowCount;
      // The run is logged before pruning, so a failing prune still leaves the proof that the day was sampled.
      const run = (await client.query<{ id: string }>(`INSERT INTO commerce_price_history_runs(day,started_at,finished_at,priced,written,closed)
        VALUES($1::date,$2,now(),$3,$4,$5) RETURNING id::text`, [day, at, result.priced, result.written, result.closed])).rows[0].id;
      const pruned = pruneDue ? await prunePriceHistory(client, { at }) : null;
      if (pruned !== null) await client.query("UPDATE commerce_price_history_runs SET pruned=$2 WHERE id=$1", [run, pruned]);
      let discounts: Awaited<ReturnType<typeof evaluateDiscounts>> | undefined, discountError: string | undefined;
      try {
        discounts = await evaluateDiscounts(client, { at });
      } catch (error) {
        discountError = error instanceof Error ? error.message : String(error);
        process.exitCode = 1;
      }
      console.log(JSON.stringify({ job: "price-history", status, dryRun, seconds: seconds(at), ...result, pruned, discounts, discountError }));
    } finally {
      await client.query("SELECT pg_advisory_unlock(20261001,schema_lock_key(13))");
    }
  } finally { client.release(); }
}

const seconds = (since: Date) => Math.round((Date.now() - since.getTime()) / 100) / 10;

async function report(pool: Pool) {
  const days = Number(flags.find(flag => flag.startsWith("--days="))?.slice(7) ?? 30);
  const sources = await pool.query<{ id: string }>("SELECT supplier_item_id::text AS id FROM product_sources WHERE product_id=$1 AND supplier_item_id IS NOT NULL", [target]);
  const itemIds = sources.rows.length ? sources.rows.map(row => row.id) : [target];
  const productId = sources.rows.length ? target : undefined;
  const at = new Date();
  const history = await loadPriceHistory(pool, { productId, itemIds }, { days });
  const discounts = (await pool.query(`SELECT id::text,listing_id::text,to_char(since,'YYYY-MM-DD') AS since,opened_at,reference_kurus,opening_price_kurus,window_days,
    closed_at,close_reason,closing_price_kurus,evidence FROM commerce_price_discounts WHERE listing_id=ANY($1::uuid[]) OR product_id=$2::uuid ORDER BY id`, [itemIds, productId ?? null])).rows;
  const open = discounts.some(row => row.closed_at === null);
  // Why no discount is open: the rule's verdict at the current price, when the listing is priced.
  const price = open ? undefined : (await pool.query<{ price_kurus: number }>("SELECT min(price_kurus) AS price_kurus FROM commerce_catalog WHERE id=ANY($1::uuid[]) AND price_kurus IS NOT NULL", [itemIds])).rows[0]?.price_kurus;
  const verdict = open || price == null ? undefined : await decide(pool, { productId: productId ?? null, itemIds }, price, at, null);
  console.log(JSON.stringify({ productId, itemIds, ...history, discounts, ...verdict && { discountVerdict: verdict.ok ? "would open" : verdict.reason } }, null, 1));
}

const daysFlag = flags.find(flag => flag.startsWith("--days="));
const valid = (command === "record" && !target && flags.every(flag => flag === "--dry-run" || flag === "--force" || /^--force=[\w,.-]+$/.test(flag)))
  || (command === "report" && uuid.test(target ?? "") && flags.every(flag => flag === daysFlag) && (!daysFlag || /^--days=[1-9]\d{0,3}$/.test(daysFlag)));
if (!valid) {
  console.error(usage);
  process.exitCode = 64;
} else {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  try {
    if (command === "record") await record(pool);
    else await report(pool);
  } catch (error) {
    console.log(JSON.stringify({ job: "price-history", status: "error", error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  } finally { await pool.end(); }
}
