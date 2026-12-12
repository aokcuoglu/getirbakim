import { db } from "../src/lib/db";
import { productChunks } from "../src/modules/seo/sitemap";
import { loadProductChunk } from "../src/modules/seo/sitemap.server";

// npm run seo:sitemap-counts [--chunks 0,17,40,63 | --all] (#1938). Read-only. Per product file (a 1/64 share of the ids):
// the pages of the listed "priority" tier (in stock at a supplier and enriched) and of the unlisted "rest" tier, as JSON lines.
// A sample (default chunks 0, 21, 42, 63) is extrapolated by 64 / chunks; --all reads every file and sums exactly.
const args = process.argv.slice(2);
const all = args.includes("--all");
const flag = args.indexOf("--chunks");
const sampled = flag >= 0 ? (args[flag + 1] ?? "").split(",").map(Number) : [0, 21, 42, 63];
const unknown = args.filter((arg, index) => arg !== "--all" && arg !== "--chunks" && index !== flag + 1);
if (unknown.length > 0 || sampled.some(index => !Number.isInteger(index) || index < 0 || index >= productChunks)) throw new Error(`Usage: --chunks 0,17,40,63 | --all (chunk 0…${productChunks - 1})`);
const chunks = all ? Array.from({ length: productChunks }, (_, index) => index) : sampled;

try {
  let priority = 0, rest = 0;
  for (const index of chunks) {
    const started = Date.now();
    const [first, second] = await Promise.all([loadProductChunk(index, "priority"), loadProductChunk(index, "rest")]);
    priority += first.length;
    rest += second.length;
    console.log(JSON.stringify({ chunk: index, priority: first.length, rest: second.length, ms: Date.now() - started }));
  }
  const scale = productChunks / chunks.length;
  console.log(JSON.stringify({ chunks: chunks.length, exact: all, products: { priority: Math.round(priority * scale), rest: Math.round(rest * scale) } }));
} finally {
  await db.end();
}
