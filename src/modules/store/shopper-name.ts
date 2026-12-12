// The name shoppers read for a product (#1844): a generic part name ("Ön Fren Balatası") instead of the supplier's raw
// line ("ON FREN BALATASI FISLI FABIA 1,4 00>03 TRW GDB1528"), and never the manufacturer's part number, which a shopper
// could search elsewhere. Supplier rows keep their names and codes; search, orders, the Merchant feed and the structured
// data still read them. The product page prints a garage vehicle the product fits as its own fit line, "Renault Clio V
// (2019–2023) ile uyumlu" (#1864); a listing card of a vehicle page, or of a product that fits the garage vehicle, carries the
// vehicle in its title instead, "Renault Clio 5 (2019–) Hava Filtresi" (#1936, vehiclePartTitle).
import { foldText, readableProductName, titleWithoutIdentity } from "./product-name";
import { turkishTypeName } from "./suggestion-names";
import { makeWordList, supplierPartType } from "@/modules/seo/product-meta";
import { withoutPartNumber } from "./shopper-references";

const unspecifiedBrand = "Belirtilmemiş";
/** A row whose name is only its brand and part number. */
const fallbackName = "Yedek Parça";
/** Words a supplier writes after the part type for its position ("FREN BALATASI ON"); Turkish puts them first. */
const positionWords = new Set(["on", "arka", "sol", "sag", "ust", "alt", "ic", "dis"]);
/** A supplier type longer than this ran into model names without digits ("CONTASI AMAROK CRAFTER GOLF"). */
const typeWordLimit = 5;

const upperFirst = (word: string) => word.charAt(0).toLocaleUpperCase("tr-TR") + word.slice(1);

/** "Fren Balatası Ön" → "Ön Fren Balatası", "Stop Lambası Dış Sol" → "Dış Sol Stop Lambası"; a name of position words only stays. */
export function turkishPartOrder(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  let end = words.length;
  while (end > 1 && positionWords.has(foldText(words[end - 1]).replace(/[^a-z]/g, ""))) end--;
  if (end === words.length || end === 0) return words.join(" ");
  // "Fren balatası ön" (sentence case) reads "Ön fren balatası"; "Fren Balatası Ön" reads "Ön Fren Balatası".
  const sentence = words.slice(1, end).some(word => /^\p{Ll}/u.test(word));
  const head = sentence ? words[0].charAt(0).toLocaleLowerCase("tr-TR") + words[0].slice(1) : words[0];
  return upperFirst([...words.slice(end), head, ...words.slice(1, end)].join(" "));
}

/** A category name as a product name: "Fren balatası" → "Fren Balatası"; all-caps words ("ABS", "LED") stay. */
export function titleCase(name: string): string {
  return name.trim().split(/\s+/).map(upperFirst).join(" ");
}

/**
 * The part type of a supplier name in reading form: the Turkish name of a known English type name, else the name's
 * leading words up to the first bracket, number or vehicle make (supplierPartType), at most five, positions first.
 */
export function supplierTypeName(raw: string): string {
  const known = turkishTypeName(raw);
  if (known) return known;
  const type = supplierPartType(raw, makeWordList).type.split(/\s+/).filter(Boolean).slice(0, typeWordLimit).join(" ");
  return type ? turkishPartOrder(readableProductName(type)) : "";
}

/** A name that opens with its brand and part number ("TRW GDB1528 FREN BALATASI ON") without them; the rest is kept. */
function withoutLeadingIdentity(name: string, brand: string, code: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const key = (text: string) => foldText(text).replace(/[^a-z0-9]/g, "");
  const brandWords = brand.split(/\s+/).filter(Boolean).map(key), codeKey = key(code);
  // The words a part number spans from `from` (written with or without its spaces: "W 712/95", "W712/95"), else 0.
  const codeEnd = (from: number) => {
    for (let end = from + 1; codeKey && end <= words.length; end++) {
      const joined = key(words.slice(from, end).join(""));
      if (joined === codeKey) return end;
      if (!codeKey.startsWith(joined)) break;
    }
    return 0;
  };
  // A part number may carry the brand itself ("BOSCH 0986494803").
  let start = codeEnd(0);
  if (!start && brandWords.length && brandWords.every((word, i) => key(words[i] ?? "") === word)) start = codeEnd(brandWords.length) || brandWords.length;
  return start && start < words.length ? words.slice(start).join(" ") : name;
}

