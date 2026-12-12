import { getCatalogVehicle, getFamilyVehicles, getVehicleBrands, getVehicleModels, getModelVehicles, searchVehicleCatalog } from "@/modules/store/vehicle-catalog.server";
import { vehicleMakeLabel, vehicleSeriesLabel } from "@/modules/store/vehicle-label";
import { generationUnits } from "@/modules/store/generation-pick.server";
import { slugPattern } from "@/modules/seo/paths";
import { categoryFitGroups } from "@/modules/store/catalog";
import { getStoreCategories } from "@/modules/store/categories";
import { generationPickNotes, withinBudget } from "@/modules/store/generation-pick";
import { parseFitTypeIds } from "@/modules/store/vehicle-picker";
import { getMakeMenu } from "@/modules/store/make-menu.server";
import { yearListingUnits } from "@/modules/store/year-listing.server";
import { getVehicleLogo } from "@/modules/store/storefront-logos";

// The picker's category question is optional: past this the types stay separate choices.
const fitGroupsBudgetMs = 2500;

/** Vehicle type ids that fit the same products of the category, as groups; each id alone when the category or the read is not available. */
async function fitGroups(ids: string[], categorySlug: string | null) {
  const alone = ids.map(id => [id]);
  if (!categorySlug || !slugPattern.test(categorySlug)) return alone;
  const load = (async () => {
    const all = await getStoreCategories();
    const category = all.find(item => item.slug === categorySlug);
    return category ? (await categoryFitGroups(ids.map(Number), category, all)).map(group => group.map(String)) : null;
  })();
  return await withinBudget(load, fitGroupsBudgetMs, null, error => console.error("Category fit groups could not be loaded", error)) ?? alone;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim();
  if (query && query.length > 120) return Response.json({ error: "Arama en fazla 120 karakter olabilir." }, { status: 400 });
  const rawOffset = params.get("offset") ?? "0";
  const offset = Number(rawOffset);
  if (!Number.isSafeInteger(offset) || offset < 0) return Response.json({ error: "Geçersiz sayfa." }, { status: 400 });
  try {
    if (query) return Response.json(await searchVehicleCatalog(query, offset));
    // The header make menu (#1772): a make's model families and their units.
    const menuMake = params.get("menuMake");
    if (menuMake !== null) {
      const families = slugPattern.test(menuMake) ? await getMakeMenu(menuMake) : null;
      return families ? Response.json({ families }) : Response.json({ error: "Marka bulunamadı." }, { status: 404 });
    }
    const modelId = params.get("modelId"), brandId = params.get("brandId"), vehicleId = params.get("vehicleId");
    const fitIds = params.get("fitGroups");
    if (fitIds) {
      const ids = parseFitTypeIds(fitIds);
      if (!ids) return Response.json({ error: "Geçersiz araç listesi." }, { status: 400 });
      return Response.json({ fitGroups: await fitGroups(ids, params.get("category")) });
    }
    if (vehicleId) {
      const vehicle = await getCatalogVehicle(vehicleId);
      return vehicle ? Response.json({ vehicles: [vehicle] }) : Response.json({ error: "Araç bulunamadı." }, { status: 404 });
    }
    if (modelId) {
      const vehicles = await getModelVehicles(modelId);
      return vehicles ? Response.json({ vehicles }) : Response.json({ error: "Model bulunamadı." }, { status: 404 });
    }
    const familyKey = params.get("family");
    // "Motorumu bilmiyorum" (#1756): the family's units with a model-year listing in the category.
    const yearParam = params.get("yearListing");
    if (brandId && familyKey && yearParam !== null) {
      const year = Number(yearParam), now = new Date().getFullYear();
      if (!/^\d{4}$/.test(yearParam) || year < 1950 || year > now + 1 || familyKey.length > 60) return Response.json({ error: "Geçersiz model yılı." }, { status: 400 });
      const units = await yearListingUnits(brandId, familyKey, year, params.get("category"));
      return units ? Response.json({ yearUnits: units }) : Response.json({ error: "Model bulunamadı." }, { status: 404 });
    }
    if (brandId && familyKey !== null) {
      if (!familyKey || familyKey.length > 60) return Response.json({ error: "Model bulunamadı." }, { status: 404 });
      const family = await getFamilyVehicles(brandId, familyKey);
      return family ? Response.json({ family }) : Response.json({ error: "Model bulunamadı." }, { status: 404 });
    }
    if (brandId) {
      const models = await getVehicleModels(brandId);
      if (!models) return Response.json({ error: "Marka bulunamadı." }, { status: 404 });
      // A generation-pick category's picker (#1702, #1705) also asks for the make's generation units; any other value is ignored.
      const category = params.get("category");
      let units: Awaited<ReturnType<typeof generationUnits>>;
      let unitNotes: ReturnType<typeof generationPickNotes>;
      if (category && slugPattern.test(category)) {
        // An optional extra: a failing or slow read leaves the series list as it is.
        try {
          units = await generationUnits(brandId, category);
          // The sheet opened from the header has no category notes of its own (#1823).
          const node = units && (await getStoreCategories()).find(item => item.slug === category);
          unitNotes = node ? generationPickNotes(node) : undefined;
        } catch (error) { console.error("Generation units could not be loaded", error); }
      }
      return Response.json({ models: models.map(model => ({ ...model, label: vehicleSeriesLabel(model.name) })), ...(units ? { units } : {}), ...(unitNotes ? { unitNotes } : {}) });
    }
    return Response.json({ brands: (await getVehicleBrands()).map(brand => ({ ...brand, label: vehicleMakeLabel(brand.name), logo: getVehicleLogo(brand.name) })) });
  } catch (error) {
    console.error("Vehicle catalog could not be loaded", error);
    return Response.json({ error: "Araç verileri yüklenemedi. Lütfen tekrar dene." }, { status: 500 });
  }
}
