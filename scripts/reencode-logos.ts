import { readFile, rm, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { Pool, type PoolClient } from "pg";
import { budgetLogo, logoBoxes } from "../src/modules/store/logo-encode";
import { vectorLogo } from "../src/modules/store/logo-svg";
import { downloadLogoSource } from "./logo-source";

type Entry = { src: string; width: number; height: number; source: string; sha256: string; registryKey?: string };
type Registry = { vehicles: Record<string, Entry>; manufacturers: Record<string, Entry> };

const registryPath = "data/brand-logos.json";

async function reencodeStatic(apply: boolean) {
  const registry = JSON.parse(await readFile(registryPath, "utf8")) as Registry;
  const sets = [["vehicles", logoBoxes.vehicle], ["manufacturers", logoBoxes.manufacturer]] as const;
  for (const [set, box] of sets) {
    let before = 0, after = 0, changedFiles = 0;
    const bySrc = new Map<string, Entry[]>();
    for (const entry of Object.values(registry[set])) bySrc.set(entry.src, [...(bySrc.get(entry.src) ?? []), entry]);
    for (const [src, entries] of bySrc) {
      // A sanitized SVG (#1615) is already as small as it gets and is not re-encoded.
      if (src.endsWith(".svg")) continue;
      const input = await readFile(`public${src}`);
      // fitLogo keeps a logo that already fits, or whose re-encode would not be smaller, as it is; compactLogo then trims bytes (#1602).
      const out = await budgetLogo(input, box, "webp");
      before += input.length;
      after += out.bytes.length;
      if (!out.changed) continue;
      changedFiles++;
      console.log(`${src} ${entries[0].width}x${entries[0].height} ${input.length} -> ${out.width}x${out.height} ${out.bytes.length}`);
      if (apply) {
        await writeFile(`public${src}`, out.bytes);
        for (const entry of entries) Object.assign(entry, { width: out.width, height: out.height, sha256: out.sha256 });
      }
    }
    console.log(`${set}: ${changedFiles}/${bySrc.size} files change, ${before} -> ${after} bytes`);
  }
  if (apply) await writeFile(registryPath, JSON.stringify(registry, null, 2) + "\n");
}

/**
 * Static logos whose source is an SVG ship as sanitized SVG when that is smaller gzipped than their WebP (#1615): the
 * source is downloaded again, the .svg replaces the .webp file and every registry entry that shares it.
 */
async function vectorizeStatic(apply: boolean) {
  const registry = JSON.parse(await readFile(registryPath, "utf8")) as Registry;
  const sets = [["vehicles", logoBoxes.vehicle], ["manufacturers", logoBoxes.manufacturer]] as const;
  const failures: string[] = [];
  for (const [set, box] of sets) {
    let before = 0, after = 0, switched = 0;
    const bySrc = new Map<string, Entry[]>();
    for (const entry of Object.values(registry[set])) bySrc.set(entry.src, [...(bySrc.get(entry.src) ?? []), entry]);
    for (const [src, entries] of bySrc) {
      if (src.endsWith(".svg") || !/\.svg(\?|$)/i.test(entries[0].source)) continue;
      let source: Buffer;
      try { source = await downloadLogoSource(entries[0].source); } catch (error) {
        failures.push(`${src}: ${(error as Error).message}`);
        continue;
      }
      const raster = await readFile(`public${src}`);
      const { svg, reason } = await vectorLogo(source, box, raster);
      console.log(`${src} ${svg ? `-> svg ${svg.width}x${svg.height}` : "stays"} (${reason})`);
      if (!svg) continue;
      switched++;
      before += raster.length;
      after += svg.gzip;
      if (apply) {
        const svgSrc = src.replace(/\.webp$/, ".svg");
        await writeFile(`public${svgSrc}`, svg.bytes);
        await rm(`public${src}`);
        for (const entry of entries) Object.assign(entry, { src: svgSrc, width: svg.width, height: svg.height, sha256: svg.sha256 });
      }
    }
    console.log(`${set}: ${switched} files switch to SVG, ${before} -> ${after} bytes (gzip)` + (apply ? "" : " (dry run)"));
  }
  if (apply) await writeFile(registryPath, JSON.stringify(registry, null, 2) + "\n");
  if (failures.length) {
    console.error(`Not downloaded (kept as WebP):\n${failures.join("\n")}`);
    process.exitCode = 1;
  }
}

/** The database logo tables (#1617): enrichment logos are PNG, admin brand logos WebP; both fit the manufacturer box. */
export const logoTables = {
  manufacturer_logos: { key: "brand_key", format: "png", where: "" },
  brand_logos: { key: "brand_id", format: "webp", where: " WHERE image_data IS NOT NULL" },
} as const;
export type LogoTable = keyof typeof logoTables;

/** Writes a re-encoded logo only while the row still holds the bytes it was read with (old sha256). */
export async function updateLogoRow(client: PoolClient, table: LogoTable,
  row: { key: string; oldSha256: string; bytes: Buffer; sha256: string; width: number; height: number }) {
  const result = await client.query(
    `UPDATE ${table} SET image_data=$2,sha256=$3,width=$4,height=$5 WHERE ${logoTables[table].key}::text=$1 AND sha256=$6`,
    [row.key, row.bytes, row.sha256, row.width, row.height, row.oldSha256],
  );
  return result.rowCount ?? 0;
}

// scripts/aws/db-tunnel.sh
const prodTunnelPort = "15432";

/** Where DATABASE_URL points, without the password. `--apply` against a non-default port needs `--yes-remote`. */
export function describeDatabase(connectionString: string | undefined) {
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const url = new URL(connectionString);
  return { host: url.host, port: url.port || "5432", user: decodeURIComponent(url.username), name: url.pathname.slice(1) };
}

export function assertApplyAllowed(port: string, yesRemote: boolean) {
  if (port === "5432" || yesRemote) return;
  const why = port === prodTunnelPort ? "the prod tunnel port" : "a non-default port";
  throw new Error(`Refusing --apply on port ${port} (${why}): pass --yes-remote only if this is really the intended database.`);
}

async function reencodeDb(apply: boolean, yesRemote: boolean) {
  const target = describeDatabase(process.env.DATABASE_URL);
  console.log(`Database: ${target.user}@${target.host}/${target.name}`);
  if (apply) assertApplyAllowed(target.port, yesRemote);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  let skipped = 0;
  try {
    if (apply) await client.query("BEGIN");
    try {
      for (const [table, { key, format, where }] of Object.entries(logoTables) as [LogoTable, (typeof logoTables)[LogoTable]][]) {
        const rows = (await client.query<{ key: string; image_data: Buffer; sha256: string }>(
          `SELECT ${key}::text AS key,image_data,sha256 FROM ${table}${where} ORDER BY ${key}`)).rows;
        let before = 0, after = 0, changed = 0, updated = 0, tableSkipped = 0;
        for (const row of rows) {
          const out = await budgetLogo(row.image_data, logoBoxes.manufacturer, format);
          before += row.image_data.length;
          after += out.bytes.length;
          if (!out.changed) continue;
          changed++;
          console.log(`${table} ${row.key} ${row.image_data.length} -> ${out.width}x${out.height} ${out.bytes.length}`);
          if (apply) {
            const count = await updateLogoRow(client, table, { key: row.key, oldSha256: row.sha256, bytes: out.bytes, sha256: out.sha256, width: out.width, height: out.height });
            if (count) updated++; else tableSkipped++;
          }
        }
        skipped += tableSkipped;
        console.log(`${table}: ${changed}/${rows.length} rows change, ${before} -> ${after} bytes`
          + (apply ? ` (applied: ${updated} updated, ${tableSkipped} skipped (sha changed))` : " (dry run)"));
      }
      if (apply) await client.query("COMMIT");
    } catch (error) {
      if (apply) await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    client.release();
    await pool.end();
  }
  if (skipped) process.exitCode = 1;
}

const knownFlags = new Set(["--apply", "--yes-remote"]);

async function main() {
  const [mode, ...flags] = process.argv.slice(2);
  const unknown = flags.filter((flag) => !knownFlags.has(flag));
  if (unknown.length) throw new Error(`Unknown flag: ${unknown.join(", ")}`);
  const apply = flags.includes("--apply");
  if (mode === "static") await reencodeStatic(apply);
  else if (mode === "svg") await vectorizeStatic(apply);
  else if (mode === "db") await reencodeDb(apply, flags.includes("--yes-remote"));
  else throw new Error("Usage: logos:reencode -- static|svg|db [--apply] [--yes-remote]");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
