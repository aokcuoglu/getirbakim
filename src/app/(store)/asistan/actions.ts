"use server";

import { z } from "zod";
import { currentAccount } from "@/modules/auth/session";
import { assistantEnabled, questionSchema, sendableQuestion } from "@/modules/search/assistant";
import { assistantMessages, assistantOutcome, consentRefusal, type AssistantAnswer, type AssistantState } from "@/modules/search/assistant-state";
import { answerQuestion, recordAssistantOutcome, reserveAssistantUse } from "@/modules/search/assistant.server";
import { currentVehicle } from "@/modules/store/garage";

// Explicit consent (KVKK m. 9/6-a) to send this one question abroad; asked per question and never stored.
const consentSchema = z.literal("on");

const refuse = (message: string): AssistantState => ({ status: "error", message });
const className = (error: unknown) => error instanceof Error ? error.constructor.name : "unknown";

/**
 * Answers one question of a signed-in shopper (#1868): checks, budgets, then the grounded answer. Question text is never
 * logged. A question that reaches the budget is counted by outcome (#1904); refusals before it are not.
 */
export async function askAssistant(_previous: AssistantState, formData: FormData): Promise<AssistantState> {
  if (!assistantEnabled()) return refuse(assistantMessages.busy);
  const account = await currentAccount();
  if (!account?.approved) return refuse("Giriş yapman gerekiyor.");
  const parsed = questionSchema.safeParse(formData.get("question"));
  if (!parsed.success) return refuse(parsed.error.issues[0].message);
  if (!sendableQuestion(parsed.data)) return refuse("Soruna telefon, e-posta gibi kişisel bilgi yazma.");
  if (!consentSchema.safeParse(formData.get("consent")).success) return refuse(consentRefusal);
  try {
    const answer: AssistantAnswer = await reserveAssistantUse(account.id)
      ? await answerQuestion({ question: parsed.data, account, vehicle: await currentVehicle() })
      : { kind: "message", key: "limit" };
    await recordAssistantOutcome(assistantOutcome(answer)).catch(error => console.error(`assistant outcome not recorded: ${className(error)}`));
    return { status: "answer", answer };
  } catch (error) {
    console.error(`assistant failed: ${className(error)}`);
    await recordAssistantOutcome("failed").catch(() => undefined);
    return { status: "answer", answer: { kind: "message", key: "busy" } };
  }
}
