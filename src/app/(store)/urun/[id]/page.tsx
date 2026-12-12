import { Fragment, cache } from "react";
import type { Metadata } from "next";
import { defaultSocialImage, siteOpenGraph, siteUrl } from "@/lib/site";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { StoreIcon } from "@/components/site/store-icon";
import { getStorefrontProduct, getStoreProduct, money, servicePrice, categories } from "@/modules/store/catalog";
import { currentAccount } from "@/modules/auth/session";
import { accountEmailEnabled } from "@/modules/auth/account-email-switch";
import { PurchaseForm } from "@/components/purchase-form";
import { RestockRequestForm } from "@/components/restock-request-form";
import { PartArt } from "@/components/part-art";
import { LoginButton } from "@/components/auth/login-button";
import { getProductEnrichment } from "@/modules/store/product-enrichment";
import { productPageTitle, productSeoDescription } from "@/modules/seo/product-meta";
import { brandedTitle } from "@/modules/seo/meta-text";
import { getItemOverride } from "@/modules/store/product-overrides";
import { getItemReferences } from "@/modules/store/product-references";
import { applyReferenceOverrides, gtinProperty } from "@/modules/store/product-reference-display";
import { getItemSpecs } from "@/modules/store/product-specs";
import { translateSpecificationLabel, translateSpecificationList } from "@/modules/store/specification-translations";
import { applySpecOverrides, mergeSpecificationRows, pageSpecifications } from "@/modules/store/product-spec-display";
import { getItemFitments, getItemModelFits } from "@/modules/store/product-fitments";
import { getModelPagePaths } from "@/modules/store/vehicle-model-groups.server";
import { applyFitmentOverrides, modelFallbacks } from "@/modules/store/product-fitment-display";
import { productDescription, productMeta, productSeoText, shownPartNumber, withoutBrandPrefix } from "@/modules/store/product-override-display";
import {getStoreCategories} from "@/modules/store/categories";
import {categoryPath, legacyCategoryIds} from "@/modules/store/category-tree";
import {getCategoryFitSettings} from "@/modules/store/category-fit-settings.server";
import {categoryFitRule} from "@/modules/store/category-fit-settings";
import { getManufacturerLogos } from "@/modules/store/manufacturer-logos";
import { ManufacturerBadge } from "@/components/manufacturer-badge";
import { manufacturerPathForLabel } from "@/modules/store/manufacturers.server";
import { shopperPartName, vehicleFitLine, brandedPartName } from "@/modules/store/shopper-name";
import { garageTitleVehicle } from "@/modules/store/shopper-vehicle.server";
import { hasEquivalents } from "@/modules/store/shopper-references";
import { CopyCodeButton } from "@/components/copy-code-button";
import { ProductGallery } from "@/components/product-gallery";
import { getItemImages } from "@/modules/store/product-images";
import { galleryImages, socialImage } from "@/modules/store/product-image-display";
import { GarageButton } from "@/components/garage/garage-button";
import { currentVehicle } from "@/modules/store/garage";
import { getVehicleBrands } from "@/modules/store/vehicle-catalog.server";
import { fitmentLabels, shownVehicle, vehicleSeriesLabel } from "@/modules/store/vehicle-label";
import { fitmentLevel } from "@/modules/store/fitment-level";
import { notListedInput, vehicleNotListed } from "@/modules/store/fitment-notice";
import { fitmentVehicle } from "@/modules/store/fitment-level.server";
import { describeYears, getDescriptionFitments } from "@/modules/store/description-fitment.server";
import { ProductFitment } from "@/components/product-fitment";
import { fitmentVersion, productPageFitment } from "@/modules/store/product-fitment-sources";
import { ProductReferences } from "@/components/product-references";
import { ProductReviewsSection, RatingStars } from "@/components/product-reviews";
import { getProductReviews } from "@/modules/store/product-reviews.server";
import { ratingText, reviewPageFrom, reviewsAnchor } from "@/modules/store/review-display";
import { legalSectionHref } from "@/content/legal";
import { productReferenceRows } from "@/modules/store/product-reference-data.server";
import { initialReferenceView } from "@/modules/store/product-reference-view";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { cn } from "@/lib/utils";
import { JsonLd } from "@/components/json-ld";
import { TrackViewItem } from "@/components/privacy/track-events";
import { catalogItem } from "@/modules/analytics/events";
import { breadcrumbJsonLd, productJsonLd, productTrail } from "@/modules/seo/structured-data";
import { campaignEndText, listPrice, saleUntil } from "@/modules/store/best-offer";
import { campaignWindowText, shownReference } from "@/modules/store/discount-rule";
import { hasAdminContent, hasMinimumContent, productContent, productIndexable } from "@/modules/seo/indexing";
import { productPriced } from "@/modules/seo/sitemap.server";
import { productPath } from "@/modules/seo/product-path";
import { productIdPath } from "@/modules/seo/product-id";
import { productIdForSegment } from "@/modules/store/product-key.server";
import { catalogPath, listingPath } from "@/modules/seo/paths";
import { getDiscontinuedProduct } from "@/modules/store/discontinued-product.server";
import { DiscontinuedProduct } from "@/components/discontinued-product";
import { currentInstallmentSettings } from "@/modules/payments/installment-settings";
import { installmentOptions } from "@/modules/payments/installment-plan";
import { shippingFee, shippingRule } from "@/modules/store/orders";
import { PaymentOptions } from "@/components/payment-options";
import { partTypeArticle } from "@/content/part-type-notes";
import { brandGuide, brandNote, brandNoteKey } from "@/content/brand-notes";
import { guidePath } from "@/content/guides";
import { productSummary } from "@/modules/store/product-summary";
import { storeButton } from "@/components/store-button";
import { ProductInfoDialog } from "@/components/product-info-dialog";
import { LegalBlocks } from "@/components/legal-page";
import { legalDocument } from "@/content/legal";

