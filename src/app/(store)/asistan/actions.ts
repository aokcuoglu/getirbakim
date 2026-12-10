"use server";

import { z } from "zod";
import { currentAccount } from "@/modules/auth/session";
import { assistantEnabled, questionSchema, sendableQuestion } from "@/modules/search/assistant";
import { assistantMessages, type AssistantState } from "@/modules/search/assistant-state";
import { answerQuestion, reserveAssistantUse } from "@/modules/search/assistant.server";
import { currentVehicle } from "@/modules/store/garage";

// Explicit consent (KVKK m. 9/6-a) to send this one question abroad; asked per question and never stored.
const consentSchema = z.literal("on");

const refuse = (message: string): AssistantState => ({ status: "error", message });

/** Answers one question of a signed-in shopper (#1868): checks, budgets, then the grounded answer. Question text is never logged. */
export async function askAssistant(_previous: AssistantState, formData: FormData): Promise<AssistantState> {
  if (!assistantEnabled()) return refuse(assistantMessages.busy);
  const account = await currentAccount();
  if (!account?.approved) return refuse("Giriş yapman gerekiyor.");
  const parsed = questionSchema.safeParse(formData.get("question"));
  if (!parsed.success) return refuse(parsed.error.issues[0].message);
  if (!sendableQuestion(parsed.data)) return refuse("Soruna telefon, e-posta gibi kişisel bilgi yazma.");
  if (!consentSchema.safeParse(formData.get("consent")).success) return refuse("Soruyu gönderebilmek için yurt dışına aktarıma açık rıza vermelisin.");
  try {
    if (!await reserveAssistantUse(account.id)) return { status: "answer", answer: { kind: "message", key: "limit" } };
    return { status: "answer", answer: await answerQuestion({ question: parsed.data, account, vehicle: await currentVehicle() }) };
  } catch (error) {
    console.error(`assistant failed: ${error instanceof Error ? error.constructor.name : "unknown"}`);
    return { status: "answer", answer: { kind: "message", key: "busy" } };
  }
}
