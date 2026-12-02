import { setTimeout as sleep } from "node:timers/promises";
import type { Pool } from "pg";

/**
 * Tables, triggers and functions a release retires. Inside setup's schema transaction a DROP would hold ACCESS EXCLUSIVE
 * on the table until the whole schema commits, queueing every reader of it. scripts/setup.ts drops these first, each in
 * its own short transaction, so the lock lasts only the drop itself. Listed in drop order: a function goes after the
 * triggers that call it. Only the current schema is touched, so an isolated test schema never reaches public.
 */
export const retiredObjects = [
  // The enrichment tombstone log (#564): its storefront bundle reader was retired in #1628, nothing reads it (#1630).
  { kind: "trigger", name: "product_enrichment_tombstone_delete", table: "product_enrichments" },
  { kind: "trigger", name: "product_enrichment_job_tombstone_update", table: "product_enrichment_jobs" },
  { kind: "trigger", name: "product_enrichment_job_tombstone_delete", table: "product_enrichment_jobs" },
  { kind: "function", name: "product_enrichment_tombstone_log" },
  // Its index and identity sequence go with it (#1630).
  { kind: "table", name: "product_enrichment_tombstones" },
] as const;

type RetiredObject = (typeof retiredObjects)[number];

// Whether the object exists in the current schema.
const existence = (object: RetiredObject): [string, string[]] => {
  switch (object.kind) {
    case "trigger":
      return [`SELECT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
        WHERE c.relname=$1 AND c.relnamespace=current_schema()::regnamespace AND t.tgname=$2 AND NOT t.tgisinternal) AS exists`,
        [object.table, object.name]];
    case "function":
      return ["SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname=$1 AND pronamespace=current_schema()::regnamespace) AS exists", [object.name]];
    case "table":
      return [`SELECT EXISTS (SELECT 1 FROM pg_class WHERE relname=$1 AND relnamespace=current_schema()::regnamespace
        AND relkind='r') AS exists`, [object.name]];
  }
};

// Identifiers are the constants above, not input; the schema is quoted by the database.
const dropStatement = (object: RetiredObject, schema: string) => {
  switch (object.kind) {
    case "trigger": return `DROP TRIGGER ${object.name} ON ${schema}.${object.table}`;
    case "function": return `DROP FUNCTION ${schema}.${object.name}()`;
    case "table": return `DROP TABLE ${schema}.${object.name}`;
  }
};

/**
 * Drops each `retiredObjects` entry still present in the current schema; returns the names dropped. Idempotent: a missing
 * object costs only the catalog read. A lock wait gives up after `lockTimeoutMs` (5 s; 55P03) or deadlocks (40P01) and is retried, up to 3
 * times; past that the remaining objects are left for the next setup (a function cannot go while a trigger still calls
 * it) with a warning, and setup goes on.
 */
export async function dropRetiredObjects(pool: Pool, retryDelayMs = 5000, lockTimeoutMs = 5000): Promise<string[]> {
  if (!Number.isSafeInteger(lockTimeoutMs) || lockTimeoutMs < 0) throw new RangeError(`Invalid lock timeout: ${lockTimeoutMs}`);
  const dropped: string[] = [];
  for (const object of retiredObjects) {
    for (let attempt = 1; ; attempt++) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(`SET LOCAL lock_timeout = ${lockTimeoutMs}`);
        const [sql, params] = existence(object);
        const { rows: [state] } = await client.query<{ exists: boolean }>(sql, params);
        if (!state.exists) {
          await client.query("ROLLBACK");
          break;
        }
        const { rows: [{ schema }] } = await client.query<{ schema: string }>("SELECT quote_ident(current_schema()) AS schema");
        await client.query(dropStatement(object, schema));
        await client.query("COMMIT");
        dropped.push(object.name);
        console.log(`Dropped retired ${object.kind} ${object.name}.`);
        break;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        const code = (error as { code?: string }).code;
        if (code !== "40P01" && code !== "55P03") throw error;
        if (attempt >= 3) {
          console.warn(`Retired ${object.kind} ${object.name} hit a lock conflict (${code}) ${attempt} times; it and the objects after it stay for the next setup.`);
          return dropped;
        }
        console.warn(`Retired ${object.kind} ${object.name} attempt ${attempt} hit a lock conflict (${code}); retrying.`);
        await sleep(attempt * retryDelayMs);
      } finally {
        client.release();
      }
    }
  }
  return dropped;
}
