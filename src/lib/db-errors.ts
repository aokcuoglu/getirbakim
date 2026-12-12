/**
 * Database failures that mean "too busy to answer in time" rather than a broken request (#1395): an API answers them
 * 503 with Retry-After instead of 500. Pure (no pool, no server-only), so the partner guard and its unit tests
 * (scripts/test-partner.ts) import it without a database.
 */

/** A statement the server cancelled (57014): its statement_timeout (boundedQuery's SET LOCAL), or a pg_cancel_backend. */
export function isStatementTimeout(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "57014";
}

// pg-pool's errors (node_modules/pg-pool/index.js, 3.x) when no client is ready within connectionTimeoutMillis
// (DATABASE_POOL_ACQUIRE_TIMEOUT_MS in src/lib/db.ts): every pooled client stayed busy, or a new connection did not open.
const poolTimeoutMessages = new Set(["timeout exceeded when trying to connect", "Connection terminated due to connection timeout"]);

/** The pool gave no connection in time. */
export function isPoolTimeout(error: unknown): boolean {
  return error instanceof Error && poolTimeoutMessages.has(error.message);
}

/**
 * A listing statement the foreground gate refused (#1479, src/lib/load-gate.ts): the queue was full or the wait ran out.
 * Matched by `code`, not `instanceof`: the instrumentation and server bundles each hold a copy of this module.
 */
export class LoadShedError extends Error {
  readonly code = "LOAD_SHED";
  constructor() {
    super("Listing read shed: too many foreground reads");
    this.name = "LoadShedError";
  }
}

/** The gate shed the read before it reached the database. */
export function isLoadShed(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "LOAD_SHED";
}

/**
 * A connection failure as a plain Error (#1900). Node's happy-eyeballs connect to a host with several addresses
 * (`localhost`: ::1 and 127.0.0.1) rejects with an AggregateError when every address fails. React's dev debug channel
 * cannot revive one (its `errors` come back null: an uncaught TypeError, and the render waits on the lost chunk for
 * minutes), even when degradedRead caught it. The first address's `code` (ECONNREFUSED…) and every message are kept;
 * any other error is returned as is.
 */
export function flattenConnectError<E>(error: E): E | Error {
  if (!(error instanceof AggregateError)) return error;
  const errors: unknown[] = Array.isArray(error.errors) ? error.errors : [];
  const messages = errors.map(item => (item instanceof Error ? item.message : String(item))).filter(Boolean);
  const flat = new Error(messages.length ? messages.join("; ") : error.message || "Database connection failed");
  const { code } = error as { code?: unknown };
  const first = errors[0] as { code?: unknown } | undefined;
  const flatCode = code ?? first?.code;
  if (flatCode !== undefined) Object.assign(flat, { code: flatCode });
  return flat;
}
