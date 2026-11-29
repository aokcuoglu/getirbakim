import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Pool } from "pg";
import { applyVehicleDiff, assertTreeValid, brandSlugCollisions, buildSourceTree, csvChanges, diffVehicleTree, isEmptyDiff, mergeCsv, vehicleCsvHeaders } from "../src/modules/enrichment/parts2world-vehicle-sync";
import { collectActive } from "../src/modules/enrichment/parts2world-catalog";
import { ArticleUnavailable, Parts2WorldClient, SourceBlocked } from "../src/modules/enrichment/parts2world-client";
import { parts2worldCrawlLockNames } from "../src/modules/enrichment/parts2world-locks";
import { fetchVehicleTreeClosing, lazyTreeFetcher, vehicleTreeApiPath } from "../src/modules/enrichment/parts2world-vehicle-tree";
import { tryExclusiveRun } from "../src/modules/enrichment/source-lock";
import { parseEgressProxy } from "../src/modules/suppliers/egress-proxy";
import { lockFitmentSync } from "../src/modules/store/fitment-sync";
import { readVehicleCatalogImport } from "../src/modules/store/vehicle-catalog-import";
import { refreshVehicleStats, upsertVehicleTree } from "../src/modules/store/vehicle-catalog-upsert";
import { vehicleBrandSlug } from "../src/modules/store/vehicle-catalog";
import { mergeSlugMoves, type VehicleModelRedirects } from "../src/modules/store/vehicle-model-redirects";
import { compareSlugSnapshots, treeSlugSnapshot } from "../src/modules/store/vehicle-model-slug-snapshot";

// npm run vehicles:parts2world -- [--dry-run] [--lane direct|proxy] [--refetch] [--allow-slug-loss] (docs/vehicle-catalog.md, #1508)
// Compares the parts2world vehicle tree (manufacturers → models → modifications) with data/vehicle_*.csv, adds new rows and
// updates changed ones in the database and the CSV files. Never deletes; the source's null never overwrites our value.
// With --allow-slug-loss, lost model page addresses are appended to data/vehicle-model-redirects.json (#1519).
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

/** The network side of the tree fetch: the catalog client on one egress lane, under that lane's crawl run lock (the site limits
 *  per IP, so a catalog crawl and this sync on the same lane exclude each other) and one extra interval per request while a
 *  collect worker runs on the same IP. Nothing is opened while every path is answered from the cache. */
function liveFetcher(lane: "direct" | "proxy") {
  const proxy = lane === "proxy" ? parseEgressProxy(process.env.SUPPLIER_EGRESS_PROXY) : undefined;
  if (lane === "proxy" && !proxy) throw new Error("--lane proxy needs SUPPLIER_EGRESS_PROXY=http://user:password@host:port");
  return lazyTreeFetcher(async () => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    pool.on("error", error => console.error("Veritabanı bağlantısı koptu:", String(error)));
    const locks = parts2worldCrawlLockNames(lane);
    try {
      const lock = await tryExclusiveRun(pool, locks.run);
      if (!lock) throw new Error(`Bu hatta (${lane}) başka bir parts2world katalog taraması ya da araç eşitlemesi çalışıyor; bitince yeniden deneyin.`);
      try {
        const client = new Parts2WorldClient(Number(process.env.PARTS2WORLD_INTERVAL_MS || 1800), 1000, proxy);
        await client.preflight();
        // The client paces from the previous request's start, so a sleep before it would overlap that wait; beside a collect
        // worker the next request starts at least two intervals after the previous one instead (jitter < interval).
        let lastStart = 0;
        return {
          fetch: async relative => {
            if (await collectActive(pool, locks.collectSource)) {
              const wait = lastStart + 2 * client.intervalMs - Date.now();
              if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
            }
            lastStart = Date.now();
            return client.catalog(vehicleTreeApiPath(relative));
          },
          async close() { await lock.release(); await pool.end(); },
        };
      } catch (error) { await lock.release(); throw error; }
    } catch (error) { await pool.end(); throw error; }
  });
}

const list = (values: unknown[], cap = 50) => values.slice(0, cap).join("\n  ") + (values.length > cap ? `\n  … ve ${values.length - cap} tane daha` : "");
const fields = (counter: Record<string, number>) => Object.entries(counter).map(([field, count]) => `${field}: ${count}`).join(", ") || "yok";