// Metadata and the page read the same enrichment once per request. The enrichment is looked up by the supplier's code
// and brand; display_code / display_brand (an admin's part number and store brand, #602) are only printed.
const storeProduct = cache(getStoreProduct);
const productEnrichment = cache((id: string, code: string, brand: string) => getProductEnrichment({ id, code, brand }));
// The vehicle models of the supplier's description: an index signal of the metadata (#641) and a section of the page.
const descriptionFitments = cache(getDescriptionFitments);
// The vehicle models of the search metadata: the enrichment's and, without them, the models read from the supplier's
// description, which name no engine. Both feed the title and the description; the supplier's name decides which model the
// title names (#1743).
// The admin's added and removed vehicles (#583) apply here as on the page: the shown vehicles, and the description's models
// only where the page falls back to them.
async function vehicleModels(enrichment: { vehicleModels: string[]; vehicles: { model: string; vehicleTypeId: number | null }[] } | null,
  productId: string, overrides: Awaited<ReturnType<typeof getItemFitments>>) {
  const vehicles = applyFitmentOverrides(enrichment?.vehicles ?? [], overrides);
  const fallbacks = modelFallbacks(overrides, vehicles, enrichment?.vehicleModels ?? []);
  const models = fallbacks.vehicleModels.length ? fallbacks.vehicleModels : vehicles.map(vehicle => vehicle.model);
  if (models.length) return { confirmed: [...new Set(models)], all: [...new Set(models)] };
  if (!fallbacks.description) return { confirmed: [], all: [] };
  return { confirmed: [], all: (await descriptionFitments(productId)).map(row => `${row.brand} ${row.model}`) };
}
// The signals are read in stages, cheapest first: what the metadata already holds (enrichment, OEM, the admin's text, uploads
// and added vehicles), then the admin's references and specifications (#664), then the description models; the metadata and
// the page share the cached reads. A supplier row without a price (#1742) is checked first and ends the staging.
type AdminEditsInHand = { override: Awaited<ReturnType<typeof getItemOverride>>; uploads: Awaited<ReturnType<typeof getItemImages>>;
  fitmentOverrides: Awaited<ReturnType<typeof getItemFitments>> };
async function indexable(product: Parameters<typeof productIndexable>[0] & { id: string; oem: string }, enrichment: unknown, edits: AdminEditsInHand) {
  if (product.source === "supplier" && !product.unavailable && !await productPriced(product.id)) return false;
  const inHand = { override: edits.override, images: edits.uploads.images, addedVehicles: edits.fitmentOverrides.added };
  const content = productContent({ enrichment, descriptionModels: [], oem: product.oem, adminContent: hasAdminContent({ ...inHand, specs: [], references: [] }) });
  if (product.source === "store" || hasMinimumContent(content)) return productIndexable(product, content, true);
  const [references, specs] = await Promise.all([getItemReferences(product.id), getItemSpecs(product.id)]);
  const withAdmin = { ...content, adminContent: hasAdminContent({ ...inHand, specs, references }) };
  if (hasMinimumContent(withAdmin)) return productIndexable(product, withAdmin, true);
  return productIndexable(product, { ...withAdmin, descriptionFitment: (await descriptionFitments(product.id)).length > 0 }, true);
}

// A product the store no longer sells (#1728, getDiscontinuedProduct): what its page prints, shared by the metadata and
// the page. While the supplier row exists its uploads, enrichment and admin edits apply as on the product page; a deleted
// row prints the master product's or the order line's name and codes.
const discontinuedView = cache(async (id: string) => {
  const gone = await getDiscontinuedProduct(id);
  if (!gone || "redirectId" in gone) return gone;
  const item = gone.page;
  const [override, uploads, enrichment, storeCategories] = item.itemExists
    ? await Promise.all([getItemOverride(id), getItemImages(id), productEnrichment(id, item.code, item.brand), getStoreCategories()])
    : [null, null, null, []];
  const ownPartNumber = item.brand && item.code.startsWith(`${item.brand} `) ? item.code.slice(item.brand.length + 1) : item.code;
  const partNumber = withoutBrandPrefix(shownPartNumber(item, enrichment?.matchBasis.type === "exact_part" ? enrichment.partNumber || ownPartNumber : ownPartNumber), [item.display_brand, item.brand]);
  const brand = item.display_brand;
  const leafId = override?.category_id ?? enrichment?.categories[0]?.id;
  const legacy = categories.find(c => c.slug === item.category);
  const trailCategories = leafId ? categoryPath(storeCategories, leafId) : legacy ? [legacy] : [];
  // The shopper's part name, without the manufacturer's part number (#1844).
  const title = shopperPartName({ ...item, display_code: partNumber }, { curatedName: enrichment?.displayName, categoryName: trailCategories.at(-1)?.name });
  const deepest = trailCategories.at(-1);
  const images = uploads ? galleryImages(uploads.images,
    enrichment?.imagePath ? { src: enrichment.imagePath, width: enrichment.imageWidth, height: enrichment.imageHeight } : null, uploads.hideAutomatic) : [];
  return { view: { title, brand, partNumber: "", images, art: legacy?.art,
    trail: productTrail({ categories: trailCategories, title, path: productIdPath(id) }),
    similar: deepest ? { href: listingPath({ categorySlug: deepest.slug }), label: "Benzer ürünleri gör" } : { href: catalogPath, label: "Kataloğa göz at" } } };
});

// The purchase card's delivery and return dialogs (#1757) print these sections of the reviewed "Teslimat ve İade
// Koşulları" text as they stand: no copy of our own, so the dialog never says more or less than the document.
const deliverySections = ["Siparişin Hazırlanması", "Teslimat Süresi ve Satıcının Sorumluluğu"];
const returnSections = ["Cayma Hakkı ve Bildirim", "Ürünün Geri Gönderilmesi ve İade Giderleri", "Bedel İadesi", "Cayma Hakkının İstisnaları ve Ürünün İncelenmesi"];
function PolicySections({ titles }: { titles: string[] }) {
  const sections = legalDocument("teslimat-ve-iade")?.sections ?? [];
  return <ol className="flex flex-col gap-5">{titles.flatMap(title => {
    const index = sections.findIndex(section => section.title === title);
    if (index < 0) return [];
    return [<li key={title} className="border-b border-border pb-5 last:border-b-0 last:pb-0">
      <h3 className="mb-2 flex items-center gap-2.5 text-base leading-6 font-semibold"><span className="grid size-6 shrink-0 place-items-center rounded-md bg-accent text-xs text-brand-strong">{index + 1}</span>{title}</h3>
      <div className="text-sm leading-6 text-muted-foreground [&_a]:text-primary [&_a]:underline [&_li]:mb-1 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5"><LegalBlocks blocks={sections[index].blocks}/></div>
    </li>];
  })}</ol>;
}

