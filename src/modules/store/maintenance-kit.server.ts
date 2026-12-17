import "server-only";
import { shownProductName } from "./product-name";
import { boundedQuery, db } from "@/lib/db";
import { storefrontCompanies } from "@/modules/suppliers/storefront-sources";
import { catalogSql, categoryProductIds, notSecondaryOffer, typeFittedIds, withBestOffers, type CatalogProduct } from "./catalog";
import { productPath } from "@/modules/seo/product-path";
import { getCatalogProductImages, type CatalogProductImage } from "./product-enrichment";
import { getManufacturerLogos, type ManufacturerLogo } from "./manufacturer-logos";
import { getVehicleOilSpec, kitOilProductIds } from "./vehicle-oil.server";
import { engineOilNameSql, notEngineOilNameSql, oilCapacity, plainEngineOilNameSql, vehicleOilFilters, type VehicleOilSpec } from "./vehicle-oil";
import { kitBuilderSlotKeys, kitSlots, kitTiers, kitTierPicks, resolveKitBrandClass, oilPackLitresOf, oilPackQuantity, type KitSlotKey, type KitTier } from "./maintenance-kit";
import { getOverrideSpecs } from "./product-specs";
import { staleCache } from "@/lib/stale-cache";

/** A product the shopper can put in a slot: the listing row priced by its best offer, with picture and brand logo. */
export type KitCandidate = {
  id: string;
  /** The offer sold (a secondary supplier's row when it is cheaper); what goes into the cart. */
  offerId: string;
  /** The product page. */
  href: string;
  /** The store brand and part number (#602): an admin's, else the supplier's. */
  name: string; brand: string; code: string;
  priceKurus: number; maxQuantity: number; stockLabel: string;
  image: CatalogProductImage | null; logo: ManufacturerLogo | null;
  /** Engine oil only: litres per pack read from the name, and the packs the vehicle's capacity needs. */
  packLitres: number | null; suggestedQuantity: number;
  /** Packs the vehicle's capacity needs, not capped by stock: what tiers rank by (filters: 1). */
  packsNeeded: number;
  /** The "Brand class" (Budget, Price/Performance, Premium): the admin's override, else the product's own, else its brand's curated tier, else the brand's majority (#1662). */
  brandClass: string | null;
};
export type KitSlotOptions = {
  key: KitSlotKey;
  /** Cheapest first; at most `perBrandLimit` per brand so one brand's size range does not crowd the list. */
  candidates: KitCandidate[];
  /** Engine oil: whether the candidates meet the vehicle's viscosity and approvals, or its viscosity only. */
  oilMatch?: "full" | "viscosity" | "none";
  /** The recommended product per tier (Ekonomik, Ustaların Tercihi, Premium), tiers without a product omitted. */
  tiers: { tier: KitTier; productId: string }[];
};
export type MaintenanceKitOptions = { slots: KitSlotOptions[]; oilSpec: VehicleOilSpec | null; oilCapacityLabel: string | null };

const perBrandLimit = 6;
const sellable = (product: CatalogProduct) => product.available && product.price_kurus !== null && product.max_quantity > 0;

/** Listed, sellable catalog rows among `ids`, priced by their best offer: commerce_catalog holds supplied rows only (#677). */
export async function sellableProducts(ids: string[]) {
  if (!ids.length) return [];
  const rows = (await db.query<CatalogProduct>(`SELECT * FROM (${catalogSql}) catalog WHERE catalog.id=ANY($2::uuid[]) AND ${notSecondaryOffer}`,
    [storefrontCompanies(), ids])).rows;
  return (await withBestOffers(rows)).filter(sellable).sort((a, b) => a.price_kurus! - b.price_kurus! || a.code.localeCompare(b.code, "tr"));
}

