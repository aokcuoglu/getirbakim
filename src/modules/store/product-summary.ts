// The product page's "Kısaca bu ürün" paragraph (#1757): plain sentences built only from the page's own data (brand,
// part number, fitment models, OEM and equivalent numbers), so a visitor who is not a mechanic reads in one place what
// the tables below say. Nothing is added that the data does not hold: no claim of quality, origin or compatibility.
import { vehicleSeriesLabel } from "./vehicle-label";

export type ProductSummaryInput = {
  title: string;
  brand: string;
  partNumber: string;
  /** The page's fitment model names (fitmentSummary): engine-level or model-level, the description's included. */
  models: string[];
  /** Whether the models come from the supplier's description only (no engine-level data). */
  modelsFromDescription: boolean;
  /** Reference brands of the OEM and equivalent list. */
  referenceBrands: string[];
  /** The vehicle makers among them (their numbers are OEM numbers). */
  oemBrands: ReadonlySet<string>;
  /** The brand is the vehicle maker's own label ("ORIJINAL"): no manufacturer to name. */
  original?: boolean;
};

const list = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ve ${items.at(-1)}`;

export function productSummary(input: ProductSummaryInput): string[] {
  const { title, brand, partNumber, models, modelsFromDescription, referenceBrands, oemBrands, original } = input;
  const sentences: string[] = [];
  sentences.push(original && partNumber ? `${title}, araç üreticisinin ${partNumber} numaralı orijinal parçasıdır.` : original ? `${title}, araç üreticisinin orijinal parçasıdır.` : brand && partNumber ? `${title}, ${brand} tarafından ${partNumber} parça numarasıyla üretilir.` : brand ? `${title}, ${brand} tarafından üretilir.` : `${title} ürününün teknik bilgileri aşağıda yer alır.`);
  const unique = [...new Set(models)];
  if (unique.length) {
    const shown = unique.slice(0, 3).map(vehicleSeriesLabel);
    // "A, B, C ve 74 model daha" / "A, B ve C": one "ve" per sentence.
    const named = unique.length > 3 ? shown.join(", ") : list(shown);
    const more = unique.length > 3 ? ` ve ${unique.length - 3} model daha` : "";
    sentences.push(modelsFromDescription
      ? `Tedarikçinin ürün açıklamasında ${named}${more} geçiyor; motor tipi doğrulanmadığından siparişten önce OEM numarasını kontrol et.`
      : `Uyumluluk listesinde ${named}${more} yer alıyor; motor ve yıl ayrıntıları “Uyumlu araçlar” bölümünde.`);
  }
  const oem = referenceBrands.filter(name => oemBrands.has(name)).length;
  const equivalent = referenceBrands.length - oem;
  if (oem && equivalent) sentences.push(`${oem} araç üreticisinin OEM numarası ve ${equivalent} markanın muadil numarasıyla eşleşir.`);
  else if (oem) sentences.push(`${oem} araç üreticisinin OEM numarasıyla eşleşir.`);
  else if (equivalent) sentences.push(`${equivalent} markanın muadil numarasıyla eşleşir.`);
  if (unique.length || referenceBrands.length) sentences.push("En güvenilir kontrol, söktüğün parçanın üzerindeki numarayı bu listelerle karşılaştırmaktır.");
  return sentences;
}
