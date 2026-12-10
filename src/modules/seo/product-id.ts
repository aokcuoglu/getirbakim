// The id inside a product address (/urun/<slug>-<short id>, #640, #1850). Kept apart from paths.ts: client components
// read it without the name dictionary that building an address needs.
const uuidSegment = /^(?:.*-)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const shortSegment = /^(?:.*-)?([0-9a-z]{11})$/i;

/** Hex digits of the UUID a short id stands for: 56 bits, 11 base36 characters (36^11 > 2^56). */
const shortHexDigits = 14;
export const productShortIdLength = 11;

/**
 * The short id of a product's address (#1850): the first 56 bits of its UUID in base36, "3f2a9c1e5b7d4e…" → "0k3x9a7m2qz".
 * Product ids are random (v4) UUIDs, so ~1M products share a short id with a chance of about 1 in 100,000; the page
 * resolves it by a range read on the id (productShortIdRange).
 */
export function productShortId(id: string): string {
  return BigInt(`0x${id.replace(/-/g, "").slice(0, shortHexDigits)}`).toString(36).padStart(productShortIdLength, "0");
}

const asUuid = (hex: string) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;

/** The first and last UUID a short id stands for; null when it is no short id (too large for 56 bits). */
export function productShortIdRange(short: string): [string, string] | null {
  if (!new RegExp(`^[0-9a-z]{${productShortIdLength}}$`, "i").test(short)) return null;
  let value = BigInt(0);
  for (const char of short.toLowerCase()) value = value * BigInt(36) + BigInt(parseInt(char, 36));
  const hex = value.toString(16);
  if (hex.length > shortHexDigits) return null;
  const prefix = hex.padStart(shortHexDigits, "0");
  return [asUuid(prefix.padEnd(32, "0")), asUuid(prefix.padEnd(32, "f"))];
}

/** The bare address of an id: /yonetim links and redirect targets whose row is not at hand; the product page forwards it to productPath. */
export const productIdPath = (id: string) => `/urun/${id}`;

/** What a product address segment names: a full UUID (older and bare addresses), or a short id; null for anything else. */
export type ProductKey = { id: string } | { short: string };

/** The key at the end of a product address segment (any slug before it, any letter case); null for anything else. */
export function productKeyFromSegment(segment: string): ProductKey | null {
  const id = uuidSegment.exec(segment)?.[1];
  if (id) return { id: id.toLowerCase() };
  const short = shortSegment.exec(segment)?.[1].toLowerCase();
  return short && productShortIdRange(short) ? { short } : null;
}

/** The short id of a product link ("/urun/<slug>-<id>", with a query or hash, either id form); null for any other href. */
export function productShortIdFromHref(href: string): string | null {
  const match = /^\/urun\/([^/?#]+)(?:[?#].*)?$/.exec(href);
  const key = match ? productKeyFromSegment(match[1]) : null;
  return !key ? null : "id" in key ? productShortId(key.id) : key.short;
}
