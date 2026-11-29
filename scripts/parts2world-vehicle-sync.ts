import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Pool } from "pg";
import { buildSourceTree, applyVehicleDiff, csvChanges, diffVehicleTree, isEmptyDiff, mergeCsv, vehicleCsvHeaders } from "../src/modules/enrichment/parts2world-vehicle-sync";
import { fetchVehicleTree, type TreeFetcher } from "../src/modules/enrichment/parts2world-vehicle-tree";
import { parseEgressProxy } from "../src/modules/suppliers/egress-proxy";
import { lockFitmentSync } from "../src/modules/store/fitment-sync";
import { readVehicleCatalogImport, type VehicleTree } from "../src/modules/store/vehicle-catalog-import";
import { refreshVehicleStats, upsertVehicleTree } from "../src/modules/store/vehicle-catalog-upsert";
import { compareSlugSnapshots, slugSnapshot } from "../src/modules/store/vehicle-model-slug-snapshot";

// npm run vehicles:parts2world -- [--dry-run] [--lane direct|proxy] [--refetch] [--allow-slug-loss] (docs/vehicle-catalog.md, #1508)
// Compares the parts2world vehicle tree (manufacturers → models → modifications) with data/vehicle_*.csv, adds new rows and
// updates changed ones in the database and the CSV files. Never deletes; the source's null never overwrites our value.
const usage = "Usage: vehicles:parts2world -- [--dry-run] [--lane direct|proxy] [--refetch] [--allow-slug-loss]";
const args = process.argv.slice(2);
const flags = { dryRun: false, refetch: false, allowSlugLoss: false, lane: "direct" as "direct" | "proxy" };
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--dry-run") flags.dryRun = true;
  else if (arg === "--refetch") flags.refetch = true;
  else if (arg === "--allow-slug-loss") flags.allowSlugLoss = true;
  else if (arg === "--lane") {
    const lane = args[++i];
    if (lane !== "direct" && lane !== "proxy") throw new Error(usage);
    flags.lane = lane;
  } else throw new Error(`Bilinmeyen seçenek: ${arg}\n${usage}`);
}

const cacheDir = path.resolve(process.env.PARTS2WORLD_VEHICLE_TREE_DIR ?? path.join("artifacts", "parts2world", "vehicle-tree"));

/**
 * PHASE B SEAM: the network side of the tree fetch. Phase A has cached answers only. Phase B (#1507) wires the catalog client
 * here: `client.catalog(path)` of the parts2world client, run under `tryExclusiveRun(pool, parts2worldCrawlLockNames(lane).run)`
 * (lock names 'parts2world-crawl' / 'parts2world-crawl:proxy'), with the proxy from `parseEgressProxy` for lane "proxy".
 */
function liveFetcher(lane: "direct" | "proxy"): TreeFetcher {
  if (lane === "proxy" && !parseEgressProxy(process.env.SUPPLIER_EGRESS_PROXY)) throw new Error("--lane proxy needs SUPPLIER_EGRESS_PROXY");
  return async () => {
    throw new Error("parts2world catalog fetch is not wired yet (#1507); only cached answers under artifacts/parts2world/vehicle-tree can be used");
  };
}

function treeSlugSnapshot(tree: VehicleTree) {
  const makes = tree.brands.map(brand => ({ id: String(brand.id), name: brand.name, models: [] as { id: string; brandId: string; name: string; dateFrom: string | null; dateTo: string | null }[] }));
  const byBrand = new Map(makes.map(make => [make.id, make]));
  for (const model of tree.models) {
    byBrand.get(String(model.brand_id))?.models.push({ id: String(model.id), brandId: String(model.brand_id), name: model.name,
      dateFrom: model.date_from?.slice(0, 7) ?? null, dateTo: model.date_to?.slice(0, 7) ?? null });
  }
  return slugSnapshot(makes);
}

const list = (values: unknown[], cap = 50) => values.slice(0, cap).join("\n  ") + (values.length > cap ? `\n  … ve ${values.length - cap} tane daha` : "");
const fields = (counter: Record<string, number>) => Object.entries(counter).map(([field, count]) => `${field}: ${count}`).join(", ") || "yok";

const current = await readVehicleCatalogImport();
const live = liveFetcher(flags.lane);
const { answers, incomplete, fetched, cached } = await fetchVehicleTree({
  fetch: live, cacheDir, refetch: flags.refetch,
  onProgress: ({ fetched: f, cached: c }) => { if ((f + c) % 100 === 0) console.log(`  ${f + c} yol işlendi (${f} çekildi, ${c} önbellekten)`); },
});
const source = buildSourceTree(answers);
const diff = diffVehicleTree(current, source);
const merged = applyVehicleDiff(current, diff);
const slugs = compareSlugSnapshots(treeSlugSnapshot(current), treeSlugSnapshot(merged));

await mkdir(cacheDir, { recursive: true });
const reportFile = path.join(cacheDir, `report-${new Date().toISOString().replaceAll(":", "-")}.json`);
await writeFile(reportFile, JSON.stringify({ fetched, cached, incomplete, diff, slugs, counts: {
  sourceBrands: source.brands.length, sourceModels: source.models.length, sourceTypes: source.types.length } }, null, 2));

