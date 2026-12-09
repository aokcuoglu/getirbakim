// What shoppers see of a product's numbers (#1844): the vehicle makers' OEM numbers stay (a shopper compares them with
// the part they took out), other brands' equivalent numbers and the manufacturer's own part number do not (a shopper
// would look them up in other shops). The admin, the Merchant feed and the structured data keep every number.
import type { ReferenceRow } from "./product-reference-view";

/** The OEM rows of a product's reference list: rows of the vehicle makers (`oemBrands`) only. */
export function shopperReferenceRows({ rows, oemBrands }: { rows: ReferenceRow[]; oemBrands: Set<string> }): { rows: ReferenceRow[]; oemBrands: Set<string> } {
  return { rows: rows.filter(([brand]) => oemBrands.has(brand)), oemBrands };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A description without the product's own part numbers ("… GDB1528 …", also spelt "GDB 1528", "gdb-1528"): spaces,
 * dots and dashes between the characters do not matter. Codes of fewer than four letters and digits are left alone,
 * they could be ordinary words or sizes.
 */
export function withoutPartNumber(text: string, codes: (string | null | undefined)[]): string {
  let result = text;
  const keys = [...new Set(codes.map(code => (code ?? "").replace(/[^\p{L}\p{N}]/gu, "")).filter(key => key.length >= 4))].sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${[...key].map(escape).join("[\\s.\\-/]?")}(?![\\p{L}\\p{N}])`, "giu");
    result = result.replace(pattern, "");
  }
  return result === text ? text : result.replace(/[ \t]{2,}/g, " ").replace(/ +([,.;:])/g, "$1").replace(/^[ \t]+|[ \t]+$/gm, "").trim();
}

/**
 * The description a shopper reads (#1844): without the product's own part numbers, and empty when what is left is only
 * codes ("FDB1407", another brand's equivalent number a supplier put in its description field): no word of three or
 * more letters without a digit.
 */
export function shopperDescription(text: string, codes: (string | null | undefined)[]): string {
  const cleaned = withoutPartNumber(text, codes);
  return /(?<![\p{L}\p{N}])\p{L}{3,}(?![\p{L}\p{N}])/u.test(cleaned) ? cleaned : "";
}
