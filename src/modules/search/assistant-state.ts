import type { HomeProductCardModel } from "@/modules/store/listing-card";

// What the assistant's server action returns and the form shows (#1868). No zod or server code: client components import this file.

export const assistantMessages = {
  clarify_part: "Hangi parçayı aradığını yazar mısın? Örnek: ön fren balatası.",
  clarify_vehicle: "Aracının marka, model ve motorunu yaz ya da garajından araç seç.",
  off_topic: "Yalnızca yedek parça aramalarında yardımcı olabiliyorum.",
  none: "Kataloğumuzda bu aramaya uyan ürün bulamadım. Parça adını ya da parça numarasını farklı yazarak dene.",
  limit: "Bugünlük soru hakkın doldu. Aramaya üstteki arama kutusundan devam edebilirsin.",
  busy: "Asistan şu anda yanıt veremiyor. Lütfen arama kutusunu kullan.",
} as const;
/** The refusal for a question sent without the per-question consent to transfer it abroad (#1877). */
export const consentRefusal = "Soruyu gönderebilmek için yurt dışına aktarıma açık rıza vermelisin.";
export type AssistantMessageKey = keyof typeof assistantMessages;

export type AssistantSection = { title: string; fitted: boolean; cards: HomeProductCardModel[]; allHref: string };
export type AssistantAnswer = { kind: "results"; sections: AssistantSection[] } | { kind: "message"; key: AssistantMessageKey };
export type AssistantState = { status: "idle" } | { status: "error"; message: string } | { status: "answer"; answer: AssistantAnswer };
export const initialAssistantState: AssistantState = { status: "idle" };

/** How a question that reached the budget ended (#1904): one counter per outcome on the day's global usage row. */
export type AssistantOutcome = "answered" | "clarified" | "off_topic" | "no_match" | "limited" | "failed";
const outcomes: Record<AssistantMessageKey, AssistantOutcome> = {
  clarify_part: "clarified", clarify_vehicle: "clarified", off_topic: "off_topic", none: "no_match", limit: "limited", busy: "failed",
};
export const assistantOutcome = (answer: AssistantAnswer): AssistantOutcome => answer.kind === "results" ? "answered" : outcomes[answer.key];
