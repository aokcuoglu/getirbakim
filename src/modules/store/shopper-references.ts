// Helpers for the shopper's part name (#1844) and the reference table's title (#1928). Shoppers read a generic part name
// without the manufacturer's part number; the product page itself prints the part number and every OEM and equivalent number
// (in-store ones as links, #1928).
import type { ReferenceRow } from "./product-reference-view";

/** Whether a reference list carries equivalents of other brands besides the vehicle makers' OEM rows (the section's title says so). */
export const hasEquivalents = ({ rows, oemBrands }: { rows: ReferenceRow[]; oemBrands: Set<string> }) => rows.some(([brand]) => !oemBrands.has(brand));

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
