import "server-only";
import { createHash } from "node:crypto";
import { Client, Pool, type PoolClient, type PoolConfig, type QueryResult, type QueryResultRow } from "pg";
import { flattenConnectError, isStatementTimeout } from "./db-errors";
const globalDb = globalThis as unknown as { getirbakimPool?: Pool; getirbakimCancelPool?: Pool; getirbakimHealthPool?: Pool; getirbakimCheckIntervalWarned?: boolean };
/** DATABASE_CLIENT_CHECK_INTERVAL_MS: blank or invalid 1000, 0 off (client_connection_check_interval, PostgreSQL 14+). */
export function databaseClientCheckIntervalMs(env: string | undefined = process.env.DATABASE_CLIENT_CHECK_INTERVAL_MS) {
  const setting = env?.trim();
  const value = setting ? Number(setting) : 1_000;
  return Number.isInteger(value) && value >= 0 ? value : 1_000;
}
function warnCheckIntervalOnce(error: unknown) {
  if (globalDb.getirbakimCheckIntervalWarned) return;
  globalDb.getirbakimCheckIntervalWarned = true;
  console.warn("Database client_connection_check_interval was not set", error instanceof Error ? error.message : error);
}
/** Every pool's client: a failed connect rejects with a plain Error, never an AggregateError (#1900, flattenConnectError). */
type ConnectCallback = (error: Error | null, client?: Client) => void;
class FlatConnectClient extends Client {
  override connect(): Promise<Client>;
  override connect(callback: ((err: Error) => void) | ((err: null, c: Client) => void)): void;
  override connect(callback?: ((err: Error) => void) | ((err: null, c: Client) => void)): Promise<Client> | void {
    if (!callback) return super.connect().catch((error: unknown) => { throw flattenConnectError(error); });
    const done = callback as ConnectCallback;
    const flattened: ConnectCallback = (error, client) => done(error && flattenConnectError(error), client);
    super.connect(flattened as (err: Error) => void);
  }
}
// pg-pool awaits `onConnect` before it hands a new client out (pg-pool 3.14); @types/pg does not declare it yet.
type PoolOptions = PoolConfig & { onConnect?: (client: PoolClient) => Promise<void> };
// One catalog render runs 9+ queries in parallel and every product image takes a client,
// so a 5-client pool with a 3 s acquire timeout failed pages with 500 under light load.
const createPool = () => {
  // The server cancels a running statement once its client is gone (#1734): a killed or exited process leaves no scan
  // running until its statement_timeout. This holds for every importer of this module, so a killed script's running
  // autocommit write is cancelled and rolled back too. A SET after connecting, not a startup option: a server without the
  // setting's support (non-Linux) rejects a non-zero value; the failure is warned about once per process and swallowed
  // (a rejected hook would fail the connection).
  const checkMs = databaseClientCheckIntervalMs();
  const options: PoolOptions = {
    Client: FlatConnectClient,
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DATABASE_POOL_MAX) || 15,
    connectionTimeoutMillis: Number(process.env.DATABASE_POOL_ACQUIRE_TIMEOUT_MS) || 10_000,
    // Names this pool's sessions in pg_stat_activity (#1377), so their client backends (and their parallel workers, through
    // leader_pid) can be counted apart from psql and other clients. Every process using this module carries it: the web
    // tasks, and the scripts and in-process imports that import it too; PGAPPNAME or an application_name URL parameter
    // wins, so a script can name its own.
    fallback_application_name: "getirbakim-web",
    onConnect: checkMs > 0 ? client => client.query(`SET client_connection_check_interval = ${checkMs}`).then(() => {}, warnCheckIntervalOnce) : undefined,
  };
  const pool = new Pool(options);
  // Without a listener, an error on an idle client is an unhandled 'error' event and kills the process.
  pool.on("error", error => console.error("Idle database client error", error.message));
  return pool;
};
// One pool per process, in production too. `next start` loads this module twice: in the instrumentation bundle (the
// warm-up and the enrichment sync) and in the server bundle all routes share; a module-level pool would open `max`
// connections per copy (#771 measured 16 open against a max of 15). Dev reload also reuses it. DATABASE_POOL_MAX is the real
// per-process ceiling only because the pool lives on globalThis; its error listener is registered once, in createPool.
export const db = (globalDb.getirbakimPool ??= createPool());
const defaultSlowMs = 20_000;
/** BOUNDED_QUERY_SLOW_MS, read per call: blank or invalid 20 s, 0 no slow-read line (boundedQuery). */
function boundedQuerySlowMs() {
  const setting = process.env.BOUNDED_QUERY_SLOW_MS?.trim();
  const value = setting ? Number(setting) : defaultSlowMs;
  return Number.isFinite(value) && value >= 0 ? value : defaultSlowMs;
}
// A connection of its own for pg_cancel_backend (#1398): a cancel matters most when every connection of `db` is busy, and
// waiting for one of them would let the statement it means to stop run on. One client at most, kept 30 s after its last
// cancel (sparse aborts do not reopen TLS and auth each time) and never keeping a process alive; on globalThis for the
// reason `db` is. The read waiting on a cancel keeps its own client checked out, so a stalled cancel connection gives up
// after 2 s (query_timeout), as one that does not open does (connectionTimeoutMillis).
function cancelPool() {
  if (globalDb.getirbakimCancelPool) return globalDb.getirbakimCancelPool;
  const pool = new Pool({
    Client: FlatConnectClient, connectionString: process.env.DATABASE_URL, max: 1, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 2_000,
    query_timeout: 2_000, application_name: "getirbakim-cancel", allowExitOnIdle: true,
  });
  pool.on("error", error => console.error("Idle database cancel client error", error.message));
  return (globalDb.getirbakimCancelPool = pool);
}
// The health check's own connection (#1471): /api/health answers the load balancer, and when background loads held every
// connection of `db` it waited for one past the balancer's timeout and the task was marked unhealthy. One client at most,
// closed after 60 s idle, never keeping a process alive; a probe gives up after 1.5 s without a connection and 2 s without an answer (up to ~3.5 s, inside the balancer's 5 s).
function healthPool() {
  if (globalDb.getirbakimHealthPool) return globalDb.getirbakimHealthPool;
  const pool = new Pool({
    Client: FlatConnectClient, connectionString: process.env.DATABASE_URL, max: 1, idleTimeoutMillis: 60_000, connectionTimeoutMillis: 1_500,
    query_timeout: 2_000, application_name: "getirbakim-health", allowExitOnIdle: true,
  });
  pool.on("error", error => console.error("Idle database health client error", error.message));
  return (globalDb.getirbakimHealthPool = pool);
}
let probing: Promise<void> | undefined;
/** One cheap read on the health connection; callers arriving while it runs share it. Throws when the database does not answer. */
export function healthQuery(): Promise<void> {
  return (probing ??= healthPool().query("SELECT 1 FROM accounts LIMIT 1").then(() => undefined).finally(() => { probing = undefined; }));
}
/** Clients of the main pool: open, idle, requests waiting for one, and the ceiling (memory log, #1471). */
export const poolStats = () => ({ total: db.totalCount, idle: db.idleCount, waiting: db.waitingCount, max: db.options.max ?? 0 });
/**
 * Cancels the statement backend `pid` is running, if it is still running one: a backend that has gone idle (its statement
 * answered while the cancel was on its way) is left alone. A failure is logged, never thrown: the statement then runs on
 * until its statement_timeout.
 * Assumes DATABASE_URL reaches one server (the primary): a pid names a backend on that server only, and behind a reader
 * endpoint or a pooler spreading sessions over several servers the cancel could reach another one. `since` (the
 * backend's start, in microseconds, read with the pid in boundedQuery) must match too, so the cancel then misses instead
 * of stopping another session's statement, as it does when the pid was reused after our backend ended.
 */
