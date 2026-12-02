import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { once } from "node:events";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip, type Gzip } from "node:zlib";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

// VPS -> AWS transfer of the parts2world crawl clone (#1569). The VPS exports its crawl database to an S3 prefix, the
// operations task on AWS imports it (scripts/parts2world-crawl-transfer.ts; docs/product-enrichment.md, "VPS -> AWS aktarımı").
// Deviation from COPY files: the operations image has no psql and no pg-copy-streams, so rows travel as gzip NDJSON, one
// `row_to_json(t)::text` line per row. Node never parses a row: the lines are text, and Postgres casts them back with
// `jsonb_populate_record`, so bigint, timestamptz (microseconds), text[], integer[] and jsonb round-trip exactly.
// The column lists below must stay in step with db/parts2world-catalog.sql (the test compares them with information_schema)
// and, for the two mirrored tables, with vehicle_crawl_cols / crawl_runs_cols of infra/p2w-crawl/sync.sh.

export const ARTICLES_COLUMNS = ["article_id", "first_link_id", "first_car_id", "first_group_id", "brand", "brand_id", "part_number",
  "brand_key", "part_key", "spare_info", "spare_info_id", "properties", "eans", "oe_numbers", "oe_keys", "image_urls",
  "first_seen_at", "last_seen_at"] as const;
export const CATEGORIES_COLUMNS = ["id", "parent_id", "name", "name_tr", "has_childs", "updated_at"] as const;
export const ARTICLE_CATEGORIES_COLUMNS = ["article_id", "category_id"] as const;
export const VEHICLE_CATEGORIES_COLUMNS = ["vehicle_type_id", "category_id"] as const;
export const VEHICLE_CRAWL_COLUMNS = ["vehicle_type_id", "phase", "rank", "fitments", "status", "lane", "leaf_group_ids", "cursor",
  "failed_group_ids", "requests", "articles_seen", "articles_new", "last_error", "started_at", "finished_at", "updated_at",
  "group_attempts", "consumable_count", "consumables_done_at", "consumable_retries", "consumables_retried_at"] as const;
export const CRAWL_RUNS_COLUMNS = ["id", "lane", "started_at", "finished_at", "outcome", "requests", "vehicles_done", "articles_new", "detail"] as const;

/** Import order: article_categories needs the articles of the same import. */
export const TRANSFER_TABLES = ["articles", "categories", "article_categories", "vehicle_categories", "vehicle_crawl", "crawl_runs"] as const;
export type TransferTable = (typeof TRANSFER_TABLES)[number];

const TABLE_COLUMNS: Record<TransferTable, readonly string[]> = {
  articles: ARTICLES_COLUMNS, categories: CATEGORIES_COLUMNS, article_categories: ARTICLE_CATEGORIES_COLUMNS,
  vehicle_categories: VEHICLE_CATEGORIES_COLUMNS, vehicle_crawl: VEHICLE_CRAWL_COLUMNS, crawl_runs: CRAWL_RUNS_COLUMNS };
const PRIMARY_KEY: Record<TransferTable, readonly string[]> = {
  articles: ["article_id"], categories: ["id"], article_categories: ["article_id", "category_id"],
  vehicle_categories: ["vehicle_type_id", "category_id"], vehicle_crawl: ["vehicle_type_id"], crawl_runs: ["id"] };

export const EXPORT_PREFIX = "p2w-crawl/exports";
export const FORMAT_VERSION = 1;
/** An incremental export may start this long before the last imported snapshot; further back leaves a gap. */
export const GAP_MARGIN_MS = 3_600_000;
export const FILE_ROWS = 200_000;
const REQUEST_TIMEOUT_MS = 600_000;
export const BATCH = 2_000;
const FETCH_ROWS = 5_000;
const SCAN_LIMIT = 20;
const IMPORT_LOCK = "parts2world-crawl-import";

export type TransferStore = {
  put(key: string, filePath: string, sha256Hex: string): Promise<void>;
  /** Downloads the object into filePath; false when it does not exist. */
  get(key: string, filePath: string): Promise<boolean>;
  /** Child prefixes (with a trailing slash) directly under `prefix`. */
  listPrefixes(prefix: string): Promise<string[]>;
};

