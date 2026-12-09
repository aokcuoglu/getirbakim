import { commonMake, foldText, modelAnchors, modelFamily, modelKeyword, modelMake, namedVehicle, primaryVehicle, readableProductName, titleWithoutIdentity, vehicleLabel, withoutYears } from "@/modules/store/product-name";
import { isEnglishTypeName, turkishTypeName } from "@/modules/store/suggestion-names";
import { descriptionMin } from "./meta-text";

// The page part of a search title stays within 60 characters: the root template appends " | Getirbakim" to it, and
// results show roughly 60 characters before cutting, so the brand, name and part number come first.
const titleBudget = 60;
const descriptionBudget = 160;

const wordsOf = (text: string) => foldText(text).split(/[^a-z0-9]+/).filter(Boolean);

/**
 * The part number without a leading brand ("BOSCH 0986…" next to the brand "BOSCH"). A brand of several words ("KALE
 * RADYATOR") is often written by its first word alone in the number ("KALE 12345"), so that prefix goes too; the
 * number is never emptied.
 */
export function numberWithoutBrand(partNumber: string, brand: string): string {
  const number = foldText(partNumber);
  const folded = foldText(brand).trim();
  for (const prefix of [folded, folded.split(/\s+/)[0]]) {
    if (prefix && number.startsWith(`${prefix} `) && partNumber.slice(prefix.length).trim()) return partNumber.slice(prefix.length).trim();
  }
  return partNumber.trim();
}

const codeKey = (text: string) => foldText(text).replace(/[^a-z0-9]+/g, "");

/**
 * The product's OEM text without a leading "OEM:" label or a trailing separator ("96469288 /" → "96469288"); empty when
 * it only repeats the part number, alone or after the brand ("NGK 3052" beside NGK 3052).
 */
function cleanOem(oem: string | undefined, brand: string, partNumber: string): string {
  const cleaned = (oem ?? "").trim().replace(/^oem\s*:?\s*/i, "").replace(/[\s/,;-]+$/, "");
  const key = codeKey(cleaned);
  if (!key) return "";
  const number = numberWithoutBrand(partNumber, brand);
  return [partNumber, number, `${brand} ${number}`].some(code => codeKey(code) === key) ? "" : cleaned;
}

/** Name words that fit `room` characters, cut at a word boundary and never left with an open parenthesis. */
function fitWords(name: string, room: number): string {
  const words = name.split(" ").filter(Boolean);
  while (words.length > 0 && words.join(" ").length > room) words.pop();
  while (words.length > 0 && words.join(" ").split("(").length > words.join(" ").split(")").length) {
    const open = words.findLastIndex(word => word.includes("("));
    words.length = open;
  }
  return words.join(" ").replace(/[\s,/-]+$/, "");
}

/** The vehicle the product is about, with its full and short label; null when no vehicle can be named. */
function mainVehicle(vehicles: string[], hint: string, supplierName = "") {
  const model = namedVehicle(vehicles, supplierName)?.model ?? primaryVehicle(vehicles, hint);
  return model === null ? null : { model, ...vehicleLabel(model) };
}

/** " – ‹Marka› uyumlu" for a part of several models of one make that its name does not single out; none for other lists. */
function makeSuffix(base: string, input: { brand: string; name: string; vehicles: string[] }, max: number): string {
  const make = commonMake(input.vehicles);
  if (!make) return base;
  const makeWords = wordsOf(make);
  if (makeWords.every(word => wordsOf(input.name).includes(word) || wordsOf(input.brand).includes(word))) return base;
  const candidate = `${base} – ${make} uyumlu`;
  return candidate.length <= max ? candidate : base;
}

/**
 * "‹Marka› ‹ad› ‹parça no›", then " – ‹araç› uyumlu" when it fits (the full vehicle name, else the short one, else none;
 * none too when the name already carries the model). Several models of one make that the name does not single out give
 * " – ‹Marka› uyumlu"; across two makes or more nothing is added. Only the name gives way to the limit: brand and part number are the
 * product's identity and are never cut. A title still shorter than 17 characters (under 30 with the site suffix) gains
 * " – OEM ‹kod›" with the first OEM number that has a digit and is not the part number itself, when it fits.
 * This is the shape of the Merchant feed's titles; the product page's search title is `productPageTitle` (#1743).
 */