export async function cancelBackend(pid: number, since: string): Promise<void> {
  try {
    await cancelPool().query(`SELECT pg_cancel_backend(pid) FROM pg_stat_activity
      WHERE pid=$1 AND (extract(epoch FROM backend_start)*1000000)::bigint=$2 AND state='active'`, [pid, since]);
  } catch (error) {
    console.error("Database statement cancel failed", error instanceof Error ? error.message : error);
  }
}
/**
 * One read with a server-side time limit. node-postgres stops waiting on its own, but the query would keep running:
 * a request the CDN abandoned (504) must not leave it on the database. Meant for the expensive, cached catalog reads.
 * `workMem` ("64MB", "512kB") raises work_mem for this read only, for a sort that would otherwise spill to disk.
 * `label` is `<module>.<query>` plus optional listing detail, built only when the query runs (a cache miss); a statement
 * timeout (57014) is logged with it, cut to 200 chars, so a slow listing can be traced to its query. The logged time
 * includes the pool wait, and 57014 also covers a pg_cancel_backend.
 * `timeoutMs` limits the statement alone, as the server counts it: its lock waits are inside it, the wait for a pool
 * connection (up to DATABASE_POOL_ACQUIRE_TIMEOUT_MS) and the BEGIN/SET round trips are not.
 * A statement that succeeds after more than BOUNDED_QUERY_SLOW_MS (20 s) logs one line, `boundedQuery slow: <label> (<ms>
 * ms, limit <timeoutMs> ms)` with the statement's own time (no pool wait), so production shows how close the reads come
 * to their limits before they time out (#1377).
 * The transaction is READ ONLY unless `write`: a statement that stores what it reads (a listing's whole price order,
 * src/modules/store/listing-price-order.ts, #1369) runs under the same limits.
 * `signal` (a read only; with `write` it throws) stops the read when its request is aborted (#1398). Already aborted,
 * nothing is sent. Aborted while waiting for a pool connection, nothing is sent either, but the wait goes on until a
 * client is handed over (up to DATABASE_POOL_ACQUIRE_TIMEOUT_MS, 10 s), which is then released at once. Aborted before
 * the statement is sent, the transaction is rolled back without it. Aborted while the statement runs, the statement is
 * cancelled on the server (cancelBackend, through its own connection) and the cancel is awaited before the ROLLBACK and
 * the release, so the connection goes back idle. It then rejects with the signal's reason and logs `boundedQuery
 * cancelled: <label> (<ms> ms)` (console.warn) instead of the timeout line. The limit, the backend's pid and its start
 * are set and read in one round trip (set_config(..., true), as SET LOCAL; pg_stat_get_activity for the one backend,
 * ~0.01-0.02 ms more locally); without a signal the statements sent are the ones above.
 */
