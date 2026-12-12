import "server-only";
import { catalogRowsByIds, withBestOffers } from "./catalog";
import { getCatalogProductImages } from "./product-enrichment";
import { getManufacturerLogos } from "./manufacturer-logos";
import { listingCardModel } from "./listing-card";
import { engineOils, getVehicleOilSpec } from "./vehicle-oil.server";
import { getFamilyVehicles, getVehicleBrands, getVehicleModels, savedVehicleImage } from "./vehicle-catalog.server";
import { vehicleModelFamilies, type VehicleImage } from "./vehicle-catalog";
import { fitsModelYear } from "./vehicle-picker";
import { db } from "@/lib/db";
import { currentVehicle, garageVehicleLabel } from "./garage";
import { currentAccount } from "@/modules/auth/session";
import { capacityText, compareGrades, oilLineKey, oilLineName, oilUsage, type OilUsage } from "./oil-guide";

/** One pack size of a product line, with what the cart needs. */
export type OilPack = { id: string; purchaseId: string; name: string; href: string; litres: number | null; price: string; hasPrice: boolean; available: boolean; maxQuantity: number;
  /** The listed price in kuruş (null without one), for the brand cards' "from" price. */
  kurus: number | null };
/** A product line: the same oil in its pack sizes (1 L, 4 L, 5 L…). */
export type OilLine = { key: string; brand: string; logo?: { src: string; width: number; height: number }; name: string; image?: string; href: string;
  grades: string[]; acea: string[]; usage: OilUsage; packs: OilPack[] };
export type OilGuideData = {
  lines: OilLine[];
  /** Grades with at least one line, thin to thick, and how many lines each has. */
  grades: { grade: string; count: number }[];
  /** The garage vehicle's recommendation, when its type has an oil sheet. */
  vehicle: { label: string; grades: string[]; acea: string[]; capacity: string | null; capacityMax: number | null;
    /** True when read from the model's engines for the year (no engine saved): the guide says "genellikle". */
    estimated: boolean } | null;
  /** The saved vehicle's picture, with or without oil data. */
  vehicleImage: VehicleImage | null;
};

/**
 * A vehicle saved without an engine: the oil sheets of its model family's types built in that year. The grade most of
 * them name, the ACEA classes those types share and their capacity range; null when none has a sheet.
 */
async function familyOil(make: string, model: string, year: number) {
  const brand = (await getVehicleBrands()).find(item => item.name === make);
  const models = brand ? await getVehicleModels(brand.id) : null;
  const family = brand && models ? vehicleModelFamilies(models).find(item => item.name === model) : undefined;
  // The year's types; a series dated before its first type (Ecosport II from 2011, types from 2013) falls back to all of them.
  const all = brand && family ? (await getFamilyVehicles(brand.id, family.key))?.types ?? [] : [];
  const inYear = all.filter(type => fitsModelYear(type, year, new Date().getFullYear()));
  const types = inYear.length ? inYear : all;
  if (!types.length) return null;
  const rows = (await db.query<{ viscosities: string[]; acea: string[]; capacity_min_l: string | null; capacity_max_l: string | null }>(
    "SELECT viscosities,acea,capacity_min_l::text,capacity_max_l::text FROM vehicle_type_oil_specs WHERE vehicle_type_id=ANY($1::int[])", [types.map(type => Number(type.id))])).rows;
  if (!rows.length) return null;
  const votes = new Map<string, number>();
  for (const row of rows) for (const grade of new Set(row.viscosities)) votes.set(grade, (votes.get(grade) ?? 0) + 1);
  const top = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!top) return null;
  const named = rows.filter(row => row.viscosities.includes(top));
  const acea = [...new Set(named.flatMap(row => row.acea))].filter(value => named.every(row => row.acea.includes(value)));
  const caps = named.flatMap(row => [row.capacity_min_l, row.capacity_max_l]).filter((value): value is string => value !== null).map(Number);
  return { viscosities: [top], acea, capacityMin: caps.length ? Math.min(...caps) : null, capacityMax: caps.length ? Math.max(...caps) : null };
}