/** A store on a plain directory (local rehearsal and tests). */
export function directoryStore(root: string): TransferStore {
  const base = resolve(root);
  const locate = (key: string) => {
    const path = resolve(base, key);
    if (!path.startsWith(base + sep)) throw new Error(`Unsafe object key: ${key}`);
    return path;
  };
  return {
    async put(key, filePath) {
      const target = locate(key);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(filePath, target);
    },
    async get(key, filePath) {
      const source = locate(key);
      if (!(await stat(source).then(info => info.isFile(), () => false))) return false;
      await mkdir(dirname(filePath), { recursive: true });
      await copyFile(source, filePath);
      return true;
    },
    async listPrefixes(prefix) {
      const entries = await readdir(locate(prefix), { withFileTypes: true }).catch(() => []);
      return entries.filter(entry => entry.isDirectory()).map(entry => `${prefix}${entry.name}/`);
    },
  };
}

const isTimestamp = (value: string) => !Number.isNaN(Date.parse(value));
const fileSchema = z.object({ key: z.string().min(1), rows: z.number().int().nonnegative(), bytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/) });
const tableSchema = z.object({ columns: z.array(z.string().min(1)).min(1), rows: z.number().int().nonnegative(), files: z.array(fileSchema) });
export const manifestSchema = z.object({
  formatVersion: z.literal(FORMAT_VERSION),
  exportId: z.string().regex(/^\d{8}T\d{6}Z$/),
  kind: z.enum(["full", "incremental"]),
  since: z.string().refine(isTimestamp, "since is not a timestamp").nullable(),
  snapshotAt: z.string().refine(isTimestamp, "snapshotAt is not a timestamp"),
  tables: z.object({ articles: tableSchema, categories: tableSchema, article_categories: tableSchema,
    vehicle_categories: tableSchema, vehicle_crawl: tableSchema, crawl_runs: tableSchema }),
}).superRefine((manifest, context) => {
  const prefix = `${EXPORT_PREFIX}/${manifest.exportId}/`;
  for (const table of TRANSFER_TABLES) {
    for (const file of manifest.tables[table].files) {
      if (!file.key.startsWith(prefix) || file.key.includes("..")) context.addIssue({ code: "custom", message: `${table}: file key ${file.key} is outside ${prefix}` });
    }
  }
});
export type Manifest = z.infer<typeof manifestSchema>;

const SCHEMA_NAME = /^[a-z_][a-z0-9_]*$/;
const ISO_MICROS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
function schemaName(schema: string) {
  if (!SCHEMA_NAME.test(schema)) throw new Error(`Invalid schema name: ${schema}`);
  return schema;
}

function exportQuery(table: TransferTable, schema: string, since: string | null) {
  const cols = TABLE_COLUMNS[table].join(",");
  const at = `'${since}'::timestamptz`;
  switch (table) {
    case "articles":
      return `SELECT ${cols} FROM ${schema}.articles${since ? ` WHERE first_seen_at > ${at}` : ""} ORDER BY article_id`;
    case "categories": return `SELECT ${cols} FROM ${schema}.categories ORDER BY id`;
    case "article_categories": return `SELECT ${cols} FROM ${schema}.article_categories ORDER BY article_id,category_id`;
    case "vehicle_categories":
      return since
        ? `SELECT ${cols} FROM ${schema}.vehicle_categories WHERE vehicle_type_id IN (SELECT vehicle_type_id FROM ${schema}.vehicle_crawl
            WHERE updated_at > ${at} OR consumables_done_at > ${at}) ORDER BY vehicle_type_id,category_id`
        : `SELECT ${cols} FROM ${schema}.vehicle_categories ORDER BY vehicle_type_id,category_id`;
    case "vehicle_crawl": return `SELECT ${cols} FROM ${schema}.vehicle_crawl ORDER BY vehicle_type_id`;
    case "crawl_runs": return `SELECT ${cols} FROM ${schema}.crawl_runs ORDER BY id`;
  }
}

type OpenFile = { gz: Gzip; done: Promise<void>; path: string; key: string; rows: number };