export function productSeoTitle(input: { brand: string; name: string; partNumber: string; oem?: string; vehicles: string[]; hint: string; max?: number }): string {
  const max = input.max ?? titleBudget;
  return withOemWhenShort(baseSeoTitle(input, max), input, max);
}

/** A title still shorter than 17 characters gains " – OEM ‹kod›" when the product has a real OEM number and it fits. */
function withOemWhenShort(title: string, input: { brand: string; partNumber: string; oem?: string }, max: number): string {
  if (title.length >= 17) return title;
  // Lists are written "A / B", "A, B" or "A; B"; a slash inside a number ("171/2") stays.
  const first = (input.oem ?? "").split(/\s+\/\s*|\s*[,;|\n]\s*/).find(code => code.trim()) ?? "";
  const oem = cleanOem(first, input.brand, input.partNumber);
  const candidate = `${title} – OEM ${oem}`;
  // A code without a digit ("YOK", "ORIJINAL") is a placeholder, not an OEM number.
  return /\d/.test(oem) && candidate.length <= max ? candidate : title;
}

/** The title before a short one gains its OEM number. */
function baseSeoTitle(input: { brand: string; name: string; partNumber: string; vehicles: string[]; hint: string }, max: number): string {
  const number = numberWithoutBrand(input.partNumber, input.brand);
  const fixed = [input.brand, number].filter(Boolean);
  const room = max - fixed.join(" ").length - 1;
  const name = fitWords(input.name, room);
  const base = [input.brand, name, number].filter(Boolean).join(" ");
  if (name !== input.name.trim()) return base;
  const vehicle = mainVehicle(input.vehicles, input.hint);
  if (!vehicle) return makeSuffix(base, input, max);
  if (!vehicle.short) return base;
  const keyword = modelKeyword(vehicle.model);
  if (keyword && wordsOf(input.name).includes(keyword)) return base;
  // A model without a name word ("3", "124") says nothing short; only its full label ("BMW 3") may stand.
  for (const label of keyword === null ? [vehicle.full] : [vehicle.full, vehicle.short]) {
    const candidate = `${base} – ${label} uyumlu`;
    if (candidate.length <= max) return candidate;
  }
  return base;
}

// Makes that supplier names put after the part type ("HAVA FILTRESI PEUGEOT 206"). Makes that are also part words (MAN,
// MINI, SMART, LAND, DS, GAZ, SEAT) are left out; the product's own fitment adds its makes, families and chassis codes.
export const makeWordList = new Set(wordsOf("ALFA ROMEO AUDI BMW CHEVROLET CHRYSLER CITROEN CUPRA DACIA DAEWOO DAF DAIHATSU DODGE FIAT FORD HONDA HYUNDAI ISUZU IVECO JAGUAR JEEP KIA LADA LANCIA ROVER LEXUS MAZDA MERCEDES BENZ MITSUBISHI NISSAN OPEL PEUGEOT PORSCHE RENAULT SAAB SCANIA SKODA SSANGYONG SUBARU SUZUKI TESLA TOFAS TOYOTA VOLKSWAGEN VW VOLVO"));
const romanNumerals = new Set(["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"]);

/**
 * The part type a supplier name starts with: its words up to the first bracket group, number-bearing word, bare mark or
 * (after the first word) vehicle word; "SILECEK SUPURGESI (680+425M) 3008-5008" → "SILECEK SUPURGESI". `vehicleWords` are
 * makes and chassis codes; `modelWords` (a fitment's model words, which may be ordinary part words: "Spring", "Charger")
 * cut the type only when more name follows them and the name is no English type name.
 */
