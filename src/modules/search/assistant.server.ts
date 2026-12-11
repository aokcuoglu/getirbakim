import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { db } from "@/lib/db";
import { attemptKey, withinBudgets } from "@/modules/auth/attempt-budget";
import { searchPath } from "@/modules/seo/paths";
import { getCatalogProductImages } from "@/modules/store/product-enrichment";
import { rankedFittingSearchIds, rankedSearchIds, storefrontRowsByIds, withBestOffers } from "@/modules/store/catalog";
import { homeCardModel } from "@/modules/store/listing-card";
import type { GarageVehicle } from "@/modules/store/garage";
import type { Account } from "@/modules/auth/session";
import { assistantDailyLimit, assistantModel, assistantSystemPrompt, groundedPlan, planSchema, sectionTitle } from "./assistant";
import type { AssistantAnswer, AssistantOutcome, AssistantSection } from "./assistant-state";

// The grounded part assistant (#1868), server side: budgets, one structured-output call and the catalog retrieval.
// Question text is never logged or stored; only counts and the outcome.

const hourlyLimit = 20;
const accountDailyLimit = 60;
const cardsPerSearch = 6;

export type AssistantUsage = { input_tokens: number; output_tokens: number };

const today = "(now() AT TIME ZONE 'Europe/Istanbul')::date";
const bump = (key: string, limit: number) => db.query<{ requests: number }>(
  `INSERT INTO ai_search_usage AS u (day,key,requests) VALUES (${today},$1,1)
   ON CONFLICT (day,key) DO UPDATE SET requests=u.requests+1 RETURNING requests`, [key]).then(({ rows }) => rows[0].requests <= limit);

/**
 * Spends the shopper's hourly budget, then the day's counts: the account's own first, so one account over its limit never
 * uses the shared count; a full shared count gives the question back to both, so the counts show questions asked
 * (#1904). False means the question is not asked.
 */
export async function reserveAssistantUse(accountId: string) {
  const key = attemptKey("ai-search", "account", accountId);
  if (!await withinBudgets([[key, hourlyLimit]]) || !await bump(key, accountDailyLimit)) return false;
  if (await bump("global", assistantDailyLimit())) return true;
  await db.query(`UPDATE ai_search_usage SET requests=requests-1 WHERE day=${today} AND key = ANY($1) AND requests>0`, [[key, "global"]]);
  return false;
}

/** The plan for a question: one call, schema-constrained output. Null when the model refused, was cut off or failed. */
export async function askPlan(question: string) {
  const client = new Anthropic({ timeout: 15_000, maxRetries: 0 });
  const response = await client.messages.parse({
    model: assistantModel(),
    max_tokens: 300,
    output_config: { format: zodOutputFormat(planSchema) },
    system: assistantSystemPrompt,
    messages: [{ role: "user", content: question }],
  });
  const usage: AssistantUsage = { input_tokens: response.usage.input_tokens, output_tokens: response.usage.output_tokens };
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens" || !response.parsed_output) return { plan: null, usage };
  return { plan: groundedPlan(response.parsed_output, question), usage };
}

export async function recordAssistantTokens(usage: AssistantUsage) {
  await db.query(`INSERT INTO ai_search_usage AS u (day,key,input_tokens,output_tokens) VALUES ((now() AT TIME ZONE 'Europe/Istanbul')::date,'global',$1,$2)
    ON CONFLICT (day,key) DO UPDATE SET input_tokens=u.input_tokens+$1, output_tokens=u.output_tokens+$2`, [usage.input_tokens, usage.output_tokens]);
}

// Column names come from this fixed map, never from input.
const outcomeColumns: Record<AssistantOutcome, string> = {
  answered: "answered", clarified: "clarified", off_topic: "off_topic", no_match: "no_match", limited: "limited", failed: "failed",
};

/** Counts how a question ended (#1904) on the day's global row. */
export async function recordAssistantOutcome(outcome: AssistantOutcome) {
  const column = outcomeColumns[outcome];
  await db.query(`INSERT INTO ai_search_usage AS u (day,key,${column}) VALUES (${today},'global',1)
    ON CONFLICT (day,key) DO UPDATE SET ${column}=u.${column}+1`);
}

async function cardsFor(ids: string[], discountPercent: number) {
  const products = await withBestOffers(await storefrontRowsByIds(ids.slice(0, cardsPerSearch)));
  const images = await getCatalogProductImages(products);
  return products.map(product => homeCardModel({ product, image: images.get(product.id), discountPercent }));
}

export async function answerQuestion({ question, account, vehicle }: { question: string; account: Account; vehicle: GarageVehicle | null }): Promise<AssistantAnswer> {
  const { plan, usage } = await askPlan(question);
  await recordAssistantTokens(usage).catch(error => console.error(`assistant usage not recorded: ${error instanceof Error ? error.constructor.name : "unknown"}`));
  if (!plan) return { kind: "message", key: "busy" };
  if (plan.intent !== "search") return { kind: "message", key: plan.intent };
  if (plan.use_garage_vehicle && !vehicle) return { kind: "message", key: "clarify_vehicle" };
  const discountPercent = account.role === "service" ? account.discount_percent : 0;
  const sections: AssistantSection[] = [];
  for (const [index, search] of plan.searches.entries()) {
    const raw = [search.part, search.vehicle].filter(Boolean).join(" ");
    const typeId = Number(vehicle?.vehicleId);
    const fitted = !search.code && plan.use_garage_vehicle && !search.vehicle && Number.isInteger(typeId) && typeId > 0;
    const ids = search.code ? await rankedSearchIds(search.code, "code")
      : fitted ? await rankedFittingSearchIds(search.part, "all", typeId)
      : await rankedSearchIds(raw, "all");
    if (!ids.length) continue;
    const cards = await cardsFor(ids, discountPercent);
    // The listing applies the garage vehicle itself, so the plain part search is the fitted section's "all results" too.
    if (cards.length) sections.push({ title: sectionTitle(search, question, index, fitted), fitted, cards, allHref: searchPath(search.code ? { q: search.code, searchBy: "code" } : { q: raw }) });
  }
  console.info(`assistant: intent=${plan.intent} searches=${plan.searches.length} sections=${sections.length}`);
  return sections.length ? { kind: "results", sections } : { kind: "message", key: "none" };
}