const current = await readVehicleCatalogImport();
const live = liveFetcher(flags.lane);
let tree: Awaited<ReturnType<typeof fetchVehicleTreeClosing>>;
try {
  // HTTP 529 (the source has no answer for that path right now) leaves the branch out and reports it; a block (403/429/503)
  // or a network failure stops the run, and the next run resumes from the cache written so far. The fetcher is closed by now.
  tree = await fetchVehicleTreeClosing(live, {
    cacheDir, refetch: flags.refetch, skippable: error => error instanceof ArticleUnavailable,
    onProgress: ({ fetched: f, cached: c }) => { if ((f + c) % 100 === 0) console.log(`  ${f + c} yol işlendi (${f} çekildi, ${c} önbellekten)`); },
  });
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof SourceBlocked) { console.error(`${message}\nparts2world isteği engelledi; çekilen yanıtlar önbellekte, daha sonra aynı komutla devam edin.`); process.exit(2); }
  console.error(`Ağaç çekilemedi: ${message}\nÇekilen yanıtlar önbellekte; aynı komutla devam edilebilir.`);
  process.exit(1);
}
const { answers, incomplete, fetched, cached } = tree;
const source = buildSourceTree(answers);
const diff = diffVehicleTree(current, source);
const merged = applyVehicleDiff(current, diff);
assertTreeValid(merged);
const brandCollisions = brandSlugCollisions(current, diff, vehicleBrandSlug);
const slugs = compareSlugSnapshots(treeSlugSnapshot(current), treeSlugSnapshot(merged));

await mkdir(cacheDir, { recursive: true });
const reportFile = path.join(cacheDir, `report-${new Date().toISOString().replaceAll(":", "-")}.json`);
await writeFile(reportFile, JSON.stringify({ fetched, cached, incomplete, diff, slugs, brandCollisions, counts: {
  sourceBrands: source.brands.length, sourceModels: source.models.length, sourceTypes: source.types.length } }, null, 2));

const skippedByReason: Record<string, number> = {};
for (const skipped of diff.skipped) skippedByReason[skipped.reason] = (skippedByReason[skipped.reason] ?? 0) + 1;
console.log(`Kaynak: ${source.brands.length} marka, ${source.models.length} model, ${source.types.length} tip (${fetched} çekildi, ${cached} önbellekten); eksik dal: ${incomplete.length}`);
console.log(`Yeni marka: ${diff.brands.insert.length}${diff.brands.insert.length ? `\n  ${list(diff.brands.insert.map(brand => `${brand.id} ${brand.name}`))}` : ""}`);
console.log(`Yeni model: ${diff.models.insert.length}, güncellenen model: ${diff.models.update.length} (${fields(diff.updatedFields.models)})`);
console.log(`Yeni tip: ${diff.types.insert.length}${diff.types.insert.length ? `\n  ${list(diff.types.insert.map(type => `${type.id} ${type.name} (model ${type.model_id})`))}` : ""}`);
console.log(`Güncellenen tip: ${diff.types.update.filter(update => !update.searchTextOnly).length} (${fields(diff.updatedFields.types)}); yalnız arama metni değişen: ${diff.types.update.filter(update => update.searchTextOnly).length}`);
console.log(`Kaynakta boş olduğu için bizim değerimiz korunan alanlar: ${fields(diff.keptOurs)}`);
console.log(`Çakışan tarih aralığı (ikisi de bizde kalır): ${diff.rangeConflicts.models.length} model, ${diff.rangeConflicts.types.length} tip`);
console.log(`Kaynakta bozuk satır: ${diff.invalidRows.length}; tekrar eden kimlik (ilki geçerli): ${diff.duplicateIds.brands.length} marka, ${diff.duplicateIds.models.length} model, ${diff.duplicateIds.types.length} tip`);
if (diff.modelBrandDiffers.length) console.log(`Kaynakta başka markada görünen model (güncellenmez): ${diff.modelBrandDiffers.length}`);
console.log(`Atlanan tip: ${diff.skipped.length} (${fields(skippedByReason)}); tarihi yok sayılan model: ${diff.ignoredModelDates.length}`);
console.log(`Kaynakta olmayan (silinmez): ${diff.missingAtSource.brands.length} marka, ${diff.missingAtSource.models.length} model, ${diff.missingAtSource.types.length} tip`);
if (diff.brandNameDiffers.length) console.log(`Adı farklı marka (güncellenmez): ${diff.brandNameDiffers.length}\n  ${list(diff.brandNameDiffers.map(brand => `${brand.id} bizde "${brand.ours}", kaynakta "${brand.source}"`))}`);
for (const clash of brandCollisions) console.log(`UYARI marka adresi çakışması: yeni ${clash.id} ${clash.name} -> /${clash.slug}, mevcut ${clash.collidesWith.id} ${clash.collidesWith.name}`);
console.log(`Model sayfası adresleri: korunan ${slugs.kept}, yeni ${slugs.added}, değişen ${slugs.changed.length}, kaybolan ${slugs.lost.length}`);
for (const loss of slugs.lost) console.log(`LOST ${loss.make}/${loss.slug} -> ${loss.movedTo.join(", ") || "nowhere"}: ${loss.series.join("; ")}`);
for (const change of slugs.changed) console.log(`CHANGED ${change.make}/${change.slug}: +[${change.added.join("; ")}] -[${change.removed.join("; ")}]`);
console.log(`Rapor: ${reportFile}`);

