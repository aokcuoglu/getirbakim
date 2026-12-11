import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { staleCache, weighJson } from "@/lib/stale-cache";
import { oilPackLitresOf } from "./maintenance-kit";
import { applySpecOverrides } from "./product-spec-display";
import { getOverrideSpecs } from "./product-specs";
import { storefrontCompanies } from "@/modules/suppliers/storefront-sources";
import { engineOilListing, engineOilNameSql, notEngineOilNameSql, oilMatches, oilSpecificationKeys, plainEngineOilNameSql, vehicleOilFilters,
  type OilFilter, type ProductOilSpec, type VehicleOilSpec } from "./vehicle-oil";

type OilRow = { viscosities: string[]; acea: string[]; api: string[]; approvals: string[]; capacity_min_l: string | null; capacity_max_l: string | null };

/** The vehicle type's recommended engine oil; null when the oil sheet has no row for it. */
export const getVehicleOilSpec = cache(async (vehicleTypeId: string | null | undefined): Promise<VehicleOilSpec | null> => {
  if (!vehicleTypeId || !/^\d{1,9}$/.test(vehicleTypeId)) return null;
  const row = (await db.query<OilRow>(`SELECT viscosities,acea,api,approvals,capacity_min_l::text,capacity_max_l::text
   FROM vehicle_type_oil_specs WHERE vehicle_type_id=$1`, [vehicleTypeId])).rows[0];
  return row ? { viscosities: row.viscosities, acea: row.acea, api: row.api, approvals: row.approvals,
    capacityMin: row.capacity_min_l === null ? null : Number(row.capacity_min_l), capacityMax: row.capacity_max_l === null ? null : Number(row.capacity_max_l) } : null;
});

// A candidate engine oil: a listed row whose name has a grade or "motor yağı" and no other fluid's name (engineOilListing decides) ($1 companies, $2-$4 name patterns).
const oilCandidateWhere = `(catalog.source='store' OR catalog.company=ANY($1::text[])) AND (catalog.name ~* $2 OR catalog.name ~* $3) AND catalog.name !~* $4`;

/** `spec` null: titled only "motor yağı", no grade to read; `described`: listed on its title or description rather than a grade in its name. */
type EngineOil = { id: string; spec: ProductOilSpec | null; litres: number | null; described: boolean };

// Engine oils change only with supplier syncs and enrichment imports, like the catalog's other id lists.
const cachedOils = staleCache<EngineOil[]>(10 * 60 * 1000, 1,{name:"vehicle-oils",weigh:weighJson});
/**
 * Every listed engine oil with the specs it states (none for a bare "motor yağı" title) and its pack size in litres (null when
 * neither the name nor such a title's description has one). Candidates come from one regex pass over product names
 * (a grade such as "5W-30", or "MOTOR YAĞI"); their trusted enrichment specifications (with the admin's overrides, #623) are then read by id.
 * Expanding every enrichment's specifications to find oils instead scans the whole enrichment table.
 */
export const engineOils = () => cachedOils("all", async () => {
  const candidates = (await db.query<{ id: string; name: string; description: string }>(`SELECT catalog.id::text,catalog.name,catalog.description FROM storefront_catalog_entries catalog
   WHERE ${oilCandidateWhere}`,
  [storefrontCompanies(), engineOilNameSql, plainEngineOilNameSql, notEngineOilNameSql])).rows;
  if (!candidates.length) return [];
  // One pass over the shared view for every candidate id. A correlated subquery per candidate re-sorted the
  // whole view each time (~0.3 s × 400+ oils: two minutes on the first request of a process).
  const automatic = new Map<string, [string, string][]>();
  for (const row of (await db.query<{ id: string; key: string; value: string }>(`SELECT e.supplier_item_id::text AS id,spec.value->>0 AS key,spec.value->>1 AS value
    FROM storefront_enrichments e
    JOIN supplier_items s ON s.id=e.supplier_item_id AND s.code=e.supplier_code AND s.product_data->>'uk'=e.supplier_brand
    AND (e.match_basis->>'type'='exact_part' OR e.match_basis->>'supplierOem'=e.donor_oem)
    CROSS JOIN LATERAL jsonb_array_elements(e.payload->'specifications') WITH ORDINALITY spec(value,position)
    WHERE e.supplier_item_id=ANY($1::uuid[]) AND spec.value->>0=ANY($2::text[]) ORDER BY e.supplier_item_id,spec.position`,
  [candidates.map(row => row.id), oilSpecificationKeys])).rows) automatic.set(row.id, [...automatic.get(row.id) ?? [], [row.key, row.value]]);
  // The admin's specification decisions (#603, one query for all candidates) replace the automatic rows like on the product page.
  const overrides = await getOverrideSpecs(candidates.map(row => row.id));
  const specs = (id: string) => applySpecOverrides(automatic.get(id) ?? [], overrides.get(id) ?? [])
    .filter(([key]) => oilSpecificationKeys.includes(key)).map(([, value]) => value).join(", ");
  return candidates.flatMap(row => {
    const listing = engineOilListing(row.name, specs(row.id), row.description);
    return listing ? [{ id: row.id, spec: listing.spec, litres: oilPackLitresOf(row), described: listing.described }] : [];
  });
});

/** Whether any of `ids` is an engine oil recognised by its name or description (as engineOils lists it), without scanning the catalog. */
export async function namedEngineOil(ids: readonly string[]): Promise<boolean> {
  if (!ids.length) return false;
  const rows = (await db.query<{ name: string; description: string }>(`SELECT catalog.name,catalog.description FROM storefront_catalog_entries catalog
   WHERE catalog.id=ANY($5::uuid[]) AND ${oilCandidateWhere}`,
  [storefrontCompanies(), engineOilNameSql, plainEngineOilNameSql, notEngineOilNameSql, ids])).rows;
  return rows.some(row => engineOilListing(row.name, "", row.description) !== null);
}

/** Every listed engine oil, also those whose grade is only in the description or that state none (#1917). */
export async function engineOilIds() { return (await engineOils()).map(oil => oil.id); }

/**
 * Engine oils meeting the vehicle's recommendation on every selected filter the vehicle's data can answer; none
 * without oil data or without such a filter.
 */
export async function vehicleOilProductIds(vehicleTypeId: string, filters: ReadonlySet<OilFilter>) {
  const vehicle = await getVehicleOilSpec(vehicleTypeId);
  const applicable = new Set(vehicle ? vehicleOilFilters(vehicle).filter(filter => filters.has(filter)) : []);
  if (!vehicle || !applicable.size) return [];
  return (await engineOils()).filter(oil => oil.spec && oilMatches(oil.spec, vehicle, applicable)).map(oil => oil.id);
}

/**
 * The oils the kit builder may pick: those matching the vehicle that also have a known pack size when it comes only from a
 * description (a bare title with an unreadable pack could not be quantified against the capacity).
 */
export async function kitOilProductIds(vehicleTypeId: string, filters: ReadonlySet<OilFilter>) {
  const matching = new Set(await vehicleOilProductIds(vehicleTypeId, filters));
  return (await engineOils()).filter(oil => matching.has(oil.id) && !(oil.described && oil.litres === null)).map(oil => oil.id);
}
