// Daily lowest selling price history of the catalog (#1871).
//   record [--dry-run]            samples commerce_catalog and writes the change points (hourly); prunes once per Istanbul
//                                 day (45 days kept). --dry-run counts in a rolled-back transaction. Prints one JSON line.
//   report <product-id|item-id> [--days=30]   prints the stored daily series of a product's offers or of one catalog row
// The logic lives in src/modules/store/price-history.ts, which imports no server-only module, so the AWS operations
// task runs without --conditions=react-server, from getirbakim-infra:
//   ./scripts/run-task.sh production -- node --import tsx scripts/record-price-history.ts record
// Exit codes: 0 ok, 1 error, 3 another run holds the lock, 64 usage.
import { Pool } from "pg";
import { istanbulDay, loadPriceHistory, prunePriceHistory, recordPriceHistory } from "../src/modules/store/price-history";

const usage = "Usage: record-price-history.ts record [--dry-run] | report <product-id|item-id> [--days=30]";
const [command, ...rest] = process.argv.slice(2);
const flags = rest.filter(arg => arg.startsWith("--"));
const [target] = rest.filter(arg => !arg.startsWith("--"));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function record(pool: Pool) {
  const started = new Date();
  const dryRun = flags.includes("--dry-run");
  const client = await pool.connect();
  try {
    const lock = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock(20261001,schema_lock_key(13)) AS locked");
    if (!lock.rows[0].locked) {
      console.log(JSON.stringify({ job: "price-history", status: "busy" }));
      process.exitCode = 3;
      return;
    }
    try {
      const result = await recordPriceHistory(client, { dryRun });
      if (dryRun) {
        console.log(JSON.stringify({ job: "price-history", status: "ok", dryRun, seconds: seconds(started), ...result }));
        return;
      }
      const day = istanbulDay(new Date());
      const pruneDue = !(await client.query("SELECT 1 FROM commerce_price_history_runs WHERE day=$1::date AND pruned IS NOT NULL LIMIT 1", [day])).rowCount;
      const pruned = pruneDue ? await prunePriceHistory(client) : null;
      await client.query(`INSERT INTO commerce_price_history_runs(day,started_at,finished_at,priced,written,closed,pruned)
        VALUES($1::date,$2,now(),$3,$4,$5,$6)`, [day, started, result.priced, result.written, result.closed, pruned]);
      console.log(JSON.stringify({ job: "price-history", status: "ok", dryRun, seconds: seconds(started), ...result, pruned }));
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
  console.log(JSON.stringify({ itemIds, ...await loadPriceHistory(pool, itemIds, { days }) }, null, 1));
}

const daysFlag = flags.find(flag => flag.startsWith("--days="));
const valid = (command === "record" && !target && flags.every(flag => flag === "--dry-run"))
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