async function sha256OfFile(path: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

export type ExportOptions = { full: boolean; sinceHours?: number; schema?: string; workDir: string; fileRows?: number };

/** Writes the whole crawl clone (full) or its recent part (incremental) to the store; manifest.json goes last. */
export async function exportCrawl(pool: Pool, store: TransferStore, options: ExportOptions): Promise<Manifest> {
  const schema = schemaName(options.schema ?? "parts2world");
  const sinceHours = options.sinceHours ?? 72;
  const fileRows = options.fileRows ?? FILE_ROWS;
  if (!Number.isFinite(sinceHours) || sinceHours <= 0) throw new Error("sinceHours must be a positive number");
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const stamp = `YYYY-MM-DD"T"HH24:MI:SS.US"Z"`;
    const { rows: [clock] } = await client.query<{ snapshot_at: string; since: string }>(
      `SELECT to_char(now() AT TIME ZONE 'UTC',$2) AS snapshot_at, to_char((now()-make_interval(secs => $1::float8*3600)) AT TIME ZONE 'UTC',$2) AS since`,
      [sinceHours, stamp]);
    if (!ISO_MICROS.test(clock.snapshot_at) || !ISO_MICROS.test(clock.since)) throw new Error("Unexpected timestamp format from the database");
    const since = options.full ? null : clock.since;
    const exportId = clock.snapshot_at.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const directory = `${EXPORT_PREFIX}/${exportId}`;
    const tables = {} as Manifest["tables"];
    for (const table of TRANSFER_TABLES) {
      const files: Manifest["tables"][TransferTable]["files"] = [];
      let open: OpenFile | null = null;
      const close = async () => {
        if (!open) return;
        const file = open;
        open = null;
        file.gz.end();
        await file.done;
        const sha256 = await sha256OfFile(file.path);
        await store.put(file.key, file.path, sha256);
        files.push({ key: file.key, rows: file.rows, bytes: (await stat(file.path)).size, sha256 });
        await rm(file.path, { force: true });
      };
      await client.query(`DECLARE transfer_cursor NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS line FROM (${exportQuery(table, schema, since)}) t`);
      for (;;) {
        const { rows } = await client.query<{ line: string }>(`FETCH ${FETCH_ROWS} FROM transfer_cursor`);
        if (rows.length === 0) break;
        for (const { line } of rows) {
          if (open && open.rows >= fileRows) await close();
          if (!open) {
            const name = `${table}-${String(files.length + 1).padStart(4, "0")}.ndjson.gz`;
            const path = join(options.workDir, `${exportId}-${name}`);
            const gz = createGzip();
            open = { gz, done: pipeline(gz, createWriteStream(path)), path, key: `${directory}/${name}`, rows: 0 };
            open.done.catch(() => undefined);
          }
          if (!open.gz.write(`${line}\n`)) await once(open.gz, "drain");
          open.rows++;
        }
      }
      await close();
      await client.query("CLOSE transfer_cursor");
      tables[table] = { columns: [...TABLE_COLUMNS[table]], rows: files.reduce((sum, file) => sum + file.rows, 0), files };
    }
    const manifest: Manifest = { formatVersion: FORMAT_VERSION, exportId, kind: options.full ? "full" : "incremental", since,
      snapshotAt: clock.snapshot_at, tables };
    const manifestPath = join(options.workDir, `${exportId}-manifest.json`);
    await writeFile(manifestPath, JSON.stringify(manifest));
    await store.put(`${directory}/manifest.json`, manifestPath, await sha256OfFile(manifestPath));
    await rm(manifestPath, { force: true });
    return manifest;
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
  }
}

async function readManifest(store: TransferStore, prefix: string, workDir: string): Promise<Manifest | null> {
  const path = join(workDir, `manifest-${prefix.split("/").filter(Boolean).pop()}.json`);
  if (!(await store.get(`${prefix}manifest.json`, path))) return null;
  const manifest = manifestSchema.parse(JSON.parse(await readFile(path, "utf8")));
  await rm(path, { force: true });
  if (prefix !== `${EXPORT_PREFIX}/${manifest.exportId}/`) throw new Error(`${prefix}manifest.json names export ${manifest.exportId}`);
  return manifest;
}