/** Keeps the cheapest `perBrandLimit` rows of each brand the store shows, overall order unchanged. */
function limitPerBrand<T extends { display_brand: string }>(rows: T[]) {
  const seen = new Map<string, number>();
  return rows.filter(row => { const n = (seen.get(row.display_brand) ?? 0) + 1; seen.set(row.display_brand, n); return n <= perBrandLimit; });
}

/**
 * Everything the kit builder needs for one vehicle type: per slot, the products linked to the vehicle in that
 * slot's category (engine oil: the oils meeting its recommended spec), each with picture, logo and best price.
 */
export async function maintenanceKitOptions(vehicleTypeId: string): Promise<MaintenanceKitOptions> {
  const [fitted, oilSpec] = await Promise.all([typeFittedIds(Number(vehicleTypeId)), getVehicleOilSpec(vehicleTypeId)]);
  const fittedSet = new Set(fitted);
  // The supplier's code and brand of every candidate: the picture is looked up by those, not by what the store shows.
  const sources = new Map<string, { id: string; code: string; brand: string }>();
  const candidates = (products: CatalogProduct[], spec: VehicleOilSpec | null) => products.map(product => {
    sources.set(product.id, { id: product.id, code: product.code, brand: product.brand });
    return toCandidate(product, spec);
  });
  const slots = await Promise.all(kitSlots.filter(slot => kitBuilderSlotKeys.includes(slot.key)).map(async (slot): Promise<KitSlotOptions> => {
    if (slot.key === "engineOil") {
      // Without a grade or an approval to match, any oil would be a guess.
      const filters = oilSpec ? vehicleOilFilters(oilSpec) : [];
      if (!filters.length) return { key: slot.key, candidates: [], oilMatch: "none", tiers: [] };
      let ids = await kitOilProductIds(vehicleTypeId, new Set(filters)), oilMatch: KitSlotOptions["oilMatch"] = filters.includes("approval") ? "full" : "viscosity";
      if (!ids.length && filters.length > 1) { ids = await kitOilProductIds(vehicleTypeId, new Set(["viscosity"])); oilMatch = "viscosity"; }
      const products = limitPerBrand(await sellableProducts(ids));
      return { key: slot.key, oilMatch: products.length ? oilMatch : "none", candidates: candidates(products, oilSpec), tiers: [] };
    }
    const inCategory = await categoryProductIds([], [slot.categoryId]);
    const products = limitPerBrand(await sellableProducts(inCategory.filter(id => fittedSet.has(id))));
    return { key: slot.key, candidates: candidates(products, null), tiers: [] };
  }));
  const all = slots.flatMap(slot => slot.candidates);
  const [images, logos, brandClasses] = await Promise.all([
    getCatalogProductImages([...sources.values()]),
    getManufacturerLogos([...new Set(all.map(candidate => candidate.brand))]),
    kitBrandClasses(all.map(candidate => candidate.id)),
  ]);
  for (const candidate of all) { candidate.image = images.get(candidate.id) ?? null; candidate.logo = logos.get(candidate.brand) ?? null; candidate.brandClass = brandClasses.get(candidate.id) ?? null; }
  for (const slot of slots) slot.tiers = kitTierPicks(slot.candidates).map(({ tier, candidate }) => ({ tier, productId: candidate.id }));
  return { slots, oilSpec, oilCapacityLabel: oilSpec ? oilCapacity(oilSpec) : null };
}

type BrandLevelClasses = Map<string, { curated: string | null; majority: string | null }>;

/**
 * Per master brand (brands.id): the curated tier (brand_tiers) and the class most of its exact-part classed products
 * carry (ties: the alphabetically first value). Brands with neither are absent.
 */
