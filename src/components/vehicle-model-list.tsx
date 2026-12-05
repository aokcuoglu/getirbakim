import { getListedModelGroups } from "@/modules/store/catalog";
import { getMotorcycleModelIds } from "@/modules/store/vehicle-model-groups.server";
import { vehicleModelSections } from "@/modules/store/vehicle-model-sections";
import { VehicleModelListView } from "./vehicle-model-list-view";

// A make page's models (#639): each family with its generations, newest first, linking to the model pages. Only
// units that list a product are linked (the others' pages are 404). Units whose every series is a two-wheeler (REPXPERT
// body type, #674) are listed in a section of their own below the cars. The labels are built here and the list is
// rendered by a client view from compact props (#1212), so its markup is not sent twice.
export async function VehicleModelList({ brandId, makeName, makeSlug }: { brandId: string; makeName: string; makeSlug: string }) {
  const [groups, motorcycles] = await Promise.all([getListedModelGroups(brandId), getMotorcycleModelIds(brandId)]);
  const sections = vehicleModelSections(makeName, groups, motorcycles, { cars: `${makeName} modelleri`, motorcycles: `${makeName} motosiklet modelleri` });
  return <VehicleModelListView makeSlug={makeSlug} sections={sections} />;
}