/** One pack per size: the orderable one first, then the cheapest; sizes small to large. */
function onePerSize(packs: OilPack[]): OilPack[] {
  const best = new Map<string, OilPack>();
  const cost = (pack: OilPack) => pack.kurus ?? Number.MAX_SAFE_INTEGER;
  for (const pack of packs) {
    const size = String(pack.litres), kept = best.get(size);
    if (!kept || (pack.available && !kept.available) || (pack.available === kept.available && cost(pack) < cost(kept))) best.set(size, pack);
  }
  return [...best.values()].sort((a, b) => (a.litres ?? 99) - (b.litres ?? 99));
}

/** Every saleable engine oil that states a grade, grouped into lines; the garage vehicle's recommendation beside them. */
export async function oilGuideData(): Promise<OilGuideData> {
  const [oils, account, saved] = await Promise.all([engineOils(), currentAccount(), currentVehicle()]);
  const specs = new Map(oils.filter(oil => oil.spec?.viscosities.length).map(oil => [oil.id, oil]));
  const products = await withBestOffers(await catalogRowsByIds([...specs.keys()]));
  const [images, logos, vehicleOil] = await Promise.all([
    getCatalogProductImages(products),
    getManufacturerLogos(products.map(product => product.display_brand)),
    saved?.vehicleId ? getVehicleOilSpec(saved.vehicleId) : saved ? familyOil(saved.make, saved.model, saved.year).catch(() => null) : null,
  ]);
  const vehicleImage = saved ? await savedVehicleImage(saved).catch(() => null) : null;
  const discountPercent = account?.approved && account.role === "service" ? account.discount_percent : undefined;
  const lines = new Map<string, OilLine & { names: string[] }>();
  for (const product of products) {
    const oil = specs.get(product.id);
    // A car's oil: drums and workshop cans (over 10 L) stay in the catalog.
    if (!oil?.spec || (oil.litres !== null && oil.litres > 10)) continue;
    const card = listingCardModel({ product, image: images.get(product.id), logo: logos.get(product.display_brand), discountPercent });
    // The supplier's own name tells lines apart; the card's shopper name is often only "Motor Yağı".
    const key = oilLineKey(product.display_brand, product.name);
    const pack: OilPack = { kurus: product.price_kurus, id: card.id, purchaseId: card.purchaseId, name: card.name, href: card.href, litres: oil.litres, price: card.price, hasPrice: card.hasPrice, available: card.available && card.hasPrice, maxQuantity: card.maxQuantity };
    const line = lines.get(key);
    if (line) {
      line.packs.push(pack); line.names.push(product.name);
      line.grades = [...new Set([...line.grades, ...oil.spec.viscosities])];
      line.acea = [...new Set([...line.acea, ...oil.spec.acea])];
      if (!line.image && card.image) line.image = card.image;
    } else {
      lines.set(key, { key, brand: product.display_brand, ...(card.logo && { logo: card.logo }), name: card.name, ...(card.image && { image: card.image }), href: card.href,
        grades: oil.spec.viscosities, acea: oil.spec.acea, usage: "general", packs: [pack], names: [product.name] });
    }
  }
  const finished = [...lines.values()].map(({ names, ...line }) => ({
    ...line, name: oilLineName(names), usage: oilUsage(line.acea, line.grades),
    packs: onePerSize(line.packs),
  })).sort((a, b) => a.brand.localeCompare(b.brand, "tr") || a.name.localeCompare(b.name, "tr"));
  const counts = new Map<string, number>();
  for (const line of finished) for (const grade of line.grades) counts.set(grade, (counts.get(grade) ?? 0) + 1);
  return {
    lines: finished,
    grades: [...counts].map(([grade, count]) => ({ grade, count })).sort((a, b) => compareGrades(a.grade, b.grade)),
    vehicle: saved && vehicleOil ? { label: garageVehicleLabel(saved), grades: vehicleOil.viscosities, acea: vehicleOil.acea,
      capacity: capacityText(vehicleOil.capacityMin, vehicleOil.capacityMax), capacityMax: vehicleOil.capacityMax ?? vehicleOil.capacityMin, estimated: !saved.vehicleId } : null,
    vehicleImage: vehicleImage ?? null,
  };
}