export function supplierPartType(supplierName: string, vehicleWords: Set<string>, modelWords = new Set<string>()): { type: string; rest: string } {
  const words = supplierName.trim().split(/\s+/).filter(Boolean);
  const cutByModel = !isEnglishTypeName(supplierName);
  let end = 0;
  for (; end < words.length; end++) {
    const word = words[end];
    if (/^[([]/.test(word) || /\d/.test(word) || /^[>+\-/:.]+$/.test(word)) break;
    if (end === 0) continue;
    const parts = wordsOf(word);
    if (parts.some(part => vehicleWords.has(part)) || (cutByModel && end < words.length - 1 && parts.some(part => modelWords.has(part)))) break;
  }
  return { type: words.slice(0, end).join(" ").replace(/[\s,;:+\-/]+$/, ""), rest: words.slice(end).join(" ") };
}

const withoutBrackets = (name: string) => name.replace(/[([][^)\]]*[)\]]?/g, " ");

/**
 * The title of a product page (#1743), shaped like what people search: "‹Marka› ‹parça no› ‹parça tipi› – ‹araç› uyumlu".
 * Brand and part number lead and are never cut. The type is the admin's or enrichment's name (`curatedName`, used whole),
 * else the Turkish name of a known English type, else the supplier name's leading words, else the category's name. The
 * vehicle is the model the supplier name itself names (by chassis code or model word), else the one `primaryVehicle`
 * finds, else the make all models share; labels shorten from "Marka Aile Kod" to "Marka Aile", never the type. Without a
 * type or a vehicle, the name's words fill the room (brackets and year ranges left out). A short title gains its OEM number.
 * The Merchant feed keeps `productSeoTitle`.
 */
export function productPageTitle(input: { brand: string; partNumber: string; supplierName: string; curatedName?: string; categoryName?: string; oem?: string; vehicles: string[]; hint: string; max?: number }): string {
  const max = input.max ?? titleBudget;
  const number = numberWithoutBrand(input.partNumber, input.brand);
  const identity = [input.brand, number].filter(Boolean).join(" ");
  const room = max - identity.length - 1;
  const join = (body: string) => [identity, body].filter(Boolean).join(" ");
  const curated = input.curatedName?.trim() ? titleWithoutIdentity(input.curatedName.trim(), input.brand, input.partNumber) : "";
  const anchors = input.vehicles.map(modelAnchors);
  const notRoman = (word: string) => word.length > 1 && !romanNumerals.has(word);
  const vehicleWords = new Set([...makeWordList, ...anchors.flatMap(anchor => [...anchor.makeWords, ...anchor.codes])].filter(notRoman));
  const modelWords = new Set(anchors.map(anchor => anchor.first).filter(notRoman));
  const known = turkishTypeName(input.supplierName);
  const type = curated || known || readableProductName(supplierPartType(input.supplierName, vehicleWords, modelWords).type) || input.categoryName || "";
  const named = namedVehicle(input.vehicles, input.supplierName);
  const model = named?.model ?? primaryVehicle(input.vehicles, input.hint);
  const labels = model ? vehicleLabels(model, named?.code ?? null, input.vehicles) : commonMakeLabel(input);
  if (type && labels.length) {
    const keyword = model ? modelKeyword(model) : null;
    // A type that already carries the model ("GOLF IV FAR SOL", a curated name) needs no suffix.
    if (!(keyword && wordsOf(type).includes(keyword))) {
      const head = join(type);
      const label = labels.find(text => `${head} – ${text} uyumlu`.length <= max);
      if (label) return `${head} – ${label} uyumlu`;
    }
  }
  const cleaned = curated || known || readableProductName(withoutYears(withoutBrackets(input.supplierName)).replace(/\s+/g, " ").trim());
  const title = join(fitWords(cleaned || type, room) || fitWords(type, room));
  return withOemWhenShort(title, input, max);
}

/** " – ‹Marka› uyumlu" for models of one make: its name, unless the brand already says it. */
function commonMakeLabel(input: { brand: string; vehicles: string[] }): string[] {
  const make = commonMake(input.vehicles);
  return make && !wordsOf(make).every(word => wordsOf(input.brand).includes(word)) ? [make] : [];
}