if (flags.dryRun) { console.log("--dry-run: hiçbir şey yazılmadı."); process.exit(0); }
if (incomplete.length) { console.error(`Çekilemeyen ${incomplete.length} dal var (rapora bakın); gerçek koşu reddedildi. Önbellekle yeniden deneyin.`); process.exit(1); }
if (slugs.lost.length && !flags.allowSlugLoss) { console.error("Kaybolan model sayfası adresi var; bilerek kabul edecekseniz --allow-slug-loss verin. Gerçek koşu reddedildi."); process.exit(1); }
if (brandCollisions.length && !flags.allowSlugLoss) { console.error("Yeni markanın adresi mevcut bir markayla çakışıyor; bilerek kabul edecekseniz --allow-slug-loss verin. Gerçek koşu reddedildi."); process.exit(1); }
if (isEmptyDiff(diff)) { console.log("Değişiklik yok."); process.exit(0); }

// Stage the CSV files first (same filesystem as data/, so the renames after the commit are atomic) and prove they read back as the
// merged tree, so nothing can fail on the CSV side after the database is committed.
const csvFiles = [["brands", "vehicle_brands.csv"], ["models", "vehicle_models.csv"], ["types", "vehicle_types.csv"]] as const;
const redirectsFile = "vehicle-model-redirects.json";
const redirectsPath = path.join("data", redirectsFile);
const staging = await mkdtemp(path.join("data", ".parts2world-sync-"));
let failure: unknown;
let redirectsChanged = false;
try {
  const changes = csvChanges(diff);
  for (const [key, file] of csvFiles) {
    await writeFile(path.join(staging, file), mergeCsv(await readFile(path.join("data", file), "utf8"), vehicleCsvHeaders[key], changes[key]));
  }
  const currentRedirects = await readFile(redirectsPath, "utf8");
  const existing: VehicleModelRedirects = JSON.parse(currentRedirects);
  if (slugs.lost.length || Object.keys(existing).length) {
    const makeSlugs = new Map(merged.brands.map(brand => [String(brand.id), vehicleBrandSlug(brand.display_name)]));
    const mergedSnapshot = treeSlugSnapshot(merged);
    const live = new Set(Object.entries(mergedSnapshot.makes).flatMap(([id, make]) => Object.keys(make.slugs).map(slug => `${makeSlugs.get(id)}/${slug}`)));
    const moves = slugs.lost.flatMap(loss => { const makeSlug = makeSlugs.get(loss.makeId); return makeSlug ? [{ makeSlug, slug: loss.slug, movedTo: loss.movedTo }] : []; });
    const next = `${JSON.stringify(mergeSlugMoves(existing, moves, live), null, 2)}\n`;
    if (next !== currentRedirects) { await writeFile(path.join(staging, redirectsFile), next); redirectsChanged = true; }
  }
  if (!isDeepStrictEqual(await readVehicleCatalogImport(staging), merged)) throw new Error("CSV doğrulaması başarısız: hazırlanan dosyalardan okunan ağaç birleşik ağaçla eşleşmiyor. Hiçbir şey yazılmadı.");

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const client = await pool.connect();
    let committed = false;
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
      committed = true;
      console.log("Veritabanı güncellendi (commit).");
      // The redirect table goes first: a crash before the CSV renames leaves the diff visible, so a re-run writes everything.
      if (redirectsChanged) await rename(path.join(staging, redirectsFile), redirectsPath);
      for (const [, file] of csvFiles) await rename(path.join(staging, file), path.join("data", file));
      console.log("CSV dosyaları yazıldı.");
      try { await refreshVehicleStats(client); } catch (error) { console.warn(`UYARI: istatistik/arama sözlüğü yenilenemedi (veri yazıldı): ${error instanceof Error ? error.message : error}`); }
    } catch (error) { if (!committed) await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  } finally { await pool.end(); }
  if (!isDeepStrictEqual(await readVehicleCatalogImport(), merged)) throw new Error("CSV doğrulaması başarısız: dosyalardan okunan ağaç beklenenle eşleşmiyor. Veritabanı commit edildi; önbellekten yeniden koşmak güvenlidir (idempotent).");
} catch (error) { failure = error; }
finally { await rm(staging, { recursive: true, force: true }); }
if (failure) { console.error(failure instanceof Error ? failure.message : failure); process.exit(1); }
console.log(`Sonraki adımlar:
  1. npm run test:vehicles
  2. data/vehicle_brands.csv, vehicle_models.csv, vehicle_types.csv dosyalarını${redirectsChanged ? " ve data/vehicle-model-redirects.json" : ""} commit edin
${diff.types.insert.length || diff.types.update.length ? "  3. npm run fitment:rebuild\n  4. crawl --replan (#1507 CLI)" : "  3. crawl --replan (#1507 CLI)"}`);
