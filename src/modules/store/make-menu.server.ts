import "server-only";
import { staleCache, weighJson } from "@/lib/stale-cache";
import { getListedModelGroups } from "./catalog";
import { makeMenuFamilies, type MakeMenuFamily } from "./make-menu";
import { getVehicleBrandBySlug } from "./vehicle-catalog.server";
import { getVehicleModelImages } from "./vehicle-images.server";
import { getMotorcycleModelIds } from "./vehicle-model-groups.server";

const cachedMenus = staleCache<MakeMenuFamily[]>(10 * 60 * 1000, 120, { name: "make-menu", weigh: weighJson, maxWeight: 4 * 1024 * 1024 });

/** The header make menu's families of a make (#1772): only units that list products (their pages exist); null for an unknown make. */
export async function getMakeMenu(makeSlug: string) {
  const make = await getVehicleBrandBySlug(makeSlug);
  if (!make) return null;
  return cachedMenus(make.id, async () => {
    const [groups, motorcycles] = await Promise.all([getListedModelGroups(make.id), getMotorcycleModelIds(make.id)]);
    const images = await getVehicleModelImages(groups.flatMap(group => group.models.map(series => series.id)));
    return makeMenuFamilies(make.name, groups, images, motorcycles);
  });
}
