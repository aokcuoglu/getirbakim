import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { applyVehicleDiff, assertTreeValid, brandSlugCollisions, csvChanges, diffVehicleTree, isEmptyDiff, mergeCsv, vehicleCsvHeaders } from "../src/modules/enrichment/parts2world-vehicle-sync";
import { linkageTargetsRequest, modelSeriesRequest, modelSeriesRows, TECALLIANCE_ENDPOINT, TECALLIANCE_PAGE_SIZE, tecallianceAdditions, tecallianceHeaders, targetRows, type LinkageTarget } from "../src/modules/enrichment/tecalliance-vehicle-tree";
import { readVehicleCatalogImport } from "../src/modules/store/vehicle-catalog-import";
import { vehicleBrandSlug } from "../src/modules/store/vehicle-catalog";
import { mergeSlugMoves, type VehicleModelRedirects } from "../src/modules/store/vehicle-model-redirects";
import { compareSlugSnapshots, treeSlugSnapshot } from "../src/modules/store/vehicle-model-slug-snapshot";

// npm run vehicles:tecalliance -- [--dry-run] [--refetch] [--countries TR,DE,PL] [--allow-slug-loss] (docs/vehicle-catalog.md, #1971)
// Adds the TecDoc car and light commercial types we lack (and their new models/brands) to data/vehicle_*.csv, from TecAlliance's
// keyless web catalogue service. Only adds: existing rows are never updated or deleted. Writes no database: the rows reach it
// through db:vehicles (locally) or import-vehicles.ts --tree-only (AWS, #1509), followed by the fitment rebuild. An added older
// generation can move a model page address; with --allow-slug-loss the move goes to data/vehicle-model-redirects.json (#1519).
const usage = "Usage: vehicles:tecalliance -- [--dry-run] [--refetch] [--countries TR,DE,PL] [--allow-slug-loss]";
const args = process.argv.slice(2);
const flags = { dryRun: false, refetch: false, allowSlugLoss: false, countries: ["TR", "DE", "PL"] };
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--dry-run") flags.dryRun = true;
  else if (arg === "--refetch") flags.refetch = true;
  else if (arg === "--allow-slug-loss") flags.allowSlugLoss = true;
  else if (arg === "--countries") {
    const value = args[++i] ?? "";
    if (!/^[A-Z]{2}(,[A-Z]{2})*$/.test(value)) throw new Error(usage);
    flags.countries = value.split(",");
  } else throw new Error(`Bilinmeyen seçenek: ${arg}\n${usage}`);
}

const cacheDir = path.resolve(process.env.TECALLIANCE_VEHICLE_TREE_DIR ?? path.join("artifacts", "tecalliance", "vehicle-tree"));
const intervalMs = Number(process.env.TECALLIANCE_INTERVAL_MS || 1000);
let fetched = 0, cached = 0, lastStart = 0;