export async function kitBrandLevelClasses(): Promise<BrandLevelClasses> {
  // MATERIALIZED: without it the planner nested-loops supplier_brands against every classed item and filters on the
  // supplier_item_brand CASE (14.6M rows removed, 4.2 s on dev); with it the aggregate takes 0.2 s (#1662).
  const { rows } = await boundedQuery<{ brand_id: string; curated: string | null; majority: string | null }>("maintenance-kit.brandLevelClasses", `WITH items AS MATERIALIZED (
      SELECT f.supplier_item_id, f.value, s.supplier, supplier_item_brand(s.supplier,s.product_data) AS label
      FROM storefront_facet_specs f
      JOIN product_enrichment_shared_links l ON l.supplier_item_id=f.supplier_item_id
      JOIN supplier_items s ON s.id=l.supplier_item_id AND s.code=l.supplier_code AND s.product_data->>'uk'=l.supplier_brand
      WHERE f.key='Brand class' AND f.value=ANY($1::text[])
    ), classed AS (
      SELECT sb.brand_id, i.value, count(DISTINCT i.supplier_item_id) AS n
      FROM items i JOIN supplier_brands sb ON sb.supplier=i.supplier AND sb.label=i.label
      GROUP BY 1,2
    ), majority AS (
      SELECT DISTINCT ON (brand_id) brand_id, value FROM classed ORDER BY brand_id, n DESC, value
    )
    SELECT COALESCE(t.brand_id,m.brand_id)::text AS brand_id, t.tier AS curated, m.value AS majority
    FROM majority m FULL JOIN brand_tiers t ON t.brand_id=m.brand_id`, [kitTiers.map(tier => tier.brandClass)], 10_000);
  return new Map(rows.map(row => [row.brand_id, { curated: row.curated, majority: row.majority }]));
}
// Served stale while a refresh runs, so no request waits for a reload once loaded: the classes change with enrichment
// runs and a fill, so ten minutes old is fine. A failed load is not cached (kitBrandClasses degrades without it).
const brandLevelClasses = staleCache<BrandLevelClasses>(10 * 60_000, 1, { name: "kit-brand-classes" });
let warnedAt = 0;
/** The brand-level map, or an empty one when it cannot be loaded: the kit then ranks by own class and override only. */
async function loadBrandLevel(): Promise<BrandLevelClasses> {
  try {
    return await brandLevelClasses("all", kitBrandLevelClasses);
  } catch (error) {
    if (Date.now() - warnedAt > 60_000) {
      warnedAt = Date.now();
      console.warn("Maintenance kit: brand classes unavailable, ranking by own class only", error instanceof Error ? error.message : error);
    }
    return new Map();
  }
}

/**
 * The "Brand class" of each product (#1662), first that applies: the admin's override, the product's own class (exact-part
 * enrichment facet rows, like the catalog's property filter), the shown brand's curated tier (brand_tiers), the shown
 * brand's majority class (a failed brand-level load leaves those two out). The shown brand is the admin's store brand when one is set, by name (the lowest id among same-name brands; none when no master brand has that name, as the card shows the override text), else the supplier label's master brand. Store products stay classless. `brandLevel` is the per-brand map (cached by default).
 */
export async function kitBrandClasses(ids: string[], brandLevel: Promise<BrandLevelClasses> | BrandLevelClasses = loadBrandLevel()): Promise<Map<string, string>> {
  const classes = new Map<string, string>();
  if (!ids.length) return classes;
  const [rows, overrides, levels] = await Promise.all([
    db.query<{ id: string; own: string | null; brand_id: string | null }>(`SELECT s.id::text AS id,
        (SELECT min(f.value) FROM storefront_facet_specs f
          JOIN product_enrichment_shared_links l ON l.supplier_item_id=f.supplier_item_id
          WHERE f.supplier_item_id=s.id AND f.key='Brand class' AND s.code=l.supplier_code AND s.product_data->>'uk'=l.supplier_brand) AS own,
        CASE WHEN ov.brand IS NOT NULL THEN (SELECT min(b.id) FROM brands b WHERE b.name=ov.brand) ELSE sb.brand_id END::text AS brand_id
      FROM supplier_items s
      LEFT JOIN commerce_item_overrides ov ON ov.supplier_item_id=s.id
      LEFT JOIN supplier_brands sb ON sb.supplier=s.supplier AND sb.label=supplier_item_brand(s.supplier,s.product_data)
      WHERE s.id=ANY($1::uuid[])`, [ids]).then(result => result.rows),
    getOverrideSpecs(ids),
    brandLevel,
  ]);
  for (const row of rows) {
    const level = row.brand_id ? levels.get(row.brand_id) : undefined;
    const brandClass = resolveKitBrandClass({ own: row.own, overrides: overrides.get(row.id) ?? [], curated: level?.curated ?? null, majority: level?.majority ?? null });
    if (brandClass) classes.set(row.id, brandClass);
  }
  return classes;
}

