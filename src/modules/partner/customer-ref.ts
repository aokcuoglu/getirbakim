/**
 * The partner's customer reference (#1207): `X-Partner-Customer-Id` on the products, order-quotes and orders endpoints
 * names the partner's own customer (a workshop), whose discount may differ from the partner's. Opaque to us: a letter or
 * digit, then up to 63 letters, digits, `.`, `_`, `:` or `-`, case-sensitive. A value that is only 10 to 12 digits once
 * `.`, `_`, `:` and `-` are removed has the shape of a tax number, an identity number or a phone number (with or without
 * the country code, `0532-123-45-67` too) and is refused, so no personal identifier is stored.
 * Pure: scripts/test-partner.ts covers it directly.
 */
export const partnerCustomerHeader = "x-partner-customer-id";
export const customerRefPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const identifierShape = /^\d{10,12}$/;
const separators = /[._:-]/g;

/** `{ ref: null }` without a header (or a blank one), `{ ref }` for a valid reference, else `{ invalid: true }`. */
export function parseCustomerRef(raw: string | null): { ref: string | null } | { invalid: true } {
  const value = raw?.trim() ?? "";
  if (!value) return { ref: null };
  if (!customerRefPattern.test(value) || identifierShape.test(value.replace(separators, ""))) return { invalid: true };
  return { ref: value };
}