export async function boundedQuery<T extends QueryResultRow>(label: string, sql: string, values: unknown[], timeoutMs = 30_000, { workMem, write = false, signal }: { workMem?: string; write?: boolean; signal?: AbortSignal } = {}) {
  if (workMem !== undefined && !/^\d+(kB|MB)$/.test(workMem)) throw new Error(`Invalid work_mem: ${workMem}`);
  if (signal && write) throw new Error("boundedQuery: only a read takes an abort signal");
  signal?.throwIfAborted();
  const started = Date.now();
  const client = await db.connect();
  // Aborted while waiting for the pool: the client handed over goes straight back.
  if (signal?.aborted) { client.release(); throw signal.reason; }
  let cancelling: Promise<void> | undefined;
  try {
    await client.query(write ? "BEGIN" : "BEGIN READ ONLY");
    const limit = Math.max(1, Math.floor(timeoutMs));
    let backend = { pid: 0, since: "" };
    if (signal) {
      backend = (await client.query<{ pid: number; since: string }>(`SELECT set_config('statement_timeout',$1,true), pg_backend_pid() AS pid,
        (SELECT (extract(epoch FROM backend_start)*1000000)::bigint FROM pg_stat_get_activity(pg_backend_pid())) AS since`, [String(limit)])).rows[0];
    } else await client.query(`SET LOCAL statement_timeout = ${limit}`);
    if (workMem) await client.query(`SET LOCAL work_mem = '${workMem}'`);
    const onAbort = () => { cancelling = cancelBackend(backend.pid, backend.since); };
    // Checked and registered in one synchronous step: an abort during the round trips above is seen here.
    if (signal) { signal.throwIfAborted(); signal.addEventListener("abort", onAbort, { once: true }); }
    const run = Date.now();
    let result: QueryResult<T>;
    try {
      result = await client.query<T>(sql, values);
    } finally {
      signal?.removeEventListener("abort", onAbort);
      await cancelling;
    }
    const ms = Date.now() - run;
    await client.query("COMMIT");
    const slowMs = boundedQuerySlowMs();
    if (slowMs > 0 && ms > slowMs) console.warn(`boundedQuery slow: ${label.slice(0, 200)} (${ms} ms, limit ${timeoutMs} ms)`);
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (signal?.aborted && isStatementTimeout(error)) {
      console.warn(`boundedQuery cancelled: ${label.slice(0, 200)} (${Date.now() - started} ms)`);
      throw signal.reason;
    }
    if (isStatementTimeout(error)) console.error(`boundedQuery timeout: ${label.slice(0, 200)} (limit ${timeoutMs} ms, ${Date.now() - started} ms)`);
    throw error;
  } finally { client.release(); }
}
const statementNames = new Map<string, string>();
/**
 * A read sent as a named prepared statement: each connection parses it once and, after five executions, Postgres keeps
 * its generic plan (plan_cache_mode=auto). The hot by-id reads of the commerce views spend 73-86% of their 2.2-4.7 ms
 * planning (#1170); named, a round trip takes 0.7-1.2 ms instead of 3.0-6.1 ms. Keep the list short: every connection
 * holds each plan (measured 1.1-4.0 MB each; ~10.6 MB for six of them on one backend).
 * A cached plan must not change its result type: when `db:setup` adds a column to a view (a rolling deploy) a statement
 * returning `*` from it fails with 0A000 on every connection that prepared it. On a pool that client is dropped and
 * the read retried unnamed; inside a transaction the error would abort it, so there only statements listing their
 * output columns may be named.
 */
export async function preparedQuery<T extends QueryResultRow>(connection: Pick<PoolClient, "query">, text: string, values: unknown[]) {
  let name = statementNames.get(text);
  if (!name) { name = `p_${createHash("sha1").update(text).digest("hex").slice(0, 24)}`; statementNames.set(text, name); }
  if (!(connection instanceof Pool)) return connection.query<T>({ name, text, values });
  const client = await connection.connect();
  // As Pool.query does: a socket failure mid-query must reject this read, not also raise an uncaught 'error' event.
  const onError = () => {};
  client.on("error", onError);
  try {
    const result = await client.query<T>({ name, text, values });
    client.removeListener("error", onError);
    client.release();
    return result;
  } catch (error) {
    // Dropped as Pool.query drops a client after an error; for 0A000 this also discards the stale plan, which would
    // otherwise fail on this connection for good.
    client.removeListener("error", onError);
    client.release(true);
    if ((error as { code?: string }).code !== "0A000") throw error;
    return connection.query<T>(text, values);
  }
}
