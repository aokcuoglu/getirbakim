import { readFile, writeFile } from "node:fs/promises";
import { Client } from "pg";
import { feedImageDenylist } from "../src/modules/seo/feed-image-denylist";
import { imageIssueKind, mergeDenylist, parseMerchantIssues, renderDenylistEntries, type DenylistEntry } from "../src/modules/seo/merchant-issues";

// npm run merchant:image-flags -- <export.csv> [--write] [--date YYYY-MM-DD] (#1940, docs/merchant-feed.md). Reads a Merchant Center disapproval
// export, maps the offers rejected for an image problem to their automatic image's sha256 (storefront_enrichments.image_id →
// product_media_objects) and prints the counts. With --write the entries are merged into src/modules/seo/feed-image-denylist.ts
// (only the array body changes; the note carries --date, default today in Istanbul). Read-only: the session is set read-only; point DATABASE_URL at a development database.
const args = process.argv.slice(2);
const write = args.includes("--write");
const dateAt = args.indexOf("--date");
const date = dateAt >= 0 ? args[dateAt + 1] : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) throw new Error("--date expects YYYY-MM-DD");
const rest = args.filter((_, index) => dateAt < 0 || (index !== dateAt && index !== dateAt + 1));
const files = rest.filter(arg => !arg.startsWith("--"));
const unknown = rest.filter(arg => arg.startsWith("--") && arg !== "--write");
if (unknown.length > 0 || files.length !== 1) throw new Error("Usage: merchant-image-flags.ts <export.csv> [--write] [--date YYYY-MM-DD]");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const denylistPath = new URL("../src/modules/seo/feed-image-denylist.ts", import.meta.url);

const issues = parseMerchantIssues(await readFile(files[0], "utf8"));
const flagged = issues.filter(issue => imageIssueKind(issue) !== null);
const ids = [...new Set(flagged.map(issue => issue.id))];
const kinds = new Map(flagged.map(issue => [issue.id, imageIssueKind(issue)!]));

const client = new Client({ connectionString: url, options: "-c default_transaction_read_only=on", statement_timeout: 120_000 });
try {
  await client.connect();
  const { rows } = await client.query<{ id: string; sha256: string; host: string | null }>(`
    SELECT e.supplier_item_id::text AS id, m.sha256, split_part(m.source_url,'/',3) AS host
    FROM storefront_enrichments e JOIN product_media_objects m ON m.id=e.image_id
    WHERE e.supplier_item_id = ANY($1::uuid[])`, [ids]);
  const found = new Map<string, DenylistEntry>();
  for (const row of rows) {
    const kind = kinds.get(row.id) ?? "overlay";
    if (!found.has(row.sha256)) found.set(row.sha256, { sha256: row.sha256, note: `merchant-center ${date} ${kind}; ${row.host ?? "unknown"}` });
  }
  const known = new Set(feedImageDenylist.map(entry => entry.sha256));
  const added = [...found.values()].filter(entry => !known.has(entry.sha256));
  const hosts = new Map<string, number>();
  for (const entry of added) hosts.set(entry.note.split("; ")[1], (hosts.get(entry.note.split("; ")[1]) ?? 0) + 1);
  console.log(JSON.stringify({ issues: issues.length, imageIssues: flagged.length, offers: ids.length, withEnrichmentImage: new Set(rows.map(row => row.id)).size,
    hashes: found.size, alreadyListed: found.size - added.length, added: added.length, hosts: Object.fromEntries(hosts), denylistBefore: feedImageDenylist.length }));
  if (write) {
    const merged = mergeDenylist(feedImageDenylist, added);
    const source = await readFile(denylistPath, "utf8");
    const open = source.indexOf("[\n", source.indexOf("feedImageDenylist"));
    const close = source.lastIndexOf("];");
    if (open < 0 || close < open) throw new Error("feed-image-denylist.ts: array body not found");
    await writeFile(denylistPath, `${source.slice(0, open + 2)}${renderDenylistEntries(merged)}${source.slice(close)}`);
    console.log(`written: ${merged.length} entries`);
  }
} finally {
  await client.end();
}
