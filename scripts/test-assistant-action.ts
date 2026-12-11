import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, before, mock, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";

// The assistant's server action (#1868) with the session mocked: every refusal happens before any upstream request.
let account: { id: string; name: string; email: string; role: "customer"; approved: boolean; discount_percent: number } | null = null;
mock.module("next/headers", { namedExports: { cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() } });
mock.module("../src/modules/auth/session.ts", { namedExports: { currentAccount: async () => account } });

let server: Server;
let schema: Awaited<ReturnType<typeof isolatedSchema>> | undefined;
let closeDb: (() => Promise<void>) | undefined;
let askAssistant: typeof import("../src/app/(store)/asistan/actions").askAssistant;
const requests: string[] = [];
const env = { ...process.env };
const form = (question: string, consent = true) => { const data = new FormData(); data.set("question", question); if (consent) data.set("consent", "on"); return data; };
const accountId = "6f1c2d3e-0000-4000-8000-000000000007";
const idle = { status: "idle" } as const;
const globalRow = async () => (await schema!.pool.query<{ requests: number; limited: number; failed: number }>(
  "SELECT requests,limited,failed FROM ai_search_usage WHERE key='global'")).rows[0];
const signedIn = () => { account = { id: accountId, name: "Test", email: "a@example.invalid", role: "customer", approved: true, discount_percent: 0 }; };

before(async () => {
  server = createServer((request, response) => { request.resume(); request.on("end", () => { requests.push(request.url ?? ""); response.statusCode = 500; response.end("{}"); }); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  Object.assign(process.env, { AI_SEARCH: "1", ANTHROPIC_API_KEY: "test-key", ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` });
  if (process.env.DATABASE_URL) {
    schema = await isolatedSchema("assistant_action_test");
    const { db } = await import("../src/lib/db");
    closeDb = () => db.end();
  }
  ({ askAssistant } = await import("../src/app/(store)/asistan/actions"));
});
after(async () => {
  for (const key of ["AI_SEARCH", "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "AI_SEARCH_DAILY_LIMIT"]) { if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key]; }
  await closeDb?.(); await schema?.drop(); server.close();
});

test("flag off, signed out, a bad or personal question: no upstream request", async () => {
  signedIn();
  process.env.AI_SEARCH = "";
  assert.equal((await askAssistant(idle, form("ön fren balatası"))).status, "error");
  process.env.AI_SEARCH = "1";
  account = null;
  assert.deepEqual(await askAssistant(idle, form("ön fren balatası")), { status: "error", message: "Giriş yapman gerekiyor." });
  signedIn();
  assert.equal((await askAssistant(idle, form("abc"))).status, "error");
  assert.deepEqual(await askAssistant(idle, form("beni 05321234567 numarasından ara")), { status: "error", message: "Soruna telefon, e-posta gibi kişisel bilgi yazma." });
  assert.equal(requests.length, 0);
});

test("any consent value but the ticked checkbox's \"on\" is refused with no upstream request", async () => {
  signedIn();
  const refusal = { status: "error", message: "Soruyu gönderebilmek için yurt dışına aktarıma açık rıza vermelisin." };
  for (const value of ["off", "true", "", "ON", undefined]) {
    const data = form("ön fren balatası", false);
    if (value !== undefined) data.set("consent", value);
    assert.deepEqual(await askAssistant(idle, data), refusal, `consent=${String(value)}`);
  }
  assert.equal(requests.length, 0);
});

test("without the consent checkbox the question is refused before the budget and any upstream request", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, async () => {
  signedIn();
  await schema!.pool.query("TRUNCATE ai_search_usage, service_application_attempts");
  assert.deepEqual(await askAssistant(idle, form("ön fren balatası", false)), { status: "error", message: "Soruyu gönderebilmek için yurt dışına aktarıma açık rıza vermelisin." });
  assert.equal(requests.length, 0);
  assert.equal((await schema!.pool.query("SELECT 1 FROM ai_search_usage")).rowCount, 0, "a refused question spends no budget");
});

test("a full hourly budget answers with the limit message without a request", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, async () => {
  signedIn();
  await schema!.pool.query("TRUNCATE ai_search_usage, service_application_attempts");
  const { attemptKey } = await import("../src/modules/auth/attempt-budget");
  await schema!.pool.query("INSERT INTO service_application_attempts (key,attempts) VALUES ($1,20)", [attemptKey("ai-search", "account", accountId)]);
  assert.deepEqual(await askAssistant(idle, form("ön fren balatası")), { status: "answer", answer: { kind: "message", key: "limit" } });
  assert.equal(requests.length, 0);
  assert.deepEqual(await globalRow(), { requests: 0, limited: 1, failed: 0 }, "the refusal is counted as limited (#1904)");
});

test("an upstream failure answers busy and keeps the page working", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, async () => {
  signedIn();
  await schema!.pool.query("TRUNCATE ai_search_usage, service_application_attempts");
  const logged = mock.method(console, "error", () => undefined);
  mock.method(console, "info", () => undefined);
  assert.deepEqual(await askAssistant(idle, form("ön fren balatası")), { status: "answer", answer: { kind: "message", key: "busy" } });
  assert.equal(requests.length, 1, "maxRetries 0: one request");
  assert.ok(logged.mock.calls.every(call => !String(call.arguments[0]).includes("fren")), "the question is never logged");
  assert.deepEqual(await globalRow(), { requests: 1, limited: 0, failed: 1 }, "the failure is counted (#1904)");
});

test("a full site-wide day answers limit, gives the question back to both counts and counts it as limited (#1904)", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, async () => {
  signedIn();
  await schema!.pool.query("TRUNCATE ai_search_usage, service_application_attempts");
  mock.method(console, "error", () => undefined);
  mock.method(console, "info", () => undefined);
  process.env.AI_SEARCH_DAILY_LIMIT = "1";
  const sent = requests.length;
  assert.deepEqual(await askAssistant(idle, form("ön fren balatası")), { status: "answer", answer: { kind: "message", key: "busy" } });
  assert.deepEqual(await askAssistant(idle, form("arka fren balatası")), { status: "answer", answer: { kind: "message", key: "limit" } });
  delete process.env.AI_SEARCH_DAILY_LIMIT;
  assert.equal(requests.length, sent + 1, "the refused question never reaches the model");
  assert.deepEqual(await globalRow(), { requests: 1, limited: 1, failed: 1 });
  const { attemptKey } = await import("../src/modules/auth/attempt-budget");
  const own = await schema!.pool.query<{ requests: number }>("SELECT requests FROM ai_search_usage WHERE key=$1", [attemptKey("ai-search", "account", accountId)]);
  assert.equal(own.rows[0].requests, 1, "the account's refused question is given back");
});
