import { readableProductName } from "./product-name";
import { vehicleModelGroupFamilies, vehicleModelGroupYears, vehicleModelLabels, type VehicleModelGroup } from "./vehicle-model-groups";

/** A model family: its title and its units as [slug, label, years or ""]. */
export type VehicleModelFamily = [title: string, models: [slug: string, label: string, years: string][]];
export type VehicleModelSection = { id: string; title: string; families: VehicleModelFamily[] };

/**
 * The model sections of a make (#639, #1706): units whose every series is a two-wheeler go to a section of their own
 * below the cars. Pure, so the make page and a make × category page build the same compact props for the client view.
 */
export function vehicleModelSections(makeName: string, groups: VehicleModelGroup[], motorcycles: ReadonlySet<string>, titles: { cars: string; motorcycles: string }): VehicleModelSection[] {
  const isMotorcycle = (group: VehicleModelGroup) => group.models.every(series => motorcycles.has(series.id));
  return [
    { id: "vehicle-models", title: titles.cars, groups: groups.filter(group => !isMotorcycle(group)) },
    { id: "motorcycle-models", title: titles.motorcycles, groups: groups.filter(isMotorcycle) },
  ].filter(section => section.groups.length).map(({ id, title, groups }) => ({
    id, title,
    families: vehicleModelGroupFamilies(groups).map((family): VehicleModelFamily => [readableProductName(family.family),
      family.groups.map((group): [string, string, string] => [group.slug, vehicleModelLabels(makeName, group).model, vehicleModelGroupYears(group) ?? ""])]),
  }));
}
