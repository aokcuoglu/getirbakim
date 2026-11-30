// Model page addresses a vehicle catalog change moved (#1519): "<make slug>/<old model slug>" → the model slug that took
// over, or null when the old address has no single successor (the make page answers). Pure; the data file is appended to by
// `npm run vehicles:parts2world -- --allow-slug-loss` (docs/vehicle-catalog.md).
import redirects from "../../../data/vehicle-model-redirects.json";
import { listingPath, slugPattern } from "../seo/paths";

export type VehicleModelRedirects = Record<string, string | null>;

const moved: VehicleModelRedirects = redirects;

/** The permanent address of a listing whose model slug no longer exists, or undefined when nothing was moved. */
export function movedModelPath({ category, make, model }: { category?: string; make?: string; model?: string }) {
  if (!make || !model || (category !== undefined && !slugPattern.test(category))) return undefined;
  const key = `${make}/${model}`;
  if (!Object.hasOwn(moved, key)) return undefined;
  return listingPath({ categorySlug: category, makeSlug: make, modelSlug: moved[key] ?? undefined });
}

export type SlugMove = { makeSlug: string; slug: string; movedTo: string[] };

/**
 * `existing` plus the lost addresses of one import: a single successor slug is the target, none or several send the old
 * address to the make page (null). Targets that pointed at a newly lost slug are repointed (no chains), and addresses that
 * are live again are dropped. `live` holds "<make slug>/<model slug>" of the merged tree. Never mutates its input.
 */
export function mergeSlugMoves(existing: VehicleModelRedirects, moves: SlugMove[], live: Set<string>): VehicleModelRedirects {
  const next: VehicleModelRedirects = { ...existing };
  const added = new Map<string, string | null>();
  for (const { makeSlug, slug, movedTo } of moves) added.set(`${makeSlug}/${slug}`, movedTo.length === 1 ? movedTo[0] : null);
  for (const [key, target] of Object.entries(next)) {
    if (target === null) continue;
    const make = key.slice(0, key.indexOf("/"));
    const lost = added.get(`${make}/${target}`);
    if (lost !== undefined) next[key] = lost;
  }
  for (const [key, target] of added) next[key] = target;
  for (const key of Object.keys(next)) if (live.has(key)) delete next[key];
  return next;
}