/**
 * The labels of a vehicle from the most to the least specific: "Marka Aile Kod" (only when the supplier name matched by
 * chassis code), "Marka Kısa" (with its generation, only while the list holds one generation of that family), "Marka
 * Aile", then the same without the make for a family with a letter ("Daily", "C5"); a number family ("3008") never stands
 * without its make (#659). A model of only a make has its make as the one label.
 */
function vehicleLabels(model: string, code: string | null, models: string[]): string[] {
  const { full, short } = vehicleLabel(model);
  if (!short) return [full];
  const make = full.slice(0, full.length - short.length).trim();
  // "MINI MINI" names the make twice: the label is the make alone.
  if (!make) return [full];
  const family = modelFamily(model);
  const generations = new Set(models.filter(other => modelMake(other) === modelMake(model) && foldText(modelFamily(other)) === foldText(family)).map(other => vehicleLabel(other).short));
  const singleGeneration = generations.size <= 1;
  const named = /\p{L}/u.test(family);
  // A number family ("123") next to its code ("W123") says the same twice.
  const coded = code && named && !wordsOf(short).includes(code.toLowerCase()) ? ` ${code}` : "";
  return [...new Set([coded && `${make} ${family}${coded}`, singleGeneration && `${make} ${short}`, `${make} ${family}`,
    coded && named && `${family}${coded}`, singleGeneration && named && short, named && family].filter((label): label is string => Boolean(label)))];
}

// Stock is named as a state ("stok durumu"), never as a quantity (docs/brand-guide.md).
const fillerSentences = [
  "Siparişten önce araç uyumluluğunu OEM numarası ve araç bilgileriyle kontrol et.",
  "Fiyat ve stok durumunu ürün sayfasında gör.",
];

const sentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/**
 * Sentences added while they fit 160 characters: "‹Marka› ‹parça no› ‹ad›.", "OEM: ‹kod›.", "Uyumlu araçlar: A, B ve N model
 * daha.", then the product's own description. The part number keeps descriptions of different products apart; price and
 * stock figures are left out, they change faster than a search result is refreshed. The OEM sentence is left out when it
 * only repeats the part number. A description still shorter than `min` (100) gains fixed advice sentences while they fit.
 */
export function productSeoDescription(input: { brand: string; name: string; supplierName?: string; partNumber: string; oem?: string; vehicles: string[]; text?: string; hint?: string; max?: number; min?: number }): string {
  const max = input.max ?? descriptionBudget;
  const number = numberWithoutBrand(input.partNumber, input.brand);
  const lead = [input.brand, number].filter(Boolean).join(" ");
  let description = sentence(`${lead} ${fitWords(input.name, max - lead.length - 2)}`.trim());
  const append = (next: string) => {
    if (description.length + 1 + next.length > max) return false;
    description = `${description} ${next}`;
    return true;
  };
  const oem = cleanOem(input.oem, input.brand, input.partNumber);
  if (oem) append(`OEM: ${oem}.`);
  const main = mainVehicle(input.vehicles, input.hint ?? input.name, input.supplierName);
  const labels = [...new Set(input.vehicles.map(vehicleLabel).filter(label => label.short).map(label => label.full))];
  if (main) labels.sort((a, b) => Number(b === main.full) - Number(a === main.full));
  for (let shown = Math.min(labels.length, 4); shown >= 1; shown--) {
    const rest = labels.length - shown;
    if (append(`Uyumlu araçlar: ${labels.slice(0, shown).join(", ")}${rest > 0 ? ` ve ${rest} model daha` : ""}.`)) break;
  }
  const text = input.text && /\p{L}/u.test(input.text) ? readableProductName(input.text) : "";
  if (text) {
    const room = max - description.length - 1;
    if (sentence(text).length <= room) append(sentence(text));
    else if (room >= 30) {
      const cut = fitWords(text, room - 1);
      if (cut) append(`${cut}…`);
    }
  }
  for (const advice of fillerSentences) if (description.length < (input.min ?? descriptionMin)) append(advice);
  return description;
}