/** The newest export that has a manifest.json (a prefix without one is an upload that never finished), or the named one. */
export async function newestManifest(store: TransferStore, workDir: string, options: { exportId?: string } = {}): Promise<Manifest | null> {
  if (options.exportId) {
    if (!/^\d{8}T\d{6}Z$/.test(options.exportId)) throw new Error(`Invalid export id: ${options.exportId}`);
    return readManifest(store, `${EXPORT_PREFIX}/${options.exportId}/`, workDir);
  }
  const prefixes = (await store.listPrefixes(`${EXPORT_PREFIX}/`)).sort().reverse().slice(0, SCAN_LIMIT);
  for (const prefix of prefixes) {
    const manifest = await readManifest(store, prefix, workDir);
    if (manifest) return manifest;
  }
  return null;
}

export const EXPORT_MAX_AGE_HOURS = 24;
export const FULL_EXPORT_MAX_AGE_DAYS = 8;
export type ExportSeen = Pick<Manifest, "exportId" | "kind" | "snapshotAt">;
export type ExportProblem = "no-export" | "export-stale" | "no-full-export" | "full-export-stale";
export type ExportFreshness = {
  status: "ok" | "stale";
  problems: ExportProblem[];
  newest: (ExportSeen & { ageHours: number }) | null;
  newestFull: (ExportSeen & { ageDays: number }) | null;
  thresholds: { maxAgeHours: number; maxFullAgeDays: number };
};
type Thresholds = ExportFreshness["thresholds"];
const DEFAULT_THRESHOLDS: Thresholds = { maxAgeHours: EXPORT_MAX_AGE_HOURS, maxFullAgeDays: FULL_EXPORT_MAX_AGE_DAYS };
const round1 = (value: number) => Math.round(value * 10) / 10;