/** Whether every word of the category stands in the name (first four letters, so "Diski" matches "Diskleri"). */
export function holdsCategory(name: string, category: string): boolean {
  const stems = (text: string) => foldText(text).split(/[^a-z0-9]+/).filter(Boolean).map(word => word.slice(0, 4));
  const words = new Set(stems(name));
  const wanted = stems(category);
  return wanted.length > 0 && wanted.every(word => words.has(word));
}

/**
 * The shopper's part name, in order: an admin's name as written; the enrichment's (TecDoc) part name; a name written
 * for people as it stands; the supplier name's own type when it names the category's part and more ("Ön Fren Balatası"
 * under "Fren balatası"); the category's name; the supplier name's type; its readable form; "Yedek Parça". The brand and
 * part number are taken off whichever is used.
 */
export function shopperPartName(product: { name: string; name_overridden: boolean; display_brand: string; display_code: string },
  extra: { curatedName?: string | null; categoryName?: string | null } = {}): string {
  const strip = (text: string) => titleWithoutIdentity(withoutLeadingIdentity(text.trim(), product.display_brand, product.display_code), product.display_brand, product.display_code);
  if (product.name_overridden && product.name.trim()) return strip(product.name);
  const curated = extra.curatedName?.trim();
  if (curated) return turkishPartOrder(upperFirst(strip(curated)));
  // A known English supplier name reads as its Turkish type whatever its case ("Brake disc" → "Fren Diski", #952).
  const known = turkishTypeName(strip(product.name));
  if (known) return known;
  // A name written for people (SETA's, a manual list's: a third or more of its letters lower case) is its own best
  // name: "Tekma Mega X 15W40 208 Litre Motor Yağı" keeps its grade and size.
  const letters = product.name.match(/\p{L}/gu)?.length ?? 0, lower = product.name.match(/\p{Ll}/gu)?.length ?? 0;
  if (letters && lower * 3 >= letters) {
    const own = withoutPartNumber(strip(product.name), [product.display_code]);
    if (own) return own;
  }
  // A type that is only the brand ("TRW" of "TRW GDB1528") names nothing.
  const typed = supplierTypeName(strip(product.name));
  const supplier = foldText(typed) === foldText(product.display_brand) ? "" : typed;
  const category = extra.categoryName?.trim();
  if (category) return supplier && holdsCategory(supplier, category) ? supplier : titleCase(category);
  if (supplier) return supplier;
  // A name starting with a number ("4100 Power 15W50 Motor Yağı") is read whole, without the part number.
  const readable = withoutPartNumber(strip(readableProductName(product.name)), [product.display_code]);
  return readable && foldText(readable) !== foldText(product.display_brand) ? readable : fallbackName;
}

/** The fit line under a card or the product heading: "Renault Clio V (2019–2023) ile uyumlu", or null without a vehicle. */
export function vehicleFitLine(vehicle?: string | null): string | null {
  return vehicle ? `${vehicle} ile uyumlu` : null;
}

/** A listing card's title: the vehicle before the part name ("Renault Clio 5 (2019–) Hava Filtresi"), or the bare part name without a vehicle (#1936). */
export function vehiclePartTitle(partName: string, vehicle?: string | null): string {
  return vehicle ? `${vehicle} ${partName}` : partName;
}

/** The branded name a card keeps for its image alt and link title: "TRW Ön Fren Balatası" (the card shows the brand in its own row, #1865). */
export function brandedPartName(partName: string, brand: string): string {
  return brand && brand !== unspecifiedBrand ? `${brand} ${partName}` : partName;
}
