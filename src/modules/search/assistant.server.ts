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
import { assistantModel, assistantSystemPrompt, groundedPlan, planSchema } from "./assistant";
import type { AssistantAnswer, AssistantSection } from "./assistant-state";

// The grounded part assistant (#1868), server side: budgets, one structured-output call and the catalog retrieval.
// Question text is never logged or stored; only counts and the outcome.

const hourlyLimit = 20;
const accountDailyLimit = 60;
const globalDailyLimit = () => Number(process.env.AI_SEARCH_DAILY_LIMIT) || 500;
const cardsPerSearch = 6;

export type AssistantUsage = { input_tokens: number; output_tokens: number };

const bump = (key: string, limit: number) => db.query<{ requests: number }>(
  `INSERT INTO ai_search_usage AS u (day,key,requests) VALUES (current_date,$1,1)
   ON CONFLICT (day,key) DO UPDATE SET requests=u.requests+1 RETURNING requests`, [key]).then(({ rows }) => rows[0].requests <= limit);

/** Spends the shopper's hourly budget, then the daily counts (account, then everyone); false means the question is not asked. */
export async function reserveAssistantUse(accountId: string) {
  const key = attemptKey("ai-search", "account", accountId);
  if (!await withinBudgets([[key, hourlyLimit]])) return false;
  return await bump(key, accountDailyLimit) && await bump("global", globalDailyLimit());
}

/** The plan for a question: one call, schema-constrained output. Null when the model refused, was cut off or failed. */
export async function askPlan(question: string) {
  const client = new Anthropic({ timeout: 15_000, maxRetries: 1 });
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
  await db.query(`INSERT INTO ai_search_usage AS u (day,key,input_tokens,output_tokens) VALUES (current_date,'global',$1,$2)
    ON CONFLICT (day,key) DO UPDATE SET input_tokens=u.input_tokens+$1, output_tokens=u.output_tokens+$2`, [usage.input_tokens, usage.output_tokens]);
}

async function cardsFor(ids: string[], discountPercent: number) {
  const products = await withBestOffers(await storefrontRowsByIds(ids.slice(0, cardsPerSearch)));
  const images = await getCatalogProductImages(products);
  return products.map(product => homeCardModel({ product, image: images.get(product.id), discountPercent }));
}

export async function answerQuestion({ question, account, vehicle }: { question: string; account: Account; vehicle: GarageVehicle | null }): Promise<AssistantAnswer> {
  const { plan, usage } = await askPlan(question);
  await recordAssistantTokens(usage);
  if (!plan) return { kind: "message", key: "busy" };
  if (plan.intent !== "search") return { kind: "message", key: plan.intent };
  const discountPercent = account.role === "service" ? account.discount_percent : 0;
  const sections: AssistantSection[] = [];
  for (const search of plan.searches) {
    const raw = [search.part, search.vehicle].filter(Boolean).join(" ");
    const typeId = Number(vehicle?.vehicleId);
    const fitted = !search.code && plan.use_garage_vehicle && !search.vehicle && Number.isInteger(typeId) && typeId > 0;
    const ids = search.code ? await rankedSearchIds(search.code, "code")
      : fitted ? await rankedFittingSearchIds(search.part, "all", typeId)
      : await rankedSearchIds(raw, "all");
    if (!ids.length) continue;
    const cards = await cardsFor(ids, discountPercent);
    if (cards.length) sections.push({ title: search.code || raw, fitted, cards, allHref: searchPath(search.code ? { q: search.code, searchBy: "code" } : { q: raw }) });
  }
  console.info(`assistant: intent=${plan.intent} searches=${plan.searches.length} sections=${sections.length}`);
  return sections.length ? { kind: "results", sections } : { kind: "message", key: "none" };
}