/** One cached request: the answer file is reused unless --refetch. Pacing between network requests; a block stops the run. */
async function call(file: string, body: unknown): Promise<unknown> {
  const target = path.join(cacheDir, file);
  if (!flags.refetch) {
    try { const answer = JSON.parse(await readFile(target, "utf8")); cached++; return answer; } catch { /* not cached yet */ }
  }
  for (let attempt = 1; ; attempt++) {
    const wait = lastStart + intervalMs - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lastStart = Date.now();
    try {
      const response = await fetch(TECALLIANCE_ENDPOINT, { method: "POST", headers: tecallianceHeaders, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
      if (response.status === 403 || response.status === 429) throw Object.assign(new Error(`TecAlliance HTTP ${response.status}: istek engellendi; çekilenler önbellekte, daha sonra aynı komutla devam edin.`), { fatal: true });
      if (!response.ok) throw new Error(`TecAlliance HTTP ${response.status}`);
      const answer = await response.json();
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, JSON.stringify(answer));
      fetched++;
      return answer;
    } catch (error) {
      if ((error as { fatal?: boolean }).fatal || attempt >= 4) throw error;
      console.warn(`  yeniden deneniyor (${attempt}): ${error instanceof Error ? error.message : error}`);
      await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
    }
  }
}

const targets: LinkageTarget[] = [];
let invalidEntries = 0;
for (const country of flags.countries) {
  const first = targetRows(await call(`targets/${country}/1.json`, linkageTargetsRequest(country, 1)));
  const total = (JSON.parse(await readFile(path.join(cacheDir, `targets/${country}/1.json`), "utf8")) as { total: number }).total;
  const pages = Math.ceil(total / TECALLIANCE_PAGE_SIZE);
  targets.push(...first.rows); invalidEntries += first.invalid;
  for (let page = 2; page <= pages; page++) {
    const rows = targetRows(await call(`targets/${country}/${page}.json`, linkageTargetsRequest(country, page)));
    targets.push(...rows.rows); invalidEntries += rows.invalid;
    if (page % 50 === 0) console.log(`  ${country}: ${page}/${pages} sayfa (${fetched} çekildi, ${cached} önbellekten)`);
  }
  console.log(`${country}: ${total} tip, ${pages} sayfa`);
}

const current = await readVehicleCatalogImport();
// Model dates come from getModelSeries, only for brands that get a new model; countries in order until every new model is found.
const firstPass = tecallianceAdditions(current, targets, new Map());
const wanted = new Map<number, Set<number>>();
for (const model of firstPass.tree.models) wanted.set(model.brand_id, (wanted.get(model.brand_id) ?? new Set()).add(model.id));
const series = new Map<number, ReturnType<typeof modelSeriesRows>>();
for (const [brandId, modelIds] of wanted) {
  const rows: ReturnType<typeof modelSeriesRows> = [];
  for (const country of flags.countries) {
    for (const row of modelSeriesRows(await call(`model-series/${country}/${brandId}.json`, modelSeriesRequest(country, brandId)))) {
      if (!rows.some(seen => seen.modelId === row.modelId)) rows.push(row);
    }
    if ([...modelIds].every(id => rows.some(row => row.modelId === id))) break;
  }
  series.set(brandId, rows);
}

const { tree: source, outOfScope, alreadyOurs, modelsWithoutSeries } = tecallianceAdditions(current, targets, series);
const diff = diffVehicleTree(current, source);
if (diff.models.update.length || diff.types.update.length) throw new Error("Beklenmeyen güncelleme: bu komut yalnız ekler.");
const merged = applyVehicleDiff(current, diff);
assertTreeValid(merged);
const brandCollisions = brandSlugCollisions(current, diff, vehicleBrandSlug);
const slugs = compareSlugSnapshots(treeSlugSnapshot(current), treeSlugSnapshot(merged));

const reportFile = path.join(cacheDir, `report-${new Date().toISOString().replaceAll(":", "-")}.json`);
await mkdir(cacheDir, { recursive: true });
await writeFile(reportFile, JSON.stringify({ countries: flags.countries, fetched, cached, targets: targets.length, invalidEntries, outOfScope, alreadyOurs,
  modelsWithoutSeries, inserted: { brands: diff.brands.insert, models: diff.models.insert, types: diff.types.insert.map(type => type.id) },
  skipped: diff.skipped, invalidRows: diff.invalidRows, slugs, brandCollisions }, null, 2));

const list = (values: unknown[], cap = 30) => values.slice(0, cap).join("\n  ") + (values.length > cap ? `\n  … ve ${values.length - cap} tane daha` : "");
const skippedByReason: Record<string, number> = {};
for (const skipped of diff.skipped) skippedByReason[skipped.reason] = (skippedByReason[skipped.reason] ?? 0) + 1;
console.log(`Kaynak: ${targets.length} satır (${fetched} istek çekildi, ${cached} önbellekten); okunamayan: ${invalidEntries}`);
console.log(`Kapsam dışı alt tür: ${JSON.stringify(outOfScope)}; zaten katalogda: ${alreadyOurs}`);
console.log(`Yeni marka: ${diff.brands.insert.length}${diff.brands.insert.length ? `\n  ${list(diff.brands.insert.map(brand => `${brand.id} ${brand.name}`))}` : ""}`);
console.log(`Yeni model: ${diff.models.insert.length} (model listesinde bulunamayıp tarihsiz eklenen: ${modelsWithoutSeries.length})`);
console.log(`Yeni tip: ${diff.types.insert.length}`);
console.log(`Atlanan tip: ${diff.skipped.length} (${JSON.stringify(skippedByReason)}); bozuk/çelişkili satır: ${diff.invalidRows.length}`);
for (const clash of brandCollisions) console.log(`UYARI marka adresi çakışması: yeni ${clash.id} ${clash.name} -> /${clash.slug}, mevcut ${clash.collidesWith.id} ${clash.collidesWith.name}`);
console.log(`Model sayfası adresleri: korunan ${slugs.kept}, yeni ${slugs.added}, değişen ${slugs.changed.length}, kaybolan ${slugs.lost.length}`);
for (const loss of slugs.lost) console.log(`LOST ${loss.make}/${loss.slug} -> ${loss.movedTo.join(", ") || "nowhere"}: ${loss.series.join("; ")}`);
for (const change of slugs.changed) console.log(`CHANGED ${change.make}/${change.slug}: +[${change.added.join("; ")}] -[${change.removed.join("; ")}]`);
console.log(`Rapor: ${reportFile}`);

if (flags.dryRun) { console.log("--dry-run: hiçbir şey yazılmadı."); process.exit(0); }
if (slugs.lost.length && !flags.allowSlugLoss) { console.error("Kaybolan model sayfası adresi var; yönlendirmeyle kabul edecekseniz --allow-slug-loss verin. Gerçek koşu reddedildi."); process.exit(1); }
if (brandCollisions.length) { console.error("Yeni markanın adresi mevcut bir markayla çakışıyor. Gerçek koşu reddedildi."); process.exit(1); }
if (isEmptyDiff(diff)) { console.log("Değişiklik yok."); process.exit(0); }

// Stage the CSV files beside data/ (same filesystem: atomic renames) and prove they read back as the merged tree.
const csvFiles = [["brands", "vehicle_brands.csv"], ["models", "vehicle_models.csv"], ["types", "vehicle_types.csv"]] as const;
const redirectsFile = "vehicle-model-redirects.json", redirectsPath = path.join("data", redirectsFile);
const staging = await mkdtemp(path.join("data", ".tecalliance-sync-"));
let redirectsChanged = false;
try {
  const changes = csvChanges(diff);
  for (const [key, file] of csvFiles) await writeFile(path.join(staging, file), mergeCsv(await readFile(path.join("data", file), "utf8"), vehicleCsvHeaders[key], changes[key]));
  // Same redirect rules as vehicles:parts2world: moves are merged without chains, addresses that exist again are pruned.
  const currentRedirects = await readFile(redirectsPath, "utf8");
  const existing: VehicleModelRedirects = JSON.parse(currentRedirects);
  if (slugs.lost.length || Object.keys(existing).length) {
    const makeSlugs = new Map(merged.brands.map(brand => [String(brand.id), vehicleBrandSlug(brand.display_name)]));
    const live = new Set(Object.entries(treeSlugSnapshot(merged).makes).flatMap(([id, make]) => Object.keys(make.slugs).map(slug => `${makeSlugs.get(id)}/${slug}`)));
    const moves = slugs.lost.flatMap(loss => { const makeSlug = makeSlugs.get(loss.makeId); return makeSlug ? [{ makeSlug, slug: loss.slug, movedTo: loss.movedTo }] : []; });
    const next = `${JSON.stringify(mergeSlugMoves(existing, moves, live), null, 2)}\n`;
    if (next !== currentRedirects) { await writeFile(path.join(staging, redirectsFile), next); redirectsChanged = true; }
  }
  if (!isDeepStrictEqual(await readVehicleCatalogImport(staging), merged)) throw new Error("CSV doğrulaması başarısız: hazırlanan dosyalar birleşik ağaçla eşleşmiyor. Hiçbir şey yazılmadı.");
  if (redirectsChanged) await rename(path.join(staging, redirectsFile), redirectsPath);
  for (const [, file] of csvFiles) await rename(path.join(staging, file), path.join("data", file));
} finally { await rm(staging, { recursive: true, force: true }); }
if (!isDeepStrictEqual(await readVehicleCatalogImport(), merged)) throw new Error("CSV doğrulaması başarısız: data/ dosyaları beklenen ağaçla eşleşmiyor.");
console.log(`CSV dosyaları yazıldı. Sonraki adımlar:
  1. npm run test:vehicles
  2. data/vehicle_brands.csv, vehicle_models.csv, vehicle_types.csv${redirectsChanged ? " ve data/vehicle-model-redirects.json" : ""} dosyalarını commit edin
  3. Veritabanı: yerelde npm run db:vehicles; AWS'de import-vehicles.ts --dry-run → --tree-only → rebuild-product-fitments.ts (#1509, sahip onayıyla)`);