const skippedByReason: Record<string, number> = {};
for (const skipped of diff.skipped) skippedByReason[skipped.reason] = (skippedByReason[skipped.reason] ?? 0) + 1;
console.log(`Kaynak: ${source.brands.length} marka, ${source.models.length} model, ${source.types.length} tip (${fetched} çekildi, ${cached} önbellekten); eksik dal: ${incomplete.length}`);
console.log(`Yeni marka: ${diff.brands.insert.length}${diff.brands.insert.length ? `\n  ${list(diff.brands.insert.map(brand => `${brand.id} ${brand.name}`))}` : ""}`);
console.log(`Yeni model: ${diff.models.insert.length}, güncellenen model: ${diff.models.update.length} (${fields(diff.updatedFields.models)})`);
console.log(`Yeni tip: ${diff.types.insert.length}${diff.types.insert.length ? `\n  ${list(diff.types.insert.map(type => `${type.id} ${type.name} (model ${type.model_id})`))}` : ""}`);
console.log(`Güncellenen tip: ${diff.types.update.filter(update => !update.searchTextOnly).length} (${fields(diff.updatedFields.types)}); yalnız arama metni değişen: ${diff.types.update.filter(update => update.searchTextOnly).length}`);
console.log(`Kaynakta boş olduğu için bizim değerimiz korunan alanlar: ${fields(diff.keptOurs)}`);
console.log(`Atlanan tip: ${diff.skipped.length} (${fields(skippedByReason)}); tarihi yok sayılan model: ${diff.ignoredModelDates.length}`);
console.log(`Kaynakta olmayan (silinmez): ${diff.missingAtSource.brands.length} marka, ${diff.missingAtSource.models.length} model, ${diff.missingAtSource.types.length} tip`);
if (diff.brandNameDiffers.length) console.log(`Adı farklı marka (güncellenmez): ${diff.brandNameDiffers.length}\n  ${list(diff.brandNameDiffers.map(brand => `${brand.id} bizde "${brand.ours}", kaynakta "${brand.source}"`))}`);
console.log(`Model sayfası adresleri: korunan ${slugs.kept}, yeni ${slugs.added}, değişen ${slugs.changed.length}, kaybolan ${slugs.lost.length}`);
for (const loss of slugs.lost) console.log(`LOST ${loss.make}/${loss.slug} -> ${loss.movedTo.join(", ") || "nowhere"}: ${loss.series.join("; ")}`);
for (const change of slugs.changed) console.log(`CHANGED ${change.make}/${change.slug}: +[${change.added.join("; ")}] -[${change.removed.join("; ")}]`);
console.log(`Rapor: ${reportFile}`);

if (flags.dryRun) { console.log("--dry-run: hiçbir şey yazılmadı."); process.exit(0); }
if (incomplete.length) { console.error(`Çekilemeyen ${incomplete.length} dal var (rapora bakın); gerçek koşu reddedildi. Önbellekle yeniden deneyin.`); process.exit(1); }
if (slugs.lost.length && !flags.allowSlugLoss) { console.error("Kaybolan model sayfası adresi var; bilerek kabul edecekseniz --allow-slug-loss verin. Gerçek koşu reddedildi."); process.exit(1); }
if (isEmptyDiff(diff)) { console.log("Değişiklik yok."); process.exit(0); }

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const client = await pool.connect();
  try {
    const { rows } = await client.query("SELECT current_database() AS name, current_user AS owner");
    if (rows[0].name !== "getirbakim" || rows[0].owner !== "getirbakim_app") throw new Error("Independent database check failed");
    await client.query("BEGIN");
    await lockFitmentSync(client);
    const counts = await upsertVehicleTree(client, merged);
    const expected = { brands: diff.brands.insert.length, models: diff.models.insert.length + diff.models.update.length, types: diff.types.insert.length + diff.types.update.length };
    if (counts.brands.changed !== expected.brands || counts.models.changed !== expected.models || counts.types.changed !== expected.types) {
      console.warn(`UYARI: veritabanı CSV'den ayrışmış olabilir. Beklenen değişiklik ${JSON.stringify(expected)}, yazılan ${JSON.stringify({ brands: counts.brands.changed, models: counts.models.changed, types: counts.types.changed })}.`);
    }
    await client.query("COMMIT");
    await refreshVehicleStats(client);
    console.log("Veritabanı güncellendi (commit).");
  } catch (error) { await client.query("ROLLBACK"); throw error; }
  finally { client.release(); }
} finally { await pool.end(); }

// CSV files after the commit; a failure here leaves the DB ahead of the files, and a rerun from the cache is idempotent.
const changes = csvChanges(diff);
for (const [key, file] of [["brands", "vehicle_brands.csv"], ["models", "vehicle_models.csv"], ["types", "vehicle_types.csv"]] as const) {
  const target = path.join("data", file);
  const text = mergeCsv(await readFile(target, "utf8"), vehicleCsvHeaders[key], changes[key]);
  await writeFile(`${target}.tmp`, text);
  await rename(`${target}.tmp`, target);
}
if (!isDeepStrictEqual(await readVehicleCatalogImport(), merged)) {
  console.error("CSV doğrulaması başarısız: dosyalardan okunan ağaç beklenenle eşleşmiyor. Veritabanı commit edildi; önbellekten yeniden koşmak güvenlidir (idempotent).");
  process.exit(1);
}
console.log(`CSV dosyaları yazıldı ve doğrulandı.
Sonraki adımlar:
  1. npm run test:vehicles
  2. data/vehicle_brands.csv, vehicle_models.csv, vehicle_types.csv dosyalarını commit edin
${diff.types.insert.length || diff.types.update.length ? "  3. npm run fitment:rebuild\n  4. crawl --replan (#1507 CLI)" : "  3. crawl --replan (#1507 CLI)"}`);