// The route segment is "<slug>-<id>" (#640): only the id at its end finds the product, the slug is for people and engines.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const segment = (await params).id;
  const id = await productIdForSegment(segment);
  if (!id) return { title: "Ürün bulunamadı", robots: { index: false } };
  const { product, primaryId } = await storeProduct(id);
  // A redirect (another address, another product) is thrown by the page; the metadata of the target is read there.
  if (primaryId) return {};
  if (!product) {
    // A product no longer sold keeps its page for its reviews (#1728): out of search engines, links followed, no canonical.
    const gone = await discontinuedView(id);
    if (gone && "view" in gone) return { title: `${gone.view.title} – artık satılmıyor`,
      description: "Bu ürün artık satılmıyor; müşteri değerlendirmelerini inceleyebilirsin.", robots: { index: false, follow: true } };
    if (gone) return {};
    return { title: "Ürün bulunamadı", robots: { index: false } };
  }
  const path = productPath(product);
  if (`/urun/${segment}` !== path) return {};
  // An admin's SEO title and description (#575) replace the automatic ones, which follow the page's title and description;
  // the template's text is the admin's short description (#697) before the long description.
  const [override, enrichment, uploads, fitmentOverrides, storeCategories] = await Promise.all([getItemOverride(product.id),
    productEnrichment(product.id, product.code, product.brand), getItemImages(product.id), getItemFitments(product.id), getStoreCategories()]);
  const description = productDescription(override, enrichment?.description, product.description);
  const vehicles = await vehicleModels(enrichment, product.id, fitmentOverrides);
  const hint = `${product.name} ${product.description}`;
  const leafId = override?.category_id ?? enrichment?.categories[0]?.id;
  const categoryName = leafId ? categoryPath(storeCategories, leafId).at(-1)?.name : undefined;
  // The search title and description name the part, never the manufacturer's part number (#1844): the shopper's part
  // name stands as the type; the Merchant feed and the structured data keep the number.
  const name = shopperPartName(product, { curatedName: enrichment?.displayName, categoryName });
  const meta = productMeta(override, {
    title: productPageTitle({ brand: product.display_brand, partNumber: "", supplierName: product.name, curatedName: name, categoryName, oem: product.oem, vehicles: vehicles.all, hint }),
    description: productSeoDescription({ brand: product.display_brand, name, supplierName: product.name, partNumber: "", oem: product.oem, vehicles: vehicles.all, text: productSeoText(override, description), hint }),
  });
  const images = galleryImages(uploads.images,
    enrichment?.imagePath ? { src: enrichment.imagePath, width: enrichment.imageWidth, height: enrichment.imageHeight } : null, uploads.hideAutomatic);
  // A title (an admin's too) that would pass 65 characters with the site suffix stands alone (#1218).
  return {
    title: brandedTitle(meta.title).absoluteTitle ? { absolute: meta.title } : meta.title,
    description: meta.description,
    alternates: { canonical: path },
    openGraph: { ...siteOpenGraph, title: meta.title, description: meta.description, url: path,
      images: [socialImage(images, meta.title, defaultSocialImage)] },
    robots: await indexable(product, enrichment, { override, uploads, fitmentOverrides }) ? undefined : { index: false, follow: true },
  };
}

