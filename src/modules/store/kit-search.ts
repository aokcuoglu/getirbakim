import { normalizeSearchText } from "@/modules/search/min-length";

// A search that asks for a maintenance kit ("clio 6 bakım seti", "3'lü filtre seti") shows the Bakım Robotu block above
// the product list (#1862). Pure: the header's type-ahead imports it too.

export type KitSearchIntent = { vehicleText: string; size: 3 | 4 | 5 | null };

const setWords = new Set(["set", "seti", "setleri", "paket", "paketi", "paketleri", "kit", "kiti"]);
const robotWords = new Set([...setWords, "robot", "robotu"]);
const maintenanceWords = new Set(["bakim", "bakimi"]);
const filterWords = new Set(["filtre", "filtresi", "filtreler", "filtreleri"]);
const sizeWords = new Set(["lu", "li"]);
const fusedSize = /^([345])(?:lu|li)$/;
const fuelWords = new Set(["dizel", "dizelli", "benzin", "benzinli", "lpg", "lpgli", "hibrit", "hybrid", "elektrikli"]);
const maxTokens = 8;

/** Length of the kit phrase starting at `index` ("bakım seti", "periyodik bakım [seti]", "filtre seti"), 0 when none. */
function phraseLength(tokens: string[], index: number) {
  const [first, second, third] = [tokens[index], tokens[index + 1], tokens[index + 2]];
  if (maintenanceWords.has(first) && second && robotWords.has(second)) return 2;
  if (first === "periyodik" && second && maintenanceWords.has(second)) return third && setWords.has(third) ? 3 : 2;
  if (filterWords.has(first) && second && setWords.has(second)) return 2;
  return 0;
}

/**
 * Whether a search asks for a maintenance kit: the phrase, the vehicle words around it and the package size ("3'lü").
 * A bare "bakım", "filtre" or another kit ("debriyaj seti") is no intent; neither is a code search.
 */
export function kitSearchIntent(raw: string, mode: "all" | "code" = "all"): KitSearchIntent | null {
  if (mode === "code") return null;
  const tokens = normalizeSearchText(raw.slice(0, 120)).split(" ").filter(Boolean);
  if (!tokens.length || tokens.length > maxTokens) return null;
  const start = tokens.findIndex((_, index) => phraseLength(tokens, index) > 0);
  if (start < 0) return null;
  const rest = [...tokens.slice(0, start), ...tokens.slice(start + phraseLength(tokens, start))];
  // The package size ("3'lü", "3lü") stands anywhere around the phrase.
  let size: KitSearchIntent["size"] = null;
  for (let index = 0; index < rest.length && !size; index++) {
    const fused = fusedSize.exec(rest[index]);
    if (fused) { size = Number(fused[1]) as 3 | 4 | 5; rest.splice(index, 1); }
    else if (/^[345]$/.test(rest[index]) && sizeWords.has(rest[index + 1] ?? "")) { size = Number(rest[index]) as 3 | 4 | 5; rest.splice(index, 2); }
  }
  // Fuel words name no vehicle ("dizel filtre seti"); they would match thousands of engines.
  const words = rest.filter(token => token !== "icin" && !fuelWords.has(token));
  return { vehicleText: words.some(token => /[a-z]/.test(token)) ? words.join(" ") : "", size };
}

/** The Bakım Robotu address that opens for this search: the vehicle words prefill its vehicle sheet, the size its package. */
export function kitSearchHref(intent: KitSearchIntent) {
  const query = new URLSearchParams();
  if (intent.vehicleText) query.set("arac", intent.vehicleText);
  if (intent.size) query.set("paket", String(intent.size));
  const text = query.toString();
  return text ? `/bakim-robotu?${text}` : "/bakim-robotu";
}
