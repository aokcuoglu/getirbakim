// Fetches the parts2world vehicle tree into a resumable on-disk cache (#1508). The transport is injected, so this module
// knows paths and files only: manufacturers/ → models/{manuId}/ → modifications/{manuId}/{modelId}/.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { manufacturerIds, modelIds, modificationKey, type SourceAnswers } from "./parts2world-vehicle-sync";

/** Resolves the JSON answer of a source path; null = the source says 404. */
export type TreeFetcher = (path: string) => Promise<unknown | null>;
/** Full API path of a tree path (client.catalog only accepts paths matching catalogPathPattern). */
export const vehicleTreeApiPath = (relative: string) => `/api/v2/tecdoc/${relative}`;

/** A fetcher that opens the network side (run lock, tunnel check) only when the first uncached path is asked for, so a run
 *  answered from the cache needs neither the database nor the source. `close` releases what `start` took; safe if never started. */
export function lazyTreeFetcher(start: () => Promise<{ fetch: TreeFetcher; close(): Promise<void> }>) {
  let opened: ReturnType<typeof start> | null = null;
  return {
    fetch: (async (sourcePath: string) => (await (opened ??= start())).fetch(sourcePath)) as TreeFetcher,
    async close() { if (opened) await opened.then(side => side.close(), () => undefined); },
  };
}

export type TreeProgress = { path: string; fetched: number; cached: number };

export type FetchedTree = { answers: Required<SourceAnswers>; incomplete: string[]; fetched: number; cached: number };

async function readCache(file: string): Promise<{ hit: false } | { hit: true; value: unknown }> {
  try {
    return { hit: true, value: JSON.parse(await readFile(file, "utf8")) as unknown };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { hit: false };
    throw error;
  }
}

async function writeCache(file: string, value: unknown) {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(value));
  await rename(temporary, file);
}

export async function fetchVehicleTree(options: {
  fetch: TreeFetcher;
  cacheDir: string;
  refetch?: boolean;
  /** Errors for which a model/brand branch is left out (reported as incomplete) instead of stopping the run. */
  skippable?: (error: unknown) => boolean;
  onProgress?: (progress: TreeProgress) => void;
}): Promise<FetchedTree> {
  const { fetch, cacheDir, refetch = false, skippable = () => false, onProgress } = options;
  const answers: Required<SourceAnswers> = { manufacturers: null, models: new Map(), modifications: new Map(), incomplete: [] };
  let fetched = 0, cached = 0;

  // Cache hit → no request. A failing fetch stops the run (the cache written so far makes the next run resume) unless skippable.
  async function load(sourcePath: string, file: string, tolerate: boolean): Promise<{ ok: true; value: unknown | null } | { ok: false }> {
    const target = path.join(cacheDir, file);
    if (!refetch) {
      const hit = await readCache(target);
      if (hit.hit) { cached++; onProgress?.({ path: sourcePath, fetched, cached }); return { ok: true, value: hit.value }; }
    }
    try {
      const value = await fetch(sourcePath);
      await writeCache(target, value);
      fetched++;
      onProgress?.({ path: sourcePath, fetched, cached });
      return { ok: true, value };
    } catch (error) {
      if (!tolerate || !skippable(error)) throw error;
      return { ok: false };
    }
  }

  const manufacturers = await load("manufacturers/", "manufacturers.json", false);
  if (!manufacturers.ok || manufacturers.value === null) throw new Error("parts2world manufacturers/ answered 404");
  answers.manufacturers = manufacturers.value;
  for (const brandId of manufacturerIds(manufacturers.value)) {
    const models = await load(`models/${brandId}/`, `models/${brandId}.json`, true);
    if (!models.ok) { answers.incomplete.push(`models/${brandId}`); continue; }
    answers.models.set(brandId, models.value);
    if (models.value === null) continue;
    for (const modelId of modelIds(models.value, `models/${brandId}`)) {
      const mods = await load(`modifications/${brandId}/${modelId}/`, `modifications/${brandId}/${modelId}.json`, true);
      if (!mods.ok) { answers.incomplete.push(`modifications/${modificationKey(brandId, modelId)}`); continue; }
      answers.modifications.set(modificationKey(brandId, modelId), mods.value);
    }
  }
  return { answers, incomplete: answers.incomplete, fetched, cached };
}

/** fetchVehicleTree on a lazy fetcher that is always closed (lock released, pool ended) before the result or error returns. */
export async function fetchVehicleTreeClosing(
  live: { fetch: TreeFetcher; close(): Promise<void> },
  options: Omit<Parameters<typeof fetchVehicleTree>[0], "fetch">,
): Promise<FetchedTree> {
  try { return await fetchVehicleTree({ ...options, fetch: live.fetch }); } finally { await live.close(); }
}
