// VPS -> AWS transfer of the parts2world crawl clone (#1569; docs/product-enrichment.md, "VPS -> AWS aktarımı").
// Commands:
//   export [--full] [--since-hours 72] [--dir <path>]
//                    on the VPS (infra/p2w-crawl/compose.yml, service `exporter`): writes gzip NDJSON files of the crawl tables
//                    and, last, manifest.json under p2w-crawl/exports/<exportId>/. Incremental by default (articles first seen
//                    and vehicle categories of vehicles touched in the last --since-hours); --full sends every row.
//   import [--export <id>] [--dir <path>]
//                    on AWS (operations task): merges the newest export (or the named one) in one transaction. Already
//                    imported or older exports are skipped (exit 0); an incremental export that does not reach back to the
//                    last imported one exits 2 (run `export --full` on the VPS first). `import --full` does not exist.
//   --dir uses a plain directory as the store (local rehearsal) instead of the bucket.
// Bucket: P2W_TRANSFER_BUCKET, else INBOUND_BUCKET (the operations task's bucket); S3 settings as in src/lib/object-storage.ts.
// P2W_TRANSFER_SCHEMA overrides the schema name; it exists for the isolated test schemas only.
// Output: one JSON line. Exit 0 exported/imported/skipped, 2 gap, 1 anything else.
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { Pool } from "pg";
import { directoryStore, exportCrawl, importCrawl, type TransferStore } from "../src/modules/enrichment/parts2world-crawl-transfer";
import { logClientErrors } from "../src/modules/enrichment/source-lock";
import { objectStorage } from "../src/lib/object-storage";

function s3Store(storage: Pick<S3Client, "send">, bucket: string): TransferStore {
  return {
    async put(key, filePath, sha256Hex) {
      const { size } = await stat(filePath);
      await storage.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: createReadStream(filePath), ContentLength: size,
        ChecksumSHA256: Buffer.from(sha256Hex, "hex").toString("base64") }));
    },
    async get(key, filePath) {
      const object = await storage.send(new GetObjectCommand({ Bucket: bucket, Key: key })).catch((error: unknown) => {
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
        const page = await storage.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, Delimiter: "/", ContinuationToken: token }));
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

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  full: { type: "boolean" }, "since-hours": { type: "string" }, dir: { type: "string" }, export: { type: "string" } } });
const command = positionals[0];
if (command !== "export" && command !== "import") throw new Error("Usage: parts2world-crawl-transfer.ts export [--full] [--since-hours N] | import [--export <id>] [--dir <path>]");
if (command === "import" && values.full) throw new Error("import has no --full: run `export --full` on the VPS, then import the newest export");
if (command === "export" && values.export) throw new Error("--export belongs to import");

function openStore(): TransferStore {
  if (values.dir) return directoryStore(values.dir);
  const bucket = process.env.P2W_TRANSFER_BUCKET || process.env.INBOUND_BUCKET;
  if (!bucket) throw new Error("P2W_TRANSFER_BUCKET (or INBOUND_BUCKET) required without --dir");
  return s3Store(objectStorage(), bucket);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
logClientErrors(pool, error => console.error("Veritabanı bağlantısı koptu:", String(error)));
const workDir = await mkdtemp(join(tmpdir(), "p2w-transfer-"));
let exitCode = 0;
try {
  const store = openStore();
  const schema = process.env.P2W_TRANSFER_SCHEMA || undefined;
  if (command === "export") {
    const sinceHours = values["since-hours"] === undefined ? undefined : Number(values["since-hours"]);
    const manifest = await exportCrawl(pool, store, { full: values.full ?? false, sinceHours, schema, workDir });
    console.log(JSON.stringify({ exported: manifest.exportId, kind: manifest.kind, since: manifest.since,
      rows: Object.fromEntries(Object.entries(manifest.tables).map(([table, info]) => [table, info.rows])) }));
  } else {
    const result = await importCrawl(pool, store, { schema, exportId: values.export, workDir });
    console.log(JSON.stringify(result));
    if ("gap" in result) { console.error(result.gap); exitCode = 2; }
    if ("empty" in result) { console.error("No export found in the store"); exitCode = 1; }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  exitCode = 1;
} finally {
  await rm(workDir, { recursive: true, force: true });
  await pool.end();
}
process.exitCode = exitCode;
