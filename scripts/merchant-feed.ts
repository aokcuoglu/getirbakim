import { readFile } from "node:fs/promises";
import { db } from "../src/lib/db";
import { feedListing, feedSkipReason } from "../src/modules/seo/merchant-feed";
import { loadCategoryNames, loadFeedSources, runMerchantFeed } from "../src/modules/seo/merchant-feed.server";
import { parseMerchantIssues } from "../src/modules/seo/merchant-issues";

// npm run seo:feed [--dry-run] [--force] [--sample <export.csv|id,id,...>] (#643, docs/merchant-feed.md). Builds the Google
// Merchant Center / Meta product feed and uploads it to S3_BUCKET (feeds/google.xml.gz with feeds/google.json). On staging,
// without an explicit SITE_URL or without S3_BUCKET it only prints "disabled"; --dry-run works everywhere, builds the file
// in a temporary directory and reports the counters without reading or writing storage. --force publishes past the drop
// guard. --sample reads nothing but the database (point DATABASE_URL at a development one): it prints, per offer id of a
// Merchant Center export or of a comma-separated list, whether the row would enter the feed and its title, product_type and image.
const args = process.argv.slice(2);
const sampleAt = args.indexOf("--sample");
const sample = sampleAt >= 0 ? args[sampleAt + 1] : undefined;
const rest = args.filter((_, index) => sampleAt < 0 || (index !== sampleAt && index !== sampleAt + 1));
const unknown = rest.filter(arg => arg !== "--dry-run" && arg !== "--force");
if (unknown.length > 0 || (sampleAt >= 0 && !sample)) throw new Error(`Unknown arguments: ${unknown.join(" ")} (expected --dry-run, --force, --sample <export.csv|ids>)`);

try {
  if (sample) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids = [...new Set((/\.csv$/i.test(sample) ? parseMerchantIssues(await readFile(sample, "utf8")).map(issue => issue.id) : sample.split(",").map(id => id.trim())).filter(id => uuid.test(id)))];
    const categoryNames = await loadCategoryNames();
    let found = 0, missing = 0;
    for (let start = 0; start < ids.length; start += 500) {
      const loaded = await loadFeedSources(ids.slice(start, start + 500), categoryNames);
      missing += loaded.missing;
      for (const source of loaded.sources) {
        found++;
        const { title, productType } = feedListing(source);
        console.log(JSON.stringify({ id: source.id, name: source.name, skip: feedSkipReason(source), title, productType: productType || null, image: source.image?.src ?? null }));
      }
    }
    console.log(JSON.stringify({ sample: ids.length, found, missing }));
  } else {
    const result = await runMerchantFeed({ dryRun: args.includes("--dry-run"), force: args.includes("--force") });
    const { status, ...counters } = result;
    console.log(JSON.stringify(status === "disabled" ? { feed: status, reason: result.reason } : { feed: status, ...counters }));
    if (status === "failed") process.exitCode = 1;
  }
} finally {
  await db.end();
}