/** Pure freshness verdict: stale means strictly older than the threshold; ages are rounded for output only. */
export function assessExportFreshness(newest: ExportSeen | null, newestFull: ExportSeen | null, now: Date, thresholds: Thresholds = DEFAULT_THRESHOLDS): ExportFreshness {
  for (const [name, value] of Object.entries(thresholds)) {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a number greater than 0`);
  }
  const problems: ExportProblem[] = [];
  let newestAge: ExportFreshness["newest"] = null;
  let fullAge: ExportFreshness["newestFull"] = null;
  if (newest) {
    const hours = (now.getTime() - Date.parse(newest.snapshotAt)) / 3_600_000;
    newestAge = { ...newest, ageHours: round1(hours) };
    if (hours > thresholds.maxAgeHours) problems.push("export-stale");
  } else problems.push("no-export");
  if (newestFull) {
    const days = (now.getTime() - Date.parse(newestFull.snapshotAt)) / 86_400_000;
    fullAge = { ...newestFull, ageDays: round1(days) };
    if (days > thresholds.maxFullAgeDays) problems.push("full-export-stale");
  } else problems.push("no-full-export");
  return { status: problems.length ? "stale" : "ok", problems, newest: newestAge, newestFull: fullAge, thresholds };
}

/**
 * Reads the newest finished export and the newest finished full export. A full export can sit behind many incrementals, so this
 * does not use SCAN_LIMIT; worst case at 14-day retention is about 60 small manifest GETs.
 */
export async function exportFreshness(store: TransferStore, workDir: string,
  options: { now?: Date; maxAgeHours?: number; maxFullAgeDays?: number } = {}): Promise<ExportFreshness> {
  const thresholds: Thresholds = { maxAgeHours: options.maxAgeHours ?? EXPORT_MAX_AGE_HOURS, maxFullAgeDays: options.maxFullAgeDays ?? FULL_EXPORT_MAX_AGE_DAYS };
  const prefixes = (await store.listPrefixes(`${EXPORT_PREFIX}/`))
    .filter(prefix => /^\d{8}T\d{6}Z$/.test(prefix.split("/").filter(Boolean).pop() ?? ""))
    .sort().reverse();
  let newest: Manifest | null = null;
  let newestFull: Manifest | null = null;
  for (const prefix of prefixes) {
    const manifest = await readManifest(store, prefix, workDir).catch((error: unknown) => {
      throw new Error(`p2w export ${prefix.split("/").filter(Boolean).pop()}: unreadable manifest: ${error instanceof Error ? error.message : String(error)}`);
    });
    if (!manifest) continue;
    newest ??= manifest;
    if (manifest.kind === "full") { newestFull = manifest; break; }
  }
  const seen = (manifest: Manifest | null): ExportSeen | null => manifest && { exportId: manifest.exportId, kind: manifest.kind, snapshotAt: manifest.snapshotAt };
  return assessExportFreshness(seen(newest), seen(newestFull), options.now ?? new Date(), thresholds);
}

export type LastImport = { exportId: string; snapshotAt: Date };
export type ImportCheck =
  | { action: "import" }
  | { action: "skip"; reason: "already-imported" | "not-newer" }
  | { action: "gap"; detail: string };

export function checkManifest(manifest: Pick<Manifest, "exportId" | "kind" | "since" | "snapshotAt">, last: LastImport | null): ImportCheck {
  if (last && (manifest.exportId === last.exportId)) return { action: "skip", reason: "already-imported" };
  if (last && Date.parse(manifest.snapshotAt) <= last.snapshotAt.getTime()) return { action: "skip", reason: "not-newer" };
  if (manifest.kind === "full") return { action: "import" };
  const advice = `run "export --full" on the VPS, then import again (or import a full export with --export <id>)`;
  if (!last) return { action: "gap", detail: `no export was imported yet, so the incremental export ${manifest.exportId} (since ${manifest.since}) has no base: ${advice}` };
  if (!manifest.since || Date.parse(manifest.since) > last.snapshotAt.getTime() - GAP_MARGIN_MS) {
    return { action: "gap", detail: `gap between the last imported export (${last.snapshotAt.toISOString()}) and ${manifest.exportId} (since ${manifest.since}): ${advice}` };
  }
  return { action: "import" };
}

export type TableCounts = Record<string, number>;
export type ImportCounts = Record<TransferTable, TableCounts>;
export type ImportResult =
  | { imported: true; exportId: string; kind: Manifest["kind"]; counts: ImportCounts }
  | { skipped: "already-imported" | "not-newer" | "locked"; exportId: string }
  | { gap: string; exportId: string }
  | { empty: true };

export type ImportOptions = { schema?: string; exportId?: string; workDir: string };

/** Batches of lines of a gzip NDJSON file. Split on LF only: a row may hold raw U+2028/U+2029 (readline would split there). */
export async function* gzipLines(path: string, size = BATCH): AsyncGenerator<string[]> {
  const decoder = new StringDecoder("utf8");
  let rest = "";
  let batch: string[] = [];
  for await (const chunk of createReadStream(path).pipe(createGunzip())) {
    const parts = (rest + decoder.write(chunk as Buffer)).split("\n");
    rest = parts.pop() ?? "";
    for (const line of parts) {
      if (line === "") continue;
      batch.push(line);
      if (batch.length >= size) { yield batch; batch = []; }
    }
  }
  rest += decoder.end();
  if (rest !== "") batch.push(rest);
  if (batch.length > 0) yield batch;
}

/** A store on an S3 bucket; `storage` is injected (scripts/parts2world-crawl-transfer.ts builds it with objectStorage()). */
export function s3Store(storage: Pick<S3Client, "send">, bucket: string): TransferStore {
  const abortSignal = () => AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return {
    async put(key, filePath, sha256Hex) {
      const { size } = await stat(filePath);
      await storage.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: createReadStream(filePath), ContentLength: size,
        ChecksumSHA256: Buffer.from(sha256Hex, "hex").toString("base64") }), { abortSignal: abortSignal() });
    },
    async get(key, filePath) {
      const object = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: abortSignal() }).catch((error: unknown) => {
        if ((error as { name?: unknown } | null)?.name === "NoSuchKey") return null;
        throw error;
      });
      if (!object?.Body) return false;
      await mkdir(dirname(filePath), { recursive: true });
      await pipeline(object.Body as Readable, createWriteStream(filePath));
      return true;
    },
    async listPrefixes(prefix) {
      const prefixes: string[] = [];
      let token: string | undefined;
      do {
        const page = await storage.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, Delimiter: "/", ContinuationToken: token }), { abortSignal: abortSignal() });
        for (const common of page.CommonPrefixes ?? []) {
          if (!common.Prefix || common.Prefix.includes("..")) throw new Error(`Unsafe object key: ${common.Prefix}`);
          prefixes.push(common.Prefix);
        }
        token = page.NextContinuationToken;
      } while (token);
      return prefixes;
    },
  };
}

async function download(store: TransferStore, manifest: Manifest, workDir: string) {
  const downloaded = {} as Record<TransferTable, { path: string; rows: number }[]>;
  for (const table of TRANSFER_TABLES) {
    const info = manifest.tables[table];
    const unknown = info.columns.filter(column => !TABLE_COLUMNS[table].includes(column));
    if (unknown.length > 0) {
      throw new Error(`Export ${manifest.exportId}: ${table} has columns this importer does not know (${unknown.join(", ")}): apply db/parts2world-catalog.sql / deploy the same revision`);
    }
    const mirrored = table === "vehicle_crawl" || table === "crawl_runs";
    const missing = (mirrored ? TABLE_COLUMNS[table] : PRIMARY_KEY[table]).filter(column => !info.columns.includes(column));
    if (missing.length > 0) throw new Error(`Export ${manifest.exportId}: ${table} lacks columns (${missing.join(", ")}): the exporter is older than this importer; deploy the same revision on the VPS`);
    downloaded[table] = [];
    for (const file of info.files) {
      const path = join(workDir, manifest.exportId, file.key.split("/").pop() ?? file.key);
      if (!(await store.get(file.key, path))) throw new Error(`Export ${manifest.exportId}: ${file.key} is missing from the store`);
      if ((await stat(path)).size !== file.bytes || (await sha256OfFile(path)) !== file.sha256) {
        throw new Error(`Export ${manifest.exportId}: ${file.key} does not match its manifest checksum`);
      }
      downloaded[table].push({ path, rows: file.rows });
    }
  }
  return downloaded;
}

const lastImport = async (client: Pick<PoolClient, "query">, schema: string): Promise<LastImport | null> => {
  const { rows } = await client.query<{ export_id: string; snapshot_at: Date }>(
    `SELECT export_id,snapshot_at FROM ${schema}.crawl_imports ORDER BY snapshot_at DESC LIMIT 1`);
  return rows[0] ? { exportId: rows[0].export_id, snapshotAt: rows[0].snapshot_at } : null;
};

// One statement per batch; the rows come from the NDJSON lines ($1::text[]). Columns are the manifest's (a subset of the
// importer's constants), so a column the exporter omitted takes its default.
async function mergeBatch(client: PoolClient, schema: string, table: TransferTable, columns: readonly string[], lines: string[]): Promise<TableCounts> {
  const cols = columns.join(",");
  const src = `SELECT ${cols} FROM unnest($1::text[]) AS l(line), LATERAL jsonb_populate_record(NULL::${schema}.${table}, l.line::jsonb) r`;
  const target = `${schema}.${table}`;
  switch (table) {
    case "articles": {
      const result = await client.query(`INSERT INTO ${target}(${cols}) ${src} ON CONFLICT (article_id) DO NOTHING`, [lines]);
      return { inserted: result.rowCount ?? 0 };
    }
    case "categories": {
      const set = columns.filter(column => column !== "id")
        .map(column => column === "name_tr" ? "name_tr=COALESCE(c.name_tr,EXCLUDED.name_tr)" : `${column}=EXCLUDED.${column}`).join(",");
      const result = await client.query(`INSERT INTO ${target} AS c(${cols}) ${src} ON CONFLICT (id) DO UPDATE SET ${set}`, [lines]);
      return { upserted: result.rowCount ?? 0 };
    }
    case "article_categories": {
      const { rows: [counts] } = await client.query<{ inserted: string; orphans: string }>(
        `WITH src AS (${src}), ins AS (
           INSERT INTO ${target}(${cols}) SELECT ${columns.map(column => `s.${column}`).join(",")} FROM src s JOIN ${schema}.articles a ON a.article_id=s.article_id
           ON CONFLICT DO NOTHING RETURNING 1)
         SELECT (SELECT count(*) FROM ins) AS inserted,
                (SELECT count(*) FROM src s WHERE NOT EXISTS (SELECT 1 FROM ${schema}.articles a WHERE a.article_id=s.article_id)) AS orphans`, [lines]);
      return { inserted: Number(counts.inserted), orphans: Number(counts.orphans) };
    }
    case "vehicle_categories": {
      const result = await client.query(`INSERT INTO ${target}(${cols}) ${src} ON CONFLICT DO NOTHING`, [lines]);
      return { inserted: result.rowCount ?? 0 };
    }
    case "vehicle_crawl":
    case "crawl_runs": {
      const key = PRIMARY_KEY[table][0];
      const cast = table === "vehicle_crawl" ? "int" : "bigint";
      await client.query(`DELETE FROM ${target} WHERE ${key}=ANY(SELECT (l::jsonb->>'${key}')::${cast} FROM unnest($1::text[]) AS l)`, [lines]);
      const result = await client.query(`INSERT INTO ${target}(${cols}) ${src}`, [lines]);
      return { mirrored: result.rowCount ?? 0 };
    }
  }
}

/** Merges one export into the database in a single transaction (see the per-table rules in docs/product-enrichment.md). */
export async function importCrawl(pool: Pool, store: TransferStore, options: ImportOptions): Promise<ImportResult> {
  const schema = schemaName(options.schema ?? "parts2world");
  const probe = await pool.query<{ ready: string | null }>("SELECT to_regclass($1)::text AS ready", [`${schema}.crawl_imports`]);
  if (!probe.rows[0].ready) throw new Error(`${schema}.crawl_imports does not exist: apply db/parts2world-catalog.sql (npm run db:setup) first`);
  const manifest = await newestManifest(store, options.workDir, { exportId: options.exportId });
  if (!manifest) return { empty: true };
  const early = checkManifest(manifest, await lastImport(pool, schema));
  if (early.action === "skip") return { skipped: early.reason, exportId: manifest.exportId };
  if (early.action === "gap") return { gap: early.detail, exportId: manifest.exportId };
  const files = await download(store, manifest, options.workDir);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout=0");
    await client.query("SET LOCAL lock_timeout='15s'");
    const { rows: [lock] } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS locked", [IMPORT_LOCK]);
    if (!lock.locked) {
      await client.query("ROLLBACK");
      return { skipped: "locked", exportId: manifest.exportId };
    }
    const check = checkManifest(manifest, await lastImport(client, schema));
    if (check.action === "skip") { await client.query("ROLLBACK"); return { skipped: check.reason, exportId: manifest.exportId }; }
    if (check.action === "gap") { await client.query("ROLLBACK"); return { gap: check.detail, exportId: manifest.exportId }; }
    const counts = {} as ImportCounts;
    for (const table of TRANSFER_TABLES) {
      const total: TableCounts = { rows: 0 };
      for (const file of files[table]) {
        let rows = 0;
        for await (const lines of gzipLines(file.path)) {
          rows += lines.length;
          for (const [name, value] of Object.entries(await mergeBatch(client, schema, table, manifest.tables[table].columns, lines))) total[name] = (total[name] ?? 0) + value;
        }
        if (rows !== file.rows) throw new Error(`Export ${manifest.exportId}: ${table} file holds ${rows} rows, the manifest says ${file.rows}`);
        total.rows += rows;
        await rm(file.path, { force: true });
      }
      counts[table] = total;
    }
    await client.query(`SELECT setval(pg_get_serial_sequence($1,'id'),GREATEST((SELECT max(id) FROM ${schema}.crawl_runs),1))`, [`${schema}.crawl_runs`]);
    await client.query(`INSERT INTO ${schema}.crawl_imports(export_id,kind,since,snapshot_at,counts) VALUES ($1,$2,$3,$4,$5)`,
      [manifest.exportId, manifest.kind, manifest.since, manifest.snapshotAt, JSON.stringify(counts)]);
    await client.query("COMMIT");
    return { imported: true, exportId: manifest.exportId, kind: manifest.kind, counts };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
