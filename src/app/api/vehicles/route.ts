import { getCatalogVehicle, getVehicleBrands, getVehicleModels, getModelVehicles, searchVehicleCatalog } from "@/modules/store/vehicle-catalog.server";
import { vehicleMakeLabel, vehicleSeriesLabel } from "@/modules/store/vehicle-label";
import { generationUnits } from "@/modules/store/generation-pick.server";
import { slugPattern } from "@/modules/seo/paths";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const query = params.get("q")?.trim();
  if (query && query.length > 120) return Response.json({ error: "Arama en fazla 120 karakter olabilir." }, { status: 400 });
  const rawOffset = params.get("offset") ?? "0";
  const offset = Number(rawOffset);
  if (!Number.isSafeInteger(offset) || offset < 0) return Response.json({ error: "Geçersiz sayfa." }, { status: 400 });
  try {
    if (query) return Response.json(await searchVehicleCatalog(query, offset));
    const modelId = params.get("modelId"), brandId = params.get("brandId"), vehicleId = params.get("vehicleId");
    if (vehicleId) {
      const vehicle = await getCatalogVehicle(vehicleId);
      return vehicle ? Response.json({ vehicles: [vehicle] }) : Response.json({ error: "Araç bulunamadı." }, { status: 404 });
    }
    if (modelId) {
      const vehicles = await getModelVehicles(modelId);
      return vehicles ? Response.json({ vehicles }) : Response.json({ error: "Model bulunamadı." }, { status: 404 });
    }
    if (brandId) {
      const models = await getVehicleModels(brandId);
      if (!models) return Response.json({ error: "Marka bulunamadı." }, { status: 404 });
      // A generation-pick category's picker (#1702, #1705) also asks for the make's generation units; any other value is ignored.
      const category = params.get("category");
      let units: Awaited<ReturnType<typeof generationUnits>>;
      if (category && slugPattern.test(category)) {
        // An optional extra: a failing or slow read leaves the series list as it is.
        try { units = await generationUnits(brandId, category); }
        catch (error) { console.error("Generation units could not be loaded", error); }
      }
      return Response.json({ models: models.map(model => ({ ...model, label: vehicleSeriesLabel(model.name) })), ...(units ? { units } : {}) });
    }
    return Response.json({ brands: (await getVehicleBrands()).map(brand => ({ ...brand, label: vehicleMakeLabel(brand.name) })) });
  } catch (error) {
    console.error("Vehicle catalog could not be loaded", error);
    return Response.json({ error: "Araç verileri yüklenemedi. Lütfen tekrar dene." }, { status: 500 });
  }
}
