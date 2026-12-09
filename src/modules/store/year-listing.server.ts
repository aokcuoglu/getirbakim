import "server-only";
import { getStoreCategories } from "./categories";
import { listingTotal } from "./catalog";
import { getFamilyVehicles, getVehicleBrands } from "./vehicle-catalog.server";
import { vehicleBrandSlug } from "./vehicle-catalog";
import { fitsModelYear } from "./vehicle-picker";
import { withinBudget } from "./generation-pick";
import { listingUrl } from "@/modules/seo/paths";

export type YearUnitLink = { slug: string; label: string; years: string | null; href: string };

// A cold model-year count reads every type's fits once; past this the unit is linked unchecked.
const yearCountBudgetMs = 5000;

/**
 * "Motorumu bilmiyorum" (#1756): the model page units of a family that have a type for the model year, each linked to
 * its model-year listing in the category (the model page itself for the root category or none). A unit whose year
 * listing is empty is left out, so a link never ends in an empty list. Null for an unknown make or family.
 */
export async function yearListingUnits(brandId: string, familyKey: string, year: number, categorySlug: string | null): Promise<YearUnitLink[] | null> {
  const [family, brands, categories] = await Promise.all([getFamilyVehicles(brandId, familyKey), getVehicleBrands(), getStoreCategories()]);
  const brand = brands.find(item => item.id === brandId);
  if (!family || !brand) return null;
  const category = categorySlug && categorySlug !== "yedek-parca" && categories.some(item => item.slug === categorySlug) ? categorySlug : undefined;
  const make = vehicleBrandSlug(brand.name), now = new Date().getFullYear();
  const seriesIds = new Set(family.types.filter(type => fitsModelYear(type, year, now)).map(type => type.modelId));
  const units = new Map<string, Omit<YearUnitLink, "href">>();
  // A unit whose every series of the year is a van or another commercial body says so (the registration's "Cinsi").
  const yearSeries = family.series.filter(series => series.unit && seriesIds.has(series.id));
  for (const series of yearSeries) if (series.unit && !units.has(series.unit.slug)) {
    const commercial = yearSeries.every(other => other.unit?.slug !== series.unit!.slug || other.kind === "commercial");
    units.set(series.unit.slug, { ...series.unit, label: commercial ? `${series.unit.label} (ticari)` : series.unit.label });
  }
  const links = await Promise.all([...units.values()].map(async unit => {
    const query = { category, make, model: unit.slug, year: String(year) };
    const total = await withinBudget(listingTotal(query), yearCountBudgetMs, 1, error => console.error("Model year count could not be read", error));
    return total > 0 ? { ...unit, href: listingUrl({ category, make, model: unit.slug }, { year: String(year) }) } : null;
  }));
  return links.filter(link => link !== null);
}
