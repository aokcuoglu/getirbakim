// The Google Merchant Center / Meta catalog product feed (#643, docs/merchant-feed.md): pure item builder and XML.
// One RSS 2.0 file with the Google namespace, gzipped; scripts/merchant-feed.ts writes it to object storage and
// src/app/feeds/[file]/route.ts serves it. Nothing here reads an account: prices are the store's own anonymous retail
// prices (KDV included), so a service's B2B price never enters. A listing whose card strikes a lawful reference through
// (shownReference, #1872) is sent as price = that reference and sale_price = the campaign price (#1908); any other row
// sends its selling price as price alone.
import type { CatalogProduct } from "@/modules/store/catalog";
import { partTypeByName } from "@/content/part-type-notes";
import { readableProductName, shownProductName } from "@/modules/store/product-name";
import { foldText } from "@/modules/store/fold-text";
import { holdsCategory, titleCase } from "@/modules/store/shopper-name";
import { absoluteUrl } from "./paths";
import { numberWithoutBrand, productSeoDescription, productSeoTitle } from "./product-meta";
import { shownReference } from "@/modules/store/discount-rule";
import { productPath } from "./product-path";
import { escapeXml, sitemapEnabled } from "./sitemap";
import { offerAvailability } from "./structured-data";

/** A catalog row (after withBestOffers) with what the loader adds: the shown image, a barcode and the category path. */
export type FeedSource = Pick<CatalogProduct, "id" | "supplier" | "source" | "code" | "name" | "name_overridden" | "description" | "oem"
  | "display_brand" | "display_code" | "price_kurus" | "available" | "stock_label" | "pricing_snapshot" | "unavailable" | "discount"> & {
  image: { src: string; width: number; height: number } | null;
  gtin: string | null;
  /** Category names from the root down. */
  productType: string[];
  /** Dinamik's own group and type (`kull7s`, `kull8s`) as sent, [] for every other supplier; the last-resort product_type (feedProductType). */
  supplierGroup: string[];
};

export type FeedItem = {
  id: string; title: string; description: string; link: string; imageLink: string;
  availability: "in_stock"; condition: "new";
  /** "1234.50 TRY": the lawful reference while the card strikes it through (then salePrice is the price charged), else the price charged. */
  price: string;
  /** The campaign price, only with a shown reference (#1908). */
  salePrice?: string;
  /** "<start>/<end>" ISO 8601 interval in Istanbul time: the discount's first day to the campaign's end. */
  salePriceEffectiveDate?: string;
  brand?: string; mpn?: string; gtin?: string; identifierExists?: "no";
  googleProductCategory: number; productType?: string;
};

export type FeedSkipReason = "demo" | "noPrice" | "notAvailable" | "noImage";

/** Google product taxonomy: "Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts" (taxonomy 2021-09-21). */
export const merchantCategoryId = 899;
/** Google's smallest image for a non-apparel product (shorter side, px). */
export const minimumImageSide = 100;
export const titleLimit = 150;
export const descriptionLimit = 1000;
const productTypeLimit = 750;
const unspecifiedBrand = "Belirtilmemiş";
const mpnLimit = 70;
/** The feed files the route serves, by public name; the object key in S3_BUCKET. */
export const feedFiles: Readonly<Record<string, { key: string }>> = { "google.xml.gz": { key: "feeds/google.xml.gz" } };
/** The last run's counters (MerchantFeedManifest), read by the next run's drop guard. */
export const feedManifestKey = "feeds/google.json";

export function feedFileKey(file: string): string | null {
  return Object.hasOwn(feedFiles, file) ? feedFiles[file].key : null;
}

/** Staging serves no feed, as it serves no sitemap. */
export const feedEnabled = () => sitemapEnabled();

type Env = Record<string, string | undefined>;

/**
 * Why a writing run does nothing. SITE_URL must be given explicitly (as for IndexNow): a run without it would write
 * links to the production domain from wherever it runs.
 */
export function feedDisabledReason(env: Env = process.env): string | null {
  if (env.APP_ENV === "staging") return "APP_ENV is staging";
  if (!env.SITE_URL?.trim()) return "SITE_URL is not set";
  if (!env.S3_BUCKET?.trim()) return "S3_BUCKET is not set";
  return null;
}

const money = (kurus: number) => `${(kurus / 100).toFixed(2)} TRY`;

const istanbulOffsetMs = 3 * 3_600_000;
/**
 * Google's sale_price_effective_date: start and end as minute-precision ISO 8601 in Istanbul time (fixed +0300; Turkey has no
 * DST), "2026-11-15T00:00+0300/2026-11-21T00:00+0300". The start is the discount's first Istanbul day at midnight; the end is
 * rounded down to the minute so the interval never outlasts the campaign. Null when the interval would be empty.
 */
