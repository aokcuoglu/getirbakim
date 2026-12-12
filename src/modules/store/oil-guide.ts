/**
 * The engine oil guide (/motor-yagi-rehberi): plain-language notes per grade, a usage label read from the ACEA classes,
 * and the grouping of pack sizes into one product line. Guidance only: the vehicle's manual and the maker's approval decide.
 */

/** What a grade is usually chosen for, in one short line. */
export const gradeNotes: Record<string, string> = {
  "0W-16": "Yeni nesil hibrit ve küçük hacimli benzinli motorlar; en ince yağlardan.",
  "0W-20": "Yeni nesil hibrit ve küçük hacimli benzinli motorlar; çok ince ve tasarruflu.",
  "0W-30": "Yeni nesil, uzun bakım aralıklı motorlar; soğukta çok rahat akar.",
  "0W-40": "Performanslı yeni nesil motorlar; soğukta rahat, sıcakta kalın kalır.",
  "5W-20": "Bazı yeni nesil benzinli motorlar; ince ve tasarruflu.",
  "5W-30": "Günümüz binek araçlarının çoğu; benzinli ve dizel motorlarda en yaygın kalınlık.",
  "5W-40": "Biraz daha kalın; turbo benzinli ve dizel motorlarda sık görülür.",
  "10W-30": "Orta yaşlı motorlar ve ılıman iklim.",
  "10W-40": "Eski tip ve yüksek kilometreli motorlar; yarı sentetik seçenekler yaygın.",
  "10W-60": "Yüksek performanslı ve yarış amaçlı motorlar.",
  "15W-40": "Eski motorlar ve ağır kullanım; ticari dizellerde yaygın.",
  "20W-50": "Çok eski motorlar ve sıcak iklim; en kalın yağlardan.",
};

/** The guide's choice cards: what the engine is like, in the customer's words; the grade is the answer, shown small. */
export const gradeTitles: Record<string, string> = {
  "0W-16": "Hibrit ya da çok küçük benzinli motor",
  "0W-20": "Hibrit ya da küçük hacimli yeni benzinli",
  "0W-30": "Yeni nesil, uzun bakım aralıklı motor",
  "0W-40": "Performanslı yeni nesil motor",
  "5W-20": "Bazı yeni nesil benzinli motorlar",
  "5W-30": "Günümüz binek araçlarının çoğu",
  "5W-40": "Turbo benzinli ya da dizel motor",
  "10W-30": "Orta yaşlı motor, ılıman iklim",
  "10W-40": "Eski tip ya da yüksek kilometreli motor",
  "10W-60": "Yüksek performans, yarış amaçlı",
  "15W-40": "Eski motor ya da ağır kullanım",
  "20W-50": "Çok eski motor, sıcak iklim",
};

/** "5W-30" → [5, 30], so grades sort thin to thick; a monograde ("SAE 30") sorts last. */
function gradeOrder(grade: string): [number, number] {
  const multi = /^(\d+)W-(\d+)$/.exec(grade);
  if (multi) return [Number(multi[1]), Number(multi[2])];
  return [100, Number(/\d+/.exec(grade)?.[0] ?? 999)];
}
export const compareGrades = (a: string, b: string) => { const x = gradeOrder(a), y = gradeOrder(b); return x[0] - y[0] || x[1] - y[1]; };

export type OilUsage = "low-saps" | "fuel-economy" | "classic" | "older" | "general";
/** The usage tabs, in the order they are offered. */
export const oilUsages: { key: OilUsage; label: string; note: string }[] = [
  { key: "low-saps", label: "Yeni nesil, partikül filtreli", note: "ACEA C sınıfı: DPF'li dizel ve GPF'li benzinli yeni motorlar için düşük küllü yağ." },
  { key: "fuel-economy", label: "Yakıt tasarruflu", note: "ACEA A5/B5, A7/B7: düşük sürtünmeli, yakıt tasarrufu odaklı yağ." },
  { key: "classic", label: "Klasik benzinli ve dizel", note: "ACEA A3/B3, A3/B4: partikül filtresi olmayan benzinli ve dizel motorlar." },
  { key: "older", label: "Eski tip, yüksek kilometre", note: "Kalın yağ: eski ve çok kilometre yapmış motorlarda tercih edilir." },
  { key: "general", label: "Genel", note: "Sınıfı ürün bilgisinde yazmıyor; ürün sayfasındaki onaylara bak." },
];

/** The usage a listing reads as, from its ACEA classes first and its grade second. */
export function oilUsage(acea: string[], grades: string[]): OilUsage {
  const classes = acea.map(value => value.toUpperCase());
  if (classes.some(value => /^C\d/.test(value))) return "low-saps";
  if (classes.some(value => /^(A5|B5|A7|B7)/.test(value))) return "fuel-economy";
  if (classes.some(value => /^(A3|B3|B4)/.test(value))) return "classic";
  if (grades.some(grade => gradeOrder(grade)[0] >= 10)) return "older";
  return "general";
}

/** The product line a listing belongs to: its brand and name without the pack size ("Edge 5W-30 C3 4 L" → "edge 5w-30 c3"). */
export function oilLineKey(brand: string, name: string) {
  const line = name.toLocaleLowerCase("tr").replace(/\(?\b\d+(?:[.,]\d+)?\s*(?:l|lt|litre|liter|lit)\b\.?\)?/g, " ").replace(/\s+/g, " ").trim();
  return `${brand.toLocaleLowerCase("tr")}|${line}`;
}

/** The line's display name: the shortest listing name with its pack size removed. */
export function oilLineName(names: string[]) {
  const stripped = names.map(name => name.replace(/\(?\b\d+(?:[.,]\d+)?\s*(?:L|Lt|LT|Litre|LİTRE|Liter|lt|l)\b\.?\)?/g, " ").replace(/\s+/g, " ").trim());
  return stripped.sort((a, b) => a.length - b.length)[0] ?? names[0];
}

/** "4,5 L" or "4–5 L" from a vehicle's capacity range; null without one. */
export function capacityText(min: number | null, max: number | null) {
  const fmt = (value: number) => value.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  if (min === null && max === null) return null;
  if (min !== null && max !== null && min !== max) return `${fmt(min)}–${fmt(max)} L`;
  return `${fmt((max ?? min) as number)} L`;
}
