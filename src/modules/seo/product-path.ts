// The storefront's one source of product addresses (#640): /urun/<slug>-<short id>. The slug is brand and shopper part
// name as ASCII words; the short id (#1850, product-id.ts) alone finds the product. Server and store components import it; client
// components get a finished href (it pulls in the name dictionary of readableProductName).
import { shopperPartName } from "@/modules/store/shopper-name";
import { productShortId } from "./product-id";

/** What a product's address is built from: the catalog row's id, name (and whether an admin wrote it), brand and part number. */
export type ProductAddress = { id: string; name: string; name_overridden: boolean; display_brand: string; display_code: string };

export const productSlugNameLimit = 50;
export const productSlugLimit = 100;

const unspecifiedBrand = "Belirtilmemiş";
const asciiLetters: Record<string, string> = { "İ": "i", "ı": "i", "Ş": "s", "ş": "s", "Ğ": "g", "ğ": "g", "Ü": "u", "ü": "u", "Ö": "o", "ö": "o", "Ç": "c", "ç": "c" };

/**
 * Lower case ASCII words of a text: Turkish letters map by hand (toLocaleLowerCase("tr") would turn "INSIGNIA" into
 * "ınsıgnıa"), other accents fall away ("CITROËN" → "citroen"), everything else separates.
 */
function slugWords(text: string): string[] {
  return text.replace(/[İıŞşĞğÜüÖöÇç]/g, letter => asciiLetters[letter]).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .split(/[^a-z0-9]+/).filter(Boolean);
}

/** The words that fit `limit` characters (joined by "-"), cut at a word boundary; the first word stays when `keepOne` is set. */
function fitSlugWords(words: string[], limit: number, keepOne: boolean): string[] {
  const fitted: string[] = [];
  for (const word of words) {
    if (fitted.join("-").length + (fitted.length ? 1 : 0) + word.length > limit) break;
    fitted.push(word);
  }
  return fitted.length || !keepOne ? fitted : words.slice(0, 1);
}

/**
 * "bosch-on-fren-balatasi": brand and the shopper's part name (shopperPartName, #1844) as ASCII words. The manufacturer's
 * part number is left out (#1844: a shopper must not copy it from the address bar); the id at the end keeps addresses of
 * one brand's same part apart. A changed name changes the slug; the old address 308s to the new one (product page) and
 * IndexNow reports both. The name is cut to 50 characters and the whole stays within 100; "Belirtilmemiş" is no brand.
 * Empty when no word is left.
 */
export function productSlug(product: Omit<ProductAddress, "id">): string {
  const brand = product.display_brand === unspecifiedBrand ? [] : slugWords(product.display_brand);
  const code = new Set(slugWords(product.display_code).filter(word => /\d/.test(word)));
  // A part name that is only the code (an unnamed row) prints nothing of it.
  const name = slugWords(shopperPartName(product)).filter(word => !code.has(word));
  const room = Math.min(productSlugNameLimit, productSlugLimit - brand.join("-").length - 2);
  const shown = fitSlugWords(name, room, room >= productSlugNameLimit);
  const words: string[] = [];
  for (const word of [...brand, ...shown]) if (words.at(-1) !== word) words.push(word);
  return words.join("-");
}

/** The public address of a product: `/urun/<slug>-<short id>`, or `/urun/<short id>` when nothing is left for a slug (#1850). */
export function productPath(product: ProductAddress): string {
  const slug = productSlug(product);
  const short = productShortId(product.id);
  return slug ? `/urun/${slug}-${short}` : `/urun/${short}`;
}