function saleEffectiveDate(since: string, until: Date): string | null {
  const start = Date.parse(`${since}T00:00:00+03:00`);
  const end = Math.floor(until.getTime() / 60_000) * 60_000;
  if (Number.isNaN(start) || start >= end) return null;
  return `${since}T00:00+0300/${new Date(end + istanbulOffsetMs).toISOString().slice(0, 16)}+0300`;
}

/**
 * Why a catalog row stays out before its image is looked at: demo, no price, or not offered as in stock by the page
 * (offerAvailability: an unconfirmed or unknown stock is not "in_stock").
 */
export function feedOfferSkipReason(source: Omit<FeedSource, "image" | "gtin" | "productType" | "supplierGroup">): Exclude<FeedSkipReason, "noImage"> | null {
  if (source.supplier === "demo") return "demo";
  if (source.price_kurus === null || !(source.price_kurus >= 1)) return "noPrice";
  const availability = offerAvailability({ priceKurus: source.price_kurus, available: source.available, stockLabel: source.stock_label, unavailable: source.unavailable });
  return availability === "in_stock" ? null : "notAvailable";
}

/**
 * Why a row stays out of the feed, or null when it goes in. Only rows the page offers as in stock, with an image, enter.
 * The image is already the feed's (feed-image-rules.ts): a row whose every image is excluded arrives without one.
 */
export function feedSkipReason(source: FeedSource): FeedSkipReason | null {
  const offer = feedOfferSkipReason(source);
  if (offer) return offer;
  if (!source.image || Math.min(source.image.width, source.image.height) < minimumImageSide) return "noImage";
  return null;
}

// Dinamik group and type values that say nothing about the part: the catch-all "E-SATIS" and the unsorted "KONTROL EDILECEK".
const junkGroups = new Set(["e-satis", "kontrol edilecek"]);

/**
 * The product_type of a row, in order: its category path; the part type its name's keywords name (partTypeByName); Dinamik's
 * own group and type in readable form ("Ön Takım > Rot Başı"), minus placeholders, values holding " - " and the brand.
 * Empty when none says anything: the tag is then left out.
 */
export function feedProductType(source: Pick<FeedSource, "productType" | "supplierGroup" | "name" | "display_brand">): string {
  const joined = (names: string[]) => names.join(" > ").slice(0, productTypeLimit);
  if (source.productType.length) return joined(source.productType);
  const byName = partTypeByName(source.name);
  if (byName) return joined([byName.category]);
  const brand = foldText(source.display_brand);
  const readable = source.supplierGroup.map(value => value.trim()).filter(value => value && !junkGroups.has(value.toLowerCase().replace(/\s+/g, " "))
    && !value.includes(" - ") && foldText(value) !== brand).map(readableProductName);
  return joined(readable);
}

/**
 * The listing title: productSeoTitle, plus " – <part type>" when the (supplier) name does not say what the part is and the
 * keywords of part-type-notes do ("Z Rot Demiri" gains the note's plain part name). Comparison ignores spaces ("Rotbaşı" holds "Rot Başı").
 * An admin's name is never extended. The suffix is dropped when the title would pass titleLimit.
 */
export function feedTitle(source: Pick<FeedSource, "name" | "name_overridden" | "display_code" | "description">, brand: string, name: string): string {
  const base = productSeoTitle({ brand, name, partNumber: source.display_code, vehicles: [], hint: `${source.name} ${source.description}`, max: titleLimit }).slice(0, titleLimit);
  if (source.name_overridden) return base;
  const type = partTypeByName(source.name)?.note.name;
  if (!type) return base;
  const label = titleCase(type);
  const compactName = foldText(name).replace(/\s+/g, "");
  // "V/kanallı Kayış" is said by a name that holds "kanallı kayış" as well.
  const said = [label, ...label.split("/").map(part => part.trim()).filter(part => part.includes(" "))];
  if (said.some(part => holdsCategory(name, part) || compactName.includes(foldText(part).replace(/\s+/g, "")))) return base;
  const extended = `${base} – ${label}`;
  return extended.length <= titleLimit ? extended : base;
}

const listedBrand = (source: Pick<FeedSource, "display_brand">) => source.display_brand.trim() === unspecifiedBrand ? "" : source.display_brand.trim();

/** The title and product_type a row is listed with, whether or not the row enters the feed (scripts/merchant-feed.ts --sample prints them for rows that do not). */
export function feedListing(source: FeedSource): { title: string; productType: string } {
  return { title: feedTitle(source, listedBrand(source), shownProductName(source)), productType: feedProductType(source) };
}