function toCandidate(product: CatalogProduct, oilSpec: VehicleOilSpec | null): KitCandidate {
  const packLitres = oilSpec ? oilPackLitresOf(product) : null;
  const packsNeeded = oilSpec?.capacityMax ? oilPackQuantity(oilSpec.capacityMax, packLitres) : 1;
  return {
    id: product.id, offerId: product.offer_id ?? product.id, href: productPath(product), name: shownProductName(product), brand: product.display_brand, code: product.display_code,
    priceKurus: product.price_kurus!, maxQuantity: Math.min(99, product.max_quantity), stockLabel: product.stock_label,
    image: null, logo: null, packLitres, brandClass: null,
    suggestedQuantity: oilSpec?.capacityMax ? Math.min(Math.max(1, product.max_quantity), packsNeeded) : 1, packsNeeded,
  };
}

/**
 * The composite image's pieces: the products' pictures (bucket + key for a direct read) and which kit slot each
 * one fills, derived from the products themselves so the same ids always draw the same picture.
 */
export async function kitImageItems(productIds: string[]) {
  if (!productIds.length) return [];
  const rows = (await db.query<{ id: string; name: string; brand: string; code: string; display_brand: string; category_id: number | null; engine_oil: boolean }>(
    `SELECT catalog.id::text,catalog.name,catalog.brand,catalog.code,catalog.display_brand,
      (SELECT pc.category_id FROM product_source_categories pc JOIN storefront_enrichments e ON e.donor_item_id=pc.supplier_item_id
        WHERE e.supplier_item_id=catalog.id AND pc.source='trodo' AND pc.category_id=ANY($3::int[]) LIMIT 1) AS category_id,
      ((catalog.name ~* $4 OR catalog.name ~* $5) AND catalog.name !~* $6) AS engine_oil
     FROM (${catalogSql}) catalog WHERE catalog.id=ANY($2::uuid[])`,
    [storefrontCompanies(), productIds, kitSlots.filter(slot => slot.key !== "engineOil").map(slot => slot.categoryId),
      engineOilNameSql, plainEngineOilNameSql, notEngineOilNameSql])).rows;
  const byId = new Map(rows.map(row => [row.id, row]));
  const products = productIds.flatMap(id => byId.get(id) ?? []);
  // Looked up by the supplier's code and brand; the store brand (#602) is only returned for display.
  const images = await getCatalogProductImages(products);
  const mediaIds = [...new Set([...images.values()].map(image => image.src.split("/").pop()!))];
  const media = mediaIds.length ? (await db.query<{ id: string; bucket: string; object_key: string; content_type: string }>(
    "SELECT id::text,bucket,object_key,content_type FROM product_media_objects WHERE id=ANY($1::uuid[])", [mediaIds])).rows : [];
  const mediaById = new Map(media.map(row => [row.id, row]));
  return products.map(product => {
    const slot = kitSlots.find(candidate => candidate.categoryId === product.category_id) ?? (product.engine_oil ? kitSlots.find(candidate => candidate.key === "engineOil")! : null);
    const image = images.get(product.id);
    return { id: product.id, name: product.name, brand: product.display_brand, slot, media: image ? mediaById.get(image.src.split("/").pop()!) ?? null : null };
  });
}
