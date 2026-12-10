import "server-only";
import { cache } from "react";
import { boundedQuery } from "@/lib/db";
import { staleCache, weighJson } from "@/lib/stale-cache";
import { failureHold } from "@/lib/ttl-cache";
import { binder, vehicleTypeMatch } from "@/modules/search/sql";
import { getListedModelGroups } from "./catalog";
import { getVehicleModelGroups } from "./vehicle-model-groups.server";
import { resolveVehicleOnly, vehicleOnlyWords, type VehicleOnlyMatch } from "./vehicle-only-search";

const maxModels = 60;
const timeoutMs = 1500;
// The whole read (the model read, the make's units and its listed units) answers within this; the cache fills on in the background.
const deadlineMs = 1500;
const holdMs = 30 * 1000;
const slowKeys = failureHold(() => holdMs, 500);
const timedOut = Symbol("timedOut");
const cached = staleCache<VehicleOnlyMatch | null>(10 * 60 * 1000, 500, { name: "vehicle-only", weigh: weighJson, maxWeight: 2 * 1024 * 1024 });

/**
 * What a search naming only a vehicle leads to (#1873), see resolveVehicleOnly. One read finds the series whose every
 * type matches the words (a series half matching, "clio 1.5 dci", is no vehicle name). Null when the words name no
 * vehicle, name several makes or the read failed: the search then runs as it was.
 */
export const vehicleOnlySearch = cache(async (raw: string, mode: "all" | "code"): Promise<VehicleOnlyMatch | null> => {
  const read = vehicleOnlyWords(raw, mode);
  if (!read) return null;
  const key = read.words.join(" ");
  try {
    if (slowKeys.failure(key)) return null;
    const load = cached(key, async () => {
      const values: unknown[] = [];
      const bind = binder(values);
      const { rows } = await boundedQuery<{ id: string; brandId: string; make: string }>(`store.vehicleOnly words=${read.words.length}`,
        `WITH types AS MATERIALIZED (SELECT v.id, v.model_id FROM vehicle_types v WHERE ${vehicleTypeMatch("v", { ...read.parsed, years: [] }, bind)}),
          models AS MATERIALIZED (SELECT v.model_id, count(*) = count(t.id) AS whole FROM vehicle_types v LEFT JOIN types t ON t.id = v.id
            WHERE v.model_id IN (SELECT model_id FROM types) GROUP BY 1)
         SELECT m.id::text AS id, m.brand_id::text AS "brandId", b.display_name AS make
         FROM models x JOIN vehicle_models m ON m.id = x.model_id JOIN vehicle_brands b ON b.id = m.brand_id
         WHERE x.whole LIMIT ${maxModels + 1}`, values, timeoutMs);
      if (!rows.length || rows.length > maxModels || new Set(rows.map(row => row.brandId)).size > 1) return null;
      const [{ brandId, make }] = rows;
      const [groups, listed] = await Promise.all([getVehicleModelGroups(brandId), getListedModelGroups(brandId)]);
      return resolveVehicleOnly({ parsed: read.parsed, typedWords: read.words.length, wholeModelIds: new Set(rows.map(row => row.id)), groups,
        listedSlugs: new Set(listed.map(group => group.slug)), make: { name: make } });
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let answer: Awaited<typeof load> | typeof timedOut;
    try {
      answer = await Promise.race([load, new Promise<typeof timedOut>(resolve => { timer = setTimeout(() => resolve(timedOut), deadlineMs); })]);
    } finally {
      clearTimeout(timer);
    }
    if (answer === timedOut) {
      // The load goes on and fills the cache; a failure of it must not surface as an unhandled rejection.
      load.catch(() => {});
      slowKeys.hold(key, timedOut);
      return null;
    }
    return answer;
  } catch (error) {
    // An extra above the results: a slow or failing read leaves the search as it was.
    slowKeys.hold(key, error);
    console.warn("vehicleOnlySearch failed", error);
    return null;
  }
});