/** The feed item of a row, or null when it stays out (feedSkipReason). `base` is the site origin without a trailing slash. */
export function feedItem(source: FeedSource, base: string, now = new Date()): FeedItem | null {
  if (feedSkipReason(source) !== null || !source.image || source.price_kurus === null) return null;
  const reference = shownReference(source, { now });
  const effectiveDate = reference ? saleEffectiveDate(reference.since, reference.until) : null;
  const brand = listedBrand(source);
  const name = shownProductName(source);
  const hint = `${source.name} ${source.description}`;
  const listing = feedListing(source);
  const mpn = numberWithoutBrand(source.display_code, source.display_brand).slice(0, mpnLimit).trim();
  return {
    id: source.id,
    title: listing.title,
    description: productSeoDescription({ brand, name, partNumber: source.display_code, oem: source.oem, vehicles: [], text: source.description, hint, max: descriptionLimit, min: 0 })
      .slice(0, descriptionLimit),
    link: absoluteUrl(base, productPath(source)),
    imageLink: new URL(source.image.src, `${base}/`).toString(),
    availability: "in_stock", condition: "new",
    price: money(reference && effectiveDate ? reference.referenceKurus : source.price_kurus),
    ...effectiveDate ? { salePrice: money(source.price_kurus), salePriceEffectiveDate: effectiveDate } : {},
    ...brand ? { brand } : {},
    ...mpn ? { mpn } : {},
    ...source.gtin ? { gtin: source.gtin } : {},
    ...!source.gtin && !brand ? { identifierExists: "no" as const } : {},
    googleProductCategory: merchantCategoryId,
    ...listing.productType ? { productType: listing.productType } : {},
  };
}

// XML 1.0 allows tab, line feed, carriage return and the ranges below; anything else (other control characters, a lone
// surrogate) makes the whole file unreadable, so it is dropped before escaping.
const invalidXmlChars = /[^\u0009\u000A\u000D -퟿-�\u{10000}-\u{10FFFF}]/gu;
export const xmlText = (value: string) => escapeXml(value.replace(invalidXmlChars, ""));

const tag = (name: string, value: string | number | undefined) => value === undefined ? "" : `<g:${name}>${xmlText(String(value))}</g:${name}>`;

export function renderFeedHeader(base: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n<channel>\n`
    + `<title>Getirbakim</title>\n<link>${xmlText(`${base}/`)}</link>\n<description>Getirbakim yedek parça ürünleri</description>\n`;
}

export function renderFeedItem(item: FeedItem) {
  return `<item>${tag("id", item.id)}${tag("title", item.title)}${tag("description", item.description)}${tag("link", item.link)}`
    + `${tag("image_link", item.imageLink)}${tag("availability", item.availability)}${tag("condition", item.condition)}${tag("price", item.price)}`
    + `${tag("sale_price", item.salePrice)}${tag("sale_price_effective_date", item.salePriceEffectiveDate)}${tag("brand", item.brand)}`
    + `${tag("mpn", item.mpn)}${tag("gtin", item.gtin)}${tag("identifier_exists", item.identifierExists)}`
    + `${tag("google_product_category", item.googleProductCategory)}${tag("product_type", item.productType)}</item>\n`;
}

export function renderFeedFooter() {
  return "</channel>\n</rss>\n";
}

/**
 * False when a run would drop more than half of a feed of over 100 items: a broken price or stock import should not
 * empty the merchant accounts. The old file stays; --force publishes anyway.
 */
export function feedDropGuard(previousCount: number, nextCount: number): boolean {
  return !(previousCount > 100 && nextCount < previousCount / 2);
}

export type FeedCheckoutMode = "live" | "snapshot";

/**
 * Whether a finished run replaces the published file. In snapshot checkout mode every supplier stock is "recorded,
 * unconfirmed" and the page offers nothing as in stock, so the feed is empty on purpose: it is published without the
 * drop guard (switching the mode is a deliberate withdrawal) and the manifest says why.
 */
export function feedPublishDecision(input: { previousItems: number; items: number; checkoutMode: FeedCheckoutMode; force: boolean }):
  { publish: true; note?: string } | { publish: false; reason: string } {
  if (input.checkoutMode === "snapshot") return { publish: true, note: "checkout mode is snapshot: unconfirmed stock is not published, the feed is empty" };
  if (input.force || feedDropGuard(input.previousItems, input.items)) return { publish: true, ...input.force && !feedDropGuard(input.previousItems, input.items) ? { note: "drop guard overridden with --force" } : {} };
  return { publish: false, reason: `${input.items} items would replace ${input.previousItems}: more than half would leave the feed; check prices and stock, or accept with --force` };
}

export type FeedSkipCounters = Record<FeedSkipReason, number>;

/** The JSON object stored next to the feed (feedManifestKey). */
export type MerchantFeedManifest = {
  generatedAt: string; items: number; checked: number; skipped: FeedSkipCounters; checkoutMode: FeedCheckoutMode;
  bytes: number; ms: number; note?: string;
  /** Items sent with a sale_price (#1908; absent in manifests written before). */
  sale?: number;
  /** Rows the feed image rules moved to a later image / left without an image they would otherwise have had (absent in manifests written before #1670). */
  imageRule?: { replaced: number; dropped: number };
};

export function parseManifest(text: string | null): MerchantFeedManifest | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === "object" && "items" in value && typeof value.items === "number") return value as MerchantFeedManifest;
  } catch { /* an unreadable manifest counts as none */ }
  return null;
}