export default async function Detail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id: segment }, query] = await Promise.all([params, searchParams]);
  const id = await productIdForSegment(segment);
  if (!id) notFound();
  // This is the page's first await after the params: a redirect thrown once the response streams would become a meta tag.
  const { product, primaryId } = await storeProduct(id);
  const search = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (Array.isArray(value) ? value : value === undefined ? [] : [value]).map(item => [key, item] as [string, string]))).toString();
  const withQuery = (path: string) => search ? `${path}?${search}` : path;
  // A supplier offer of a product several suppliers sell is shown on that product's page; a row the store does not
  // list (a dropped duplicate, a code sold from another list) on the page that shows the product now (#475). Temporary:
  // the matching refresh rebuilds the offers, so a secondary row may show its own page tomorrow.
  if (primaryId) {
    const target = await getStorefrontProduct(primaryId);
    redirect(withQuery(target ? productPath(target) : productIdPath(primaryId)));
  }
  if (!product) {
    // Hidden, or its supplier row deleted (#1728): a sibling the store shows takes over the address; while an approved
    // review is younger than a year the address stays a "no longer sold" page with the reviews; else a 404. Still before
    // the response streams, like the redirect above.
    const gone = await discontinuedView(id);
    if (!gone) notFound();
    if ("redirectId" in gone) {
      const target = await getStorefrontProduct(gone.redirectId);
      redirect(withQuery(target ? productPath(target) : productIdPath(gone.redirectId)));
    }
    const reviews = await getProductReviews(id, reviewPageFrom(query.yorumlar));
    return <DiscontinuedProduct {...gone.view} reviews={reviews} path={`/urun/${segment}`}/>;
  }
  // The same product at another spelling (bare id, stale slug, upper case id) has one permanent address.
  if (`/urun/${segment}` !== productPath(product)) permanentRedirect(withQuery(productPath(product)));
  const [enrichment, override, uploads, referenceOverrides, specOverrides, fitmentOverrides, modelFits, reviews] = await Promise.all([productEnrichment(product.id, product.code, product.brand), getItemOverride(product.id),
    getItemImages(product.id), getItemReferences(product.id), getItemSpecs(product.id), getItemFitments(product.id), getItemModelFits(product.id), getProductReviews(product.id, reviewPageFrom(query.yorumlar))]);
  // The enrichment's vehicles without the types the admin removed and the unlinked rows the admin hid (#661), with the
  // ones the admin added (#583). The model list loses the entries the admin hid; the description's models are read
  // through storefront_description_fits, which leaves out the hidden ones.
  const vehicles = applyFitmentOverrides(enrichment?.vehicles ?? [], fitmentOverrides);
  const fallbacks = modelFallbacks(fitmentOverrides, vehicles, enrichment?.vehicleModels ?? []);
  // The enrichment's OEM / cross-reference numbers with the admin's hidden ones left out and added ones in (#582).
  const refs = applyReferenceOverrides({ oemNumbers: enrichment?.oemNumbers ?? {}, crossReferences: enrichment?.crossReferences ?? {} }, referenceOverrides);
  const gtin = refs.eans[0] && gtinProperty(refs.eans[0]);
  // The admin's uploads (#581) come first; the enrichment image follows unless the admin hid it.
  const images = galleryImages(uploads.images,
    enrichment?.imagePath ? { src: enrichment.imagePath, width: enrichment.imageWidth, height: enrichment.imageHeight } : null, uploads.hideAutomatic);
  const [logos, manufacturerHref, installments, shipping] = await Promise.all([getManufacturerLogos([product.display_brand]), manufacturerPathForLabel(product.display_brand), currentInstallmentSettings(), shippingRule()]);
  const account = await currentAccount();
  const isB2B = Boolean(account?.approved && account.role === "service");
  // Payment options (#886) for this item's own price; only shown when installments are on and it can be bought.
  const paymentOptions = product.price_kurus === null || product.unavailable ? []
    : installmentOptions(installments, servicePrice(product.price_kurus, isB2B ? account!.discount_percent : 0));
  const [storeCategories,fitSettings]=await Promise.all([getStoreCategories(),getCategoryFitSettings().catch(error=>{console.error("Category fit settings skipped",error instanceof Error?error.message:error);return [];})]);
  // An admin's category (#575) replaces the enrichment's.
  const leafId=override?.category_id ?? enrichment?.categories[0]?.id;
  const productCategoryPath=leafId?categoryPath(storeCategories,leafId):[];
  const category = categories.find(c => c.slug === product.category);
  // A vehicle-independent category (oils, tools, accessories; #1875) shows no negative fit notice.
  const fitIndependent = categoryFitRule(productCategoryPath.at(-1)?.path ?? storeCategories.find(node => node.id === (category && legacyCategoryIds[category.slug]))?.path ?? [], fitSettings).vehicleIndependent;
  const price = product.price_kurus === null ? null : money(servicePrice(product.price_kurus!, isB2B ? account!.discount_percent : 0));
  // A running campaign (#580) shows its price and dates. The struck-through price is the lowest price of the 10 days before
  // the campaign began (an open discount, Yönetmelik m.14(3), #1872); a service account's own price has no reference.
  const reference = product.price_kurus === null ? null : shownReference(product, { discountPercent: isB2B ? account!.discount_percent : 0 });
  const campaignEnd = reference || listPrice(product) === null ? null : saleUntil(product);

  const ownPartNumber = product.code.startsWith(`${product.brand} `) ? product.code.slice(product.brand.length + 1) : product.code;
  // Dinamik codes carry the brand ("BOSCH 0986424285"); the brand is printed next to the number already.
  // Only an exact match may print the source's spelling; OEM and cross-reference donors are other manufacturers' parts.
  // An admin's part number (#602) wins over the automatic one; either way a leading brand (label, raw brand or its first word,
  // followed by a space) is dropped, since the brand has its own row (#702).
  const displayPartNumber = withoutBrandPrefix(shownPartNumber(product, enrichment?.matchBasis.type === "exact_part" ? enrichment.partNumber || ownPartNumber : ownPartNumber), [product.display_brand, product.brand]);
  const brand = product.display_brand;
  // The shopper's part name (#1844): no manufacturer part number anywhere a shopper reads; the structured data keeps it.
  const partName = shopperPartName({ ...product, display_code: displayPartNumber }, { curatedName: enrichment?.displayName, categoryName: productCategoryPath.at(-1)?.name });
  const title = brandedPartName(partName, brand);
  const description = productDescription(override, enrichment?.description, product.description);
  // The admin's intro under the title (#697); without one nothing is rendered and no space is kept.
  const intro = override?.short_description?.trim() || null;
  // The markup is the same for every visitor: it reads the product's own price, never `price`, an account or the garage.
  const trail = productTrail({ categories: productCategoryPath.length ? productCategoryPath : category ? [category] : [], title: partName, path: productPath(product) });
  const structuredProduct = productJsonLd({ supplier: product.supplier, name: title, description: description || intro || undefined, path: productPath(product), sku: product.code, mpn: displayPartNumber, brand,
    images: images.map(image => image.src), gtin: gtin ? { property: gtin, value: refs.eans[0] } : null,
    category: productCategoryPath.map(node => node.name).join(" > ") || category?.name,
    priceKurus: product.price_kurus, available: product.available, stockLabel: product.stock_label, unavailable: product.unavailable,
    pricingSnapshot: product.pricing_snapshot,
    // The cart's own rule on this one item at its list price (free in production: the fee is 0).
    shippingKurus: shippingFee(product.price_kurus ?? 0, 1, shipping).fee,
    vehicleModels: vehicles.length ? vehicles.map(vehicle => vehicle.model) : fallbacks.vehicleModels,
    reviews: reviews && { count: reviews.total, average: reviews.average, shown: reviews.rows.map(review => ({ author: review.display_name, rating: review.rating, title: review.title, body: review.body, published: review.created_at })) } }, siteUrl);
  const vehicle = await currentVehicle(), shown = shownVehicle(vehicle);
  const titleVehicle = await garageTitleVehicle(vehicle);
  const makeNames = vehicles.length || fallbacks.vehicleModels.length ? (await getVehicleBrands()).map(brand => brand.name) : [];
  // Without engine-level TecDoc data, the models named in the supplier's description (#392) can only make a garage
  // vehicle "likely": they never name an engine type.
  const descriptionModels = fallbacks.description ? await descriptionFitments(product.id) : [];
  // Model page links (#674): an engine-level row only once the model table lists the product (until the link sync
  // catches up the page could be a 404); the description's models are the very rows the model page reads.
  const linkedModels = [...vehicles.flatMap(row => row.modelId && modelFits.has(row.modelId) ? [row.modelId] : []), ...descriptionModels.map(row => row.modelId)];
  const modelPaths = linkedModels.length ? await getModelPagePaths(linkedModels) : new Map<number, string>();
  const garageVehicle = vehicle ? await fitmentVehicle(vehicle) : null;
  const fitment = vehicle && fitmentLevel(garageVehicle,
    vehicles.length ? vehicles : descriptionModels.map(row => ({ vehicleTypeId: null, modelId: row.modelId })), fitmentOverrides.removed);
  // "Unknown" because of unlinked rows of other makes only (a Golf against LADA rows) is a plain "not listed" (#876).
  const makeOf = (text: string) => fitmentLabels({ model: text }, makeNames).makeKey;
  // The heading is the part name; the garage vehicle an engine-type link fits is its own line (#1864).
  const heading = partName;
  const fitLine = fitment === "guaranteed" ? vehicleFitLine(titleVehicle) : null;
  const notListed = vehicleNotListed(notListedInput({ level: fitment, vehicle: garageVehicle, vehicleMake: vehicle ? makeOf(vehicle.make) : "",
    rows: vehicles, vehicleModels: fallbacks.vehicleModels, makeOf }));
  // The enrichment's specifications with the admin's edited, hidden and added keys (#603), labelled in Turkish like the catalog cards (#622).
  const specifications: [string, string][] = [...applySpecOverrides(pageSpecifications(enrichment?.specifications || [], enrichment?.matchBasis.type === "exact_part", refs.eans.length > 0), specOverrides).map(([key, value]): [string, string] => [translateSpecificationLabel(key), translateSpecificationList(value)]), ["Üretici", brand], ["Üretici parça numarası", displayPartNumber]];
  if (product.oem) specifications.unshift(["OEM numarası", product.oem]);
  if (refs.eans.length) specifications.push(["Barkod (EAN)", refs.eans.join(", ")]);
  const specificationRows = mergeSpecificationRows(specifications);
  const hasFitment = vehicles.length > 0 || fallbacks.vehicleModels.length > 0 || descriptionModels.length > 0;
  // With an admin's decisions the enrichment's model list is not used (modelFallbacks): the shown vehicles' models instead.
  const fitmentSummary = fallbacks.vehicleModels.length ? fallbacks.vehicleModels
    : vehicles.length ? [...new Set(vehicles.map(row => row.model))] : descriptionModels.map(row => `${row.brand} ${row.model}`);
  // The list prints its first model groups, the garage vehicle's first; the rest loads from /api/product-fitments/[id]
  // under the version of the garage-independent list (#966), as do the printed groups' engine rows past 24 (#1324).
  const fitmentGarage = garageVehicle && vehicle ? { ...garageVehicle, makeLabel: fitmentLabels({ model: vehicle.make }, makeNames).makeLabel } : null;
  const fitmentList = productPageFitment({ vehicles, makeNames, modelFits, modelPaths }, fitmentGarage, product.id);
  // The OEM and equivalent numbers (#1211): a long list prints its first rows, the linked and vehicle-maker ones first;
  // the rest loads from /api/product-references/[id] under the whole list's version.
  const { rows, oemBrands } = await productReferenceRows(product, refs);
  const referenceView = initialReferenceView(rows, oemBrands, `/api/product-references/${product.id}?v=${fitmentVersion(rows)}`);
  // The editorial blocks (#1757): the part type's article (deepest category with a note, else the top-level category's
  // note), the brand's note and a summary built from the page's own data.
  const partArticle = partTypeArticle(productCategoryPath.map(node => node.name), product.category ?? undefined, `${partName} ${product.name}`);
  const brandInfo = brandNote(brand);
  const brandArticle = brandGuide(brand);
  const summary = productSummary({ title: partName, brand, partNumber: "", models: fitmentSummary,
    modelsFromDescription: !vehicles.length && !fallbacks.vehicleModels.length && descriptionModels.length > 0,
    referenceBrands: rows.map(([name]) => name), oemBrands, original: brandNoteKey(brand) === "ORIJINAL" });
  // The four facts beside the gallery: the first technical rows that are not the identity the heading already shows.
  const keyFacts = specificationRows.filter(([label]) => !["Üretici", "Üretici parça numarası", "Barkod (EAN)"].includes(label)).slice(0, 4);
  const modelCount = new Set(fitmentSummary).size;
  const crumbLink = "transition-colors hover:text-brand-strong max-[750px]:inline-flex max-[750px]:min-h-11 max-[750px]:items-center";
  const crumbSeparator = <BreadcrumbSeparator className="max-[750px]:shrink-0 [&>svg]:size-[13px]"><StoreIcon name="chevron-right"/></BreadcrumbSeparator>;
  const sectionTitle = "mb-5 text-[22px] leading-[30px] font-semibold tracking-[-.4px] max-[750px]:mb-4 max-[750px]:text-xl max-[750px]:leading-7";
  const shell = "mx-auto w-full max-w-[1440px] px-3.5 min-[1450px]:px-8 max-[750px]:px-4";
  const card = "rounded-xl border border-border bg-white";
  const garageNote = "flex items-start gap-2 text-[13px] leading-5 [&>svg]:mt-0.5 [&>svg]:shrink-0";
  // Every quick link row has the dialog trigger's look (ProductInfoDialog: storeButton ghost/md), links included, so the
  // four rows line up; each sits in a slot with a top rule.
  const quickSlot = "border-t border-border py-1";
  const quickLink = cn(storeButton({ intent: "ghost", size: "md" }), "-mx-2 flex w-[calc(100%+16px)] items-center justify-start gap-3 px-2 text-left whitespace-normal");
  const sections = [
    ["#urun-aciklamasi", "Açıklama", true],
    ["#product-specifications", "Teknik özellikler", specificationRows.length > 0],
    ["#uyumlu-araclar", "Uyumlu araçlar", hasFitment],
    ["#oem-numaralari", "OEM ve muadil", rows.length > 0],
    ["#degerlendirmeler", "Değerlendirmeler", Boolean(reviews)],
    ["#urun-yardim", "Yardım", true],
  ].filter(([, , shown]) => shown);
  return <div className="text-sm leading-5 text-foreground"><section className={cn(shell, "pb-14 max-[750px]:pb-10")}>
    <JsonLd data={structuredProduct}/>{product.price_kurus !== null && !product.unavailable && <TrackViewItem item={catalogItem({ id: product.id, name: `${title} ${brand} ${displayPartNumber}`, brand, category: productCategoryPath.map(node => node.name).join(" > ") || category?.name }, servicePrice(product.price_kurus, isB2B ? account!.discount_percent : 0))}/>}{product.supplier !== "demo" && <JsonLd data={breadcrumbJsonLd(trail, siteUrl)}/>}
    <Breadcrumb aria-label="Sayfa yolu" className="py-3 max-[750px]:py-0">
      <BreadcrumbList className="gap-[7px] text-[13px] leading-5 text-muted-foreground max-[750px]:flex-nowrap max-[750px]:overflow-x-auto max-[750px]:whitespace-nowrap max-[750px]:[scrollbar-width:none] max-[750px]:[&::-webkit-scrollbar]:hidden">
        {trail.map((crumb, index) => index === trail.length - 1
          ? <BreadcrumbItem key={crumb.path} className="max-[750px]:shrink-0"><BreadcrumbPage className="text-inherit max-[750px]:block max-[750px]:max-w-[60vw] max-[750px]:truncate">{crumb.name}</BreadcrumbPage></BreadcrumbItem>
          : <Fragment key={crumb.path}><BreadcrumbItem className="max-[750px]:shrink-0"><BreadcrumbLink className={crumbLink} render={<Link href={crumb.path}/>}>{crumb.name}</BreadcrumbLink></BreadcrumbItem>{crumbSeparator}</Fragment>)}
      </BreadcrumbList>
    </Breadcrumb>
    {/* Desktop: [gallery | facts] above the sections, the purchase card sticky on the right across both rows. Below
        1100px the card follows the facts; on phones everything is one column and the form becomes the bottom bar. */}
    <div className="grid grid-cols-[minmax(0,1fr)_340px] items-start gap-x-8 gap-y-10 max-[1100px]:grid-cols-1 max-[1100px]:gap-y-6">
      <div className="grid min-w-0 grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-start gap-8 max-[750px]:grid-cols-1 max-[750px]:gap-4">
        <div className="relative min-w-0">
          <div className={cn(card, "overflow-hidden")}>{images.length ? <ProductGallery key={product.id} images={images} alt={title} compact/> : <div className="flex h-[400px] items-center justify-center p-12 max-[750px]:h-[300px] max-[750px]:p-3"><PartArt kind={category?.art} className="h-[300px] w-full"/></div>}</div>
          {product.supplier === "demo" && <p className="mt-2 text-xs text-muted-foreground">Sentetik örnek ürün</p>}
        </div>
        <div className="min-w-0">
          {(brand || displayPartNumber) && <p className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-muted-foreground">
            {brand && <span className="font-semibold tracking-[.3px] text-foreground uppercase">{brand}</span>}
            {brand && displayPartNumber && <span aria-hidden className="h-3.5 border-l border-border"/>}
            {displayPartNumber && <><span className="sr-only">Ürün kodu: </span><span className="font-mono font-semibold text-foreground">{displayPartNumber}</span><CopyCodeButton code={displayPartNumber}/></>}
          </p>}
          <h1 className="mb-2 text-[30px] leading-[38px] font-bold tracking-[-.02em] wrap-anywhere max-[1000px]:text-[26px] max-[1000px]:leading-[34px] max-[750px]:text-2xl max-[750px]:leading-8 max-[750px]:tracking-[-.5px]">{heading}</h1>
          {fitLine && <p className="mb-2 text-[15px] leading-6 font-semibold text-success">{hasFitment ? <a className="flex items-center gap-1.5 hover:underline" href="#uyumlu-araclar"><StoreIcon name="circle-check" size={17} className="shrink-0"/>{fitLine}</a> : <span className="flex items-center gap-1.5"><StoreIcon name="circle-check" size={17} className="shrink-0"/>{fitLine}</span>}</p>}
          {reviews && <a className="mb-2 inline-flex min-h-11 items-center gap-2 text-[13px] text-primary hover:underline" href={`#${reviewsAnchor}`}><RatingStars value={reviews.average} small/>{ratingText(reviews.average)} · {reviews.total} değerlendirme</a>}
          {intro && <p className="mb-3 text-[15px] leading-6 wrap-anywhere text-muted-foreground">{intro}</p>}
          <div className={cn("mt-2 flex min-h-[52px] items-center gap-3 rounded-xl border px-4 py-2.5", vehicle ? "border-selected bg-accent" : "border-transparent bg-warning-subtle")}>{vehicle ? <StoreIcon name="car-front" size={20} className="shrink-0 text-primary"/> : <StoreIcon name="circle-alert" size={20} className="shrink-0 text-chart-3"/>}<GarageButton vehicle={shown} variant="product"/></div>
          <div className="mt-2 flex flex-col gap-2 empty:hidden">
            {fitment === "likely" && (descriptionModels.length
              ? <p className={cn(garageNote, "text-warning")}><StoreIcon name="info" size={17}/>Garajındaki {shown!.makeLabel} {shown!.modelLabel} modeli ürün açıklamasında geçiyor; motor tipi doğrulanmadı, siparişten önce OEM kodunu kontrol et.</p>
              : <p className={cn(garageNote, "text-warning")}><StoreIcon name="info" size={17}/>Garajındaki {shown!.makeLabel} {shown!.modelLabel} modeli listede; motor tipini <a className="underline" href="#uyumlu-araclar">uyumlu araçlar</a> tablosundan doğrula.</p>)}
            {!fitIndependent && vehicle && fitment === "unknown" && !notListed && <p className={cn(garageNote, "text-warning")}><StoreIcon name="info" size={17}/>Bu ürünün aracınla uyumu doğrulanamadı; siparişten önce {product.oem || rows.length > 0 ? "OEM kodunu" : "ürün özelliklerini"} kontrol et.</p>}
            {!fitIndependent && notListed && <p className={cn(garageNote, "font-semibold text-destructive-strong")} role="alert"><StoreIcon name="circle-alert" size={17}/><span>Seçili aracınla uyumlu görünmüyor: garajındaki {shown!.makeLabel} {shown!.modelLabel}, bu ürünün <a className="underline" href="#uyumlu-araclar">uyumlu araçlar</a> listesinde görünmüyor. Siparişten önce {product.oem || rows.length > 0 ? "OEM kodunu" : "ürün özelliklerini"} kontrol et.</span></p>}
            {!fitIndependent && fitment === "mismatch" && <p className={cn(garageNote, "font-semibold text-destructive-strong")} role="alert"><StoreIcon name="circle-alert" size={17}/>Garajındaki {shown!.makeLabel} {shown!.modelLabel}{vehicle!.engine ? ` ${vehicle!.engine}` : ""} bu ürünün uyumluluk listesinde yok. Siparişten önce OEM kodunu kontrol et.</p>}
          </div>
          {keyFacts.length > 0 && <dl className="mt-4 grid grid-cols-2 gap-2 max-[400px]:grid-cols-1">{keyFacts.map(([label, value]) => <div key={label} className="min-w-0 rounded-lg bg-muted px-3 py-2.5"><dt className="text-xs leading-4 text-muted-foreground">{label}</dt><dd className="mt-1 font-medium wrap-anywhere">{value}</dd></div>)}</dl>}
          {(hasFitment || rows.length > 0) && <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2">
            {hasFitment && <a href="#uyumlu-araclar" className="group flex min-h-11 items-center gap-3 rounded-xl bg-accent px-3.5 py-3 transition-colors hover:bg-selected"><StoreIcon name="car-front" size={18} className="shrink-0 text-primary"/><span className="min-w-0 flex-1"><strong className="block font-medium">{modelCount} araç modeliyle uyumlu</strong><small className="block truncate text-[13px] text-muted-foreground">{fitmentSummary.slice(0, 3).map(vehicleSeriesLabel).join(", ")}</small></span><StoreIcon name="chevron-right" size={16} className="shrink-0 text-muted-foreground group-hover:text-primary"/></a>}
            {rows.length > 0 && <a href="#oem-numaralari" className="group flex min-h-11 items-center gap-3 rounded-xl bg-accent px-3.5 py-3 transition-colors hover:bg-selected"><StoreIcon name="layers" size={18} className="shrink-0 text-primary"/><span className="min-w-0 flex-1"><strong className="block font-medium">{rows.length} markanın OEM ve muadil numarası</strong><small className="block truncate text-[13px] text-muted-foreground">{product.oem ? `OEM: ${product.oem}` : rows.slice(0, 4).map(([name]) => name).join(", ")}</small></span><StoreIcon name="chevron-right" size={16} className="shrink-0 text-muted-foreground group-hover:text-primary"/></a>}
          </div>}
        </div>
      </div>
      <aside className="min-w-0 min-[1101px]:sticky min-[1101px]:top-6 min-[1101px]:col-start-2 min-[1101px]:row-span-2 min-[1101px]:row-start-1" aria-label="Satın alma">
        <div className={cn(card, "p-5 shadow-card-hover max-[750px]:p-4")}>
          {brand && <div className="mb-4 flex min-h-9 items-center justify-between gap-3 border-b border-border pb-4">
            <ManufacturerBadge brand={brand} logo={logos.get(brand)} className="inline-flex items-center text-[15px] font-semibold"/>
            {manufacturerHref && <Link prefetch={false} href={manufacturerHref} className="inline-flex min-h-11 items-center gap-1 text-[13px] text-primary hover:underline">Tüm {brand} ürünleri<StoreIcon name="chevron-right" size={14}/></Link>}
          </div>}
          {product.unavailable ? <>
            <h2 className="text-xl leading-7 font-semibold">{product.stock_label}</h2>
            <p className="mt-1 mb-4 text-muted-foreground">{product.price_only
              ? "Bu parça tedarikçimizin listesinde, ancak güncel stok ve fiyat bilgisi henüz yok; şu an sipariş verilemiyor. Bilgi geldiğinde haber verebiliriz."
              : "Tedarikçilerimiz bu ürünü şu an sunmuyor; yeniden satışa sunulduğunda sipariş verebilirsin."}</p>
            <PurchaseForm productId={product.id} name={partName} available={false} maxQuantity={1} variant="product" className="buy-form-card"/>
            <RestockRequestForm productId={product.id} email={account?.email} priceOnly={product.price_only}/>
          </> : product.price_kurus === null ? <div><h2 className="text-xl leading-7 font-semibold">Fiyat bilgisi güncelleniyor</h2><p className="mt-1 text-muted-foreground">Güncel fiyat alındığında siparişe açılacak.</p></div> : <>
            {isB2B && <span className="text-xs text-muted-foreground">Servisine özel B2B fiyatı</span>}
            <p className="text-[32px] leading-10 font-extrabold tracking-[-.02em] tabular-nums">{price}</p>
            {reference && <><p className="text-[15px] text-muted-foreground"><span className="sr-only">Önceki fiyat: </span><s>{money(reference.referenceKurus)}</s></p>
              <p className="text-[13px] text-muted-foreground">Kampanya {campaignWindowText(reference.since, reference.until)}
                <span className="block">Üstü çizili fiyat, indirimden önceki 10 günün en düşük fiyatıdır.</span></p></>}
            {campaignEnd && <p className="text-[13px] text-muted-foreground">Kampanya {campaignEndText(campaignEnd)} tarihine kadar</p>}
            <p className="mt-1 mb-4 text-[13px] text-muted-foreground">KDV dahil · <Link className="hover:text-primary hover:underline" href="/bilgi/teslimat">kargo ücreti hariç</Link></p>
            <PurchaseForm productId={product.offer_id ?? product.id} name={partName} available={product.available} maxQuantity={product.max_quantity} variant="product" price={price!} className="buy-form-card"/>
          </>}
          {!product.unavailable && <p className={cn("mt-3 flex min-h-9 items-center gap-2 rounded-lg px-3 text-[13px]", product.available ? "bg-success-subtle text-success" : "bg-tint text-muted-foreground")}><StoreIcon name="package-check" size={17}/>{product.stock_label}</p>}
          {paymentOptions.length > 1 && <PaymentOptions options={paymentOptions}/>}
          <nav className="mt-3" aria-label="Ürün hakkında kısayollar">
            <div className={quickSlot}><ProductInfoDialog icon="truck" label={product.source === "supplier" ? "Teslimat: stok ve sevk süresi siparişte teyit edilir" : "Teslimat bilgileri"}
              title="Teslimat bilgileri" description="Siparişin hazırlanması ve teslim süresi · Teslimat ve İade Koşulları" href="/teslimat-ve-iade" linkLabel="Tüm teslimat ve iade koşulları">
              <PolicySections titles={deliverySections}/></ProductInfoDialog></div>
            <div className={quickSlot}><ProductInfoDialog icon="rotate-ccw" label="İade ve değişim koşulları"
              title="İade ve değişim koşulları" description="Cayma hakkı, geri gönderim ve bedel iadesi · Mesafeli Sözleşmeler Yönetmeliği kapsamında" href="/teslimat-ve-iade" linkLabel="Tüm teslimat ve iade koşulları">
              <PolicySections titles={returnSections}/></ProductInfoDialog></div>
            {hasFitment && <div className={quickSlot}><a className={quickLink} href="#uyumlu-araclar"><StoreIcon name="car-front" size={18} className="shrink-0 text-muted-foreground"/><span className="flex-1">Bu parça hangi araçlara uyumlu?</span><StoreIcon name="chevron-right" size={15} className="shrink-0 text-muted-foreground"/></a></div>}
            <div className={quickSlot}><a className={quickLink} href="#product-specifications"><StoreIcon name="clipboard-check" size={18} className="shrink-0 text-muted-foreground"/><span className="flex-1">Tüm teknik özellikler</span><StoreIcon name="chevron-right" size={15} className="shrink-0 text-muted-foreground"/></a></div>
          </nav>
          {!account && <div className="mt-2 border-t border-border pt-3"><LoginButton accountEmail={accountEmailEnabled()}>B2B hesabınla özel fiyatlarını gör →</LoginButton></div>}
        </div>
      </aside>
      <div className="min-w-0">
        <nav className="sticky top-0 z-10 -mx-1 mb-8 flex gap-1 overflow-x-auto border-b border-border bg-white px-1 [scrollbar-width:none] max-[750px]:static max-[750px]:mb-6 [&::-webkit-scrollbar]:hidden" aria-label="Ürün bilgileri">{sections.map(([href, label]) => <a key={String(href)} href={String(href)} className="my-1.5 inline-flex min-h-11 shrink-0 items-center rounded-lg px-3.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-brand-strong">{label}</a>)}</nav>
        <section className="scroll-mt-16" id="urun-aciklamasi" aria-labelledby="description-title">
          <h2 id="description-title" className={sectionTitle}>Ürün açıklaması</h2>
          <div className="rounded-xl bg-accent p-5 max-[750px]:p-4"><p className="mb-1 flex items-center gap-2 text-[13px] font-semibold tracking-[.3px] text-primary uppercase"><StoreIcon name="info" size={16}/>Kısaca bu ürün</p><p className="text-[15px] leading-6 text-secondary-foreground">{summary.join(" ")}</p></div>
          {description && <p className="mt-5 text-[15px] leading-[26px] whitespace-pre-line text-muted-foreground">{description}</p>}
          {(partArticle || brand) && <div className={cn("mt-6 grid items-start gap-4", partArticle && brand && "grid-cols-2 max-[900px]:grid-cols-1")}>
            {partArticle && <article className="rounded-xl bg-tint p-5 max-[750px]:p-4" aria-labelledby="part-type-title">
              <p className="mb-1 flex items-center gap-2 text-[13px] font-semibold tracking-[.3px] text-primary uppercase"><StoreIcon name="book-open" size={16}/>Parça rehberi</p>
              {"note" in partArticle ? <>
                <h3 id="part-type-title" className="mb-3 text-lg leading-6 font-semibold">{partArticle.note.name} nedir, ne zaman değişir?</h3>
                <h4 className="mt-3 font-semibold">Ne işe yarar?</h4><p className="mt-1 leading-6 text-muted-foreground">{partArticle.note.what}</p>
                <h4 className="mt-3 font-semibold">Ne zaman kontrol ettirmeli?</h4><p className="mt-1 leading-6 text-muted-foreground">{partArticle.note.when}</p>
                <h4 className="mt-3 font-semibold">Seçerken nelere dikkat etmeli?</h4><p className="mt-1 leading-6 text-muted-foreground">{partArticle.note.choose}</p>
              </> : <>
                <h3 id="part-type-title" className="mb-2 text-lg leading-6 font-semibold">{partArticle.fallback.heading}</h3>
                <p className="leading-6 text-muted-foreground">{partArticle.fallback.text}</p>
              </>}
              {"primary" in partArticle && partArticle.primary && <Link prefetch={false} href={guidePath(partArticle.primary.slug)} className="mt-4 flex min-h-11 items-center gap-2 border-t border-border py-1 pt-2 font-semibold text-primary hover:underline"><StoreIcon name="book-open" size={15} className="shrink-0"/>{"primaryExact" in partArticle && partArticle.primaryExact ? "Rehberin tamamını oku" : "İlgili rehber"}: {partArticle.primary.title}</Link>}
              {partArticle.guides.length > 0 && <ul className="mt-4 flex flex-col border-t border-border pt-2">{partArticle.guides.map(guide => <li key={guide.slug}><Link prefetch={false} href={guidePath(guide.slug)} className="flex min-h-11 items-center gap-2 py-1 font-medium text-primary hover:underline"><StoreIcon name="arrow-right" size={15} className="shrink-0"/>{guide.title}</Link></li>)}</ul>}
            </article>}
            {brand && <article className="rounded-xl bg-tint p-5 max-[750px]:p-4" aria-labelledby="brand-note-title">
              <p className="mb-1 flex items-center gap-2 text-[13px] font-semibold tracking-[.3px] text-primary uppercase"><StoreIcon name="factory" size={16}/>Marka</p>
              <h3 id="brand-note-title" className="mb-2 text-lg leading-6 font-semibold">{brandNoteKey(brand) === "ORIJINAL" ? "Orijinal parça nedir?" : `${brand} hakkında`}</h3>
              <p className="leading-6 text-muted-foreground">{brandInfo?.text ?? `${brand} ürünlerinin teknik bilgileri ve uyumluluk listeleri üretici kataloğuna dayanır.`}</p>
              <p className="mt-3 rounded-lg bg-white px-3 py-2 text-[13px] leading-5 text-muted-foreground">Ürün bilgileri bilgilendirme amaçlıdır; üretici ürün özelliklerinde ve ambalajında değişiklik yapabilir.</p>
              {brandArticle && <Link prefetch={false} href={guidePath(brandArticle.slug)} className="mt-2 flex min-h-11 items-center gap-1.5 font-medium text-primary hover:underline"><StoreIcon name="book-open" size={15} className="shrink-0"/>{brandArticle.brand?.name} markasını tanı</Link>}
              {manufacturerHref && <Link prefetch={false} href={manufacturerHref} className="mt-2 inline-flex min-h-11 items-center gap-1.5 font-medium text-primary hover:underline">Tüm {brand} ürünlerini gör<StoreIcon name="chevron-right" size={15}/></Link>}
            </article>}
          </div>}
        </section>
        {specificationRows.length > 0 && <section className="mt-12 scroll-mt-16 max-[750px]:mt-10" id="product-specifications" aria-labelledby="specifications-title">
          <h2 id="specifications-title" className={sectionTitle}>Teknik özellikler</h2>
          <p className="sr-only">{title} {displayPartNumber} teknik bilgileri</p>
          <dl className={cn(card, "overflow-hidden")}>{specificationRows.map(([label, value]) => <div key={label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 border-b border-border px-5 py-3 last:border-b-0 even:bg-tint max-[750px]:px-4"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium wrap-anywhere">{value}</dd></div>)}</dl>
        </section>}
        {fitmentList ? <ProductFitment view={fitmentList}/> : fallbacks.vehicleModels.length > 0 && <section className="mt-[42px] scroll-mt-16" id="uyumlu-araclar"><h2 className={sectionTitle}>Uyumlu araç modelleri</h2><div className="flex flex-wrap gap-3">{fallbacks.vehicleModels.map(model => <span key={model} className="rounded-lg border border-border bg-white px-[18px] py-3">{vehicleSeriesLabel(model)}</span>)}</div><p className="mt-3 text-muted-foreground">Motor ve üretim yılı uyumluluğunu OEM numarasıyla kontrol et.</p></section>}
        {descriptionModels.length > 0 && <section className="mt-[42px] scroll-mt-16" id="uyumlu-araclar"><h2 className={sectionTitle}>Uyumlu araç modelleri</h2><div className="flex flex-wrap gap-3">{descriptionModels.map(row => {
          const label = <>{vehicleSeriesLabel(`${row.brand} ${row.model}`)}{describeYears(row) && <span className="text-muted-foreground"> · {describeYears(row)}</span>}</>, href = modelPaths.get(row.modelId);
          // A linked model (#674) reads as a link at rest too: blue text and an arrow, not only on hover.
          return href ? <Link key={row.modelId} prefetch={false} href={href} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-[18px] py-3 text-primary transition-colors hover:border-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"><span>{label}</span><StoreIcon name="chevron-right" size={15} className="shrink-0"/></Link>
            : <span key={row.modelId} className="rounded-lg border border-border bg-white px-[18px] py-3">{label}</span>;
        })}</div><p className="mt-3 text-muted-foreground">Bu liste tedarikçinin ürün açıklamasından çıkarıldı; motor tipi doğrulanmadı. Siparişten önce OEM numarasıyla kontrol et.</p></section>}
        {rows.length > 0 && <ProductReferences view={referenceView} title={hasEquivalents({ rows, oemBrands }) ? `${title} OEM numaraları ve muadiller` : `${title} OEM numaraları`}/>}
        {reviews && <ProductReviewsSection reviews={reviews} path={productPath(product)} rulesHref={legalSectionHref("uyelik-ve-kullanim-kosullari", "Ürün Değerlendirmeleri")} titleClassName={sectionTitle}/>}
        <section className={cn(card, "mt-12 flex scroll-mt-16 gap-4 bg-tint p-5 max-[750px]:mt-10 max-[750px]:p-4")} id="urun-yardim"><StoreIcon name="headphones" size={28} className="shrink-0 text-primary"/><div><h2 className="mb-1 text-lg leading-6 font-semibold">Bu ürün hakkında soruların mı var?</h2><p className="text-muted-foreground">{heading} için ürün, uyumluluk ve sipariş bilgileri konusunda yardım al.</p><Link className="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary hover:underline" href="/bilgi/yardim">Yardım merkezine git <StoreIcon name="chevron-right" size={15}/></Link></div></section>
      </div>
    </div>
  </section></div>;
}
