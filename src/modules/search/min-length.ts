// Client-safe slice of the query side (#1604): the fold tables and the minimum-length rule are all a search box needs, so
// client components import this file instead of query.ts, which carries the synonym tables and the parser.

const foldFrom = "ÇĞİÖŞÜÂÎÛÊÄËÏÉÈÀÁÓÒÍÚÑçğıöşüâîûêäëïéèàáóòíúñ";
const foldTo = "cgiosuaiueaeieeaaooiuncgiosuaiueaeieeaaooiun";
const fold = new Map([...foldFrom].map((char, index) => [char, foldTo[index]]));

/** Mirrors SQL search_normalize: ASCII-folded lower case, punctuation as spaces, "1,6" → "1.6". */
export function normalizeSearchText(value: string) {
  // NFC first: macOS and some keyboards send "ö" as "o" + combining diaeresis.
  return [...value.normalize("NFC")].map(char => fold.get(char) ?? char).join("").toLowerCase()
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/[^a-z0-9.]+|(?<!\d)\.|\.(?!\d)/g, " ")
    .replace(/\s+/g, " ").trim();
}

/** Fewer letters and digits than this match too much to be useful ("a" lists 50k products, "y" every vehicle). */
export const minSearchLength = 2;
export function searchTooShort(raw: string) {
  return compactSearchCode(raw.slice(0, 120)).length < minSearchLength;
}

/** Mirrors SQL search_compact: part and OEM numbers without separators. */
export function compactSearchCode(value: string) {
  return normalizeSearchText(value).replace(/[^a-z0-9]/g, "");
}
