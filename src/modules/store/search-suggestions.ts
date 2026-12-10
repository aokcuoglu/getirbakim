import "server-only";
import { shopperPartName } from "./shopper-name";
import { normalizeSearchText, parseSearchQuery, searchTooShort } from "@/modules/search/query";
import type { SearchMode } from "@/modules/search/sql";
import { getStoreCategories } from "./categories";
import { suggestProducts, type VehicleSearchScope } from "./catalog";
import { categoryPath } from "@/modules/seo/paths";
import { productPath } from "@/modules/seo/product-path";
import { mergeNameSuggestions } from "./name-suggestions";
import { kitSearchHref, kitSearchIntent } from "./kit-search";
import { vehicleOnlySearch } from "./vehicle-only-search.server";

export type SearchSuggestions = {
  categories: { name: string; href: string }[];
  /** Products, or for broad searches product names leading to their search results. */
  products: { name: string; detail: string; href: string }[];
  correctedQuery?: string;
  vehicleScope?: VehicleSearchScope;
  /** A maintenance-kit search (#1862): the Bakım Robotu address that opens for it. */
  kit?: { href: string };
  /** Model pages a search naming only a vehicle leads to (#1873), at most four. */
  vehicles?: { name: string; href: string }[];
};

/**
 * Header type-ahead: categories whose name has every query word as a word prefix, then products. `signal` (the request's)
 * cancels the product reads when the visitor has gone (suggestProducts, #1398).
 */
export async function searchSuggestions(raw: string, mode: SearchMode, { signal }: { signal?: AbortSignal } = {}): Promise<SearchSuggestions> {
  if (searchTooShort(raw)) return { categories: [], products: [] };
  const [found, categories, vehicle] = await Promise.all([suggestProducts(raw, mode, undefined, { signal }), mode === "all" ? getStoreCategories() : [], vehicleOnlySearch(raw, mode)]);
  const terms = parseSearchQuery(raw).terms.map(term => term.alternatives);
  const prefixes = terms.map(alternatives => alternatives.filter(a => a.prefix).map(a => a.value));
  // "fren" lists "Fren sistemi" before "Bisiklet frenleri".
  const leading = (category: { name: string }) => Number(prefixes[0]?.some(spelling => normalizeSearchText(category.name).startsWith(spelling)) ?? false);
  const matching = categories.filter(category => {
    const words = normalizeSearchText(category.name).split(" ");
    // A multi-word spelling ("sogutma sivi") needs each of its words.
    // Whole-word spellings (a generation number or its roman numeral, #1861) must equal a word.
    return terms.length > 0 && terms.every(alternatives => alternatives.some(a => a.value.split(" ").every(part => words.some(word => (a.prefix ? word.startsWith(part) : word === part)))));
  }).sort((a, b) => leading(b) - leading(a) || a.path.length - b.path.length || a.name.localeCompare(b.name, "tr")).slice(0, 4);
  const kit = kitSearchIntent(raw, mode);
  const units = vehicle?.kind === "model" ? [vehicle.unit] : vehicle?.units.slice(0, 4) ?? [];
  return {
    ...(units.length ? { vehicles: units.map(unit => ({ name: `${unit.label} yedek parçaları`, href: unit.path })) } : {}),
    categories: matching.map(category => ({ name: category.name, href: categoryPath(category.slug) })),
    products: suggestedProducts(found.products),
    correctedQuery: found.correctedQuery,
    vehicleScope: found.vehicleScope,
    ...(kit ? { kit: { href: kitSearchHref(kit) } } : {}),
  };
}

type Found = Awaited<ReturnType<typeof suggestProducts>>["products"];

/** Products as suggestions after the name suggestions (mergeNameSuggestions). */
function suggestedProducts(found: Found): SearchSuggestions["products"] {
  const names = mergeNameSuggestions(found.flatMap(item => (item.kind === "name" ? [item] : [])), 6);
  const products = found.flatMap(item => (item.kind === "product" ? [item] : [])).map(product => ({
    // The shopper's part name and brand, no part number (#1844).
    name: shopperPartName({ name: product.name, name_overridden: product.name_overridden, display_brand: product.brand, display_code: product.code }),
    detail: product.brand,
    href: productPath({ id: product.id, name: product.name, name_overridden: product.name_overridden, display_brand: product.brand, display_code: product.code }),
  }));
  return [...names, ...products].slice(0, 6);
}
