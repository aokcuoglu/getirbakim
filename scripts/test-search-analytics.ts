import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { after, before, test } from "node:test";
import pg from "pg";
import { isolatedSchema } from "./isolated-schema";
import { parseSearchQuery, setCustomSynonymGroups } from "../src/modules/search/query";

// Search statistics and admin synonyms (#822) in an isolated copy of the schema.
let schema: Awaited<ReturnType<typeof isolatedSchema>>;
let analytics: typeof import("../src/modules/search/analytics");
let custom: typeof import("../src/modules/search/custom-synonyms");
let epoch: typeof import("../src/modules/store/listing-epoch");
let closeDb: () => Promise<void>;
let adminId = "";

before(async () => {
  schema = await isolatedSchema("search_analytics_test");
  adminId = (await schema.pool.query<{ id: string }>("INSERT INTO accounts(name,email,password_hash,role,approved) VALUES('Test','admin@example.invalid','x','admin',true) RETURNING id::text")).rows[0].id;
  const [{ db }, a, c, e] = await Promise.all([import("../src/lib/db"), import("../src/modules/search/analytics"), import("../src/modules/search/custom-synonyms"), import("../src/modules/store/listing-epoch")]);
  analytics = a; custom = c; epoch = e;
  closeDb = () => db.end();
});
after(async () => { setCustomSynonymGroups([]); await closeDb?.(); await schema?.drop(); });

test("searches are counted per day, mode and normalized query; zero-result queries drop out once they find something", async () => {
  await analytics.recordSearch({ query: "Soğutma Sıvısı", mode: "all", total: 0 });
  await analytics.recordSearch({ query: "soğutma  sıvısı", mode: "all", total: 0 });
  await analytics.recordSearch({ query: "W712", mode: "code", total: 4 });
  await analytics.recordSearch({ query: "x", mode: "all", total: 0 });
  await analytics.recordSearch({ query: "fren balatsı", mode: "all", total: 12, correctedQuery: "fren balatası" });
  const zero = await analytics.loadSearchStats("zero", 30);
  assert.deepEqual(zero.map(row => [row.query, row.searches, row.zero_results]), [["sogutma sivisi", 2, 2]]);
  const top = await analytics.loadSearchStats("top", 30);
  assert.equal(top.length, 3, "a too-short query is not counted");
  assert.equal(top.find(row => row.query === "fren balatsi")?.corrected_query, "fren balatasi");
  await analytics.recordSearch({ query: "soğutma sıvısı", mode: "all", total: 9 });
  assert.equal((await analytics.loadSearchStats("zero", 30)).length, 0);
  assert.deepEqual(await analytics.loadSearchTotals(30), { searches: 5, zero_results: 2, queries: 3, result_searches: 3, clicked: 0 });
});

test("the latest first-page count of translated type names is kept per query (#989)", async () => {
  await analytics.recordSearch({ query: "kapı camı", mode: "all", total: 30, typeNameFirstPage: 3 });
  await analytics.recordSearch({ query: "bosch", mode: "all", total: 40 });
  const row = async (query: string) => (await analytics.loadSearchStats("top", 30)).find(stat => stat.query === query);
  assert.equal((await row("kapi cami"))?.type_name_first_page, 3);
  assert.equal((await row("bosch"))?.type_name_first_page, null);
  assert.equal((await row("w712"))?.type_name_first_page, null, "a row recorded without it");
  await analytics.recordSearch({ query: "kapı camı", mode: "all", total: 30, typeNameFirstPage: 0 });
  assert.equal((await row("kapi cami"))?.type_name_first_page, 0);
  assert.equal((await row("kapi cami"))?.searches, 2);
});

test("a product click is counted once per search that found something, on today's row or else yesterday's (#1866)", async () => {
  const clicked = async (query: string, mode: "all" | "code" = "all") => (await schema.pool.query<{ day: string; clicked_searches: number | null }>(
    "SELECT day::text, clicked_searches FROM search_query_stats WHERE mode = $1 AND query = $2 ORDER BY day DESC", [mode, query])).rows;
  await analytics.recordSearch({ query: "Zzc Fren Balatası", mode: "all", total: 5 });
  await analytics.recordSearch({ query: "zzc fren balatası", mode: "all", total: 0 });
  await analytics.recordSearch({ query: "zzc fren balatası", mode: "all", total: 5 });
  assert.equal(await analytics.recordSearchClick({ query: "ZZC  fren BALATASI", mode: "all" }), true, "normalised like the search");
  assert.equal(await analytics.recordSearchClick({ query: "zzc fren balatası", mode: "all" }), true);
  assert.equal(await analytics.recordSearchClick({ query: "zzc fren balatası", mode: "all" }), false, "never beyond the searches that found something");
  assert.deepEqual((await clicked("zzc fren balatasi")).map(row => row.clicked_searches), [2]);
  assert.equal(await analytics.recordSearchClick({ query: "zzc fren balatası", mode: "code" }), false, "another mode is another row");
  assert.equal(await analytics.recordSearchClick({ query: "zzc bilinmeyen", mode: "all" }), false, "a query never searched");
  assert.equal(await analytics.recordSearchClick({ query: "x", mode: "all" }), false, "a too-short query");
  await analytics.recordSearch({ query: "zzc sonucsuz", mode: "all", total: 0 });
  assert.equal(await analytics.recordSearchClick({ query: "zzc sonucsuz", mode: "all" }), false, "a search that found nothing");
  await schema.pool.query("INSERT INTO search_query_stats (day,mode,query,searches,last_total) VALUES (current_date,'all','zzc eski',3,7)");
  assert.equal(await analytics.recordSearchClick({ query: "zzc eski", mode: "all" }), false, "a row recorded before clicks were tracked");
  assert.deepEqual((await clicked("zzc eski")).map(row => row.clicked_searches), [null]);
  await schema.pool.query("INSERT INTO search_query_stats (day,mode,query,searches,last_total,clicked_searches) VALUES (current_date - 1,'all','zzc dun',2,4,0), (current_date - 2,'all','zzc dun',2,4,0)");
  assert.equal(await analytics.recordSearchClick({ query: "zzc dun", mode: "all" }), true, "a search opened before midnight");
  assert.deepEqual((await clicked("zzc dun")).map(row => row.clicked_searches), [1, 0]);
  await analytics.recordSearch({ query: "zzc dun", mode: "all", total: 4 });
  assert.equal(await analytics.recordSearchClick({ query: "zzc dun", mode: "all" }), true);
  assert.deepEqual((await clicked("zzc dun")).map(row => row.clicked_searches), [1, 1, 0], "today's row first");
  assert.equal(await analytics.recordSearchClick({ query: "zzc dun", mode: "all" }), false, "a full row of today does not spill into yesterday");
  assert.deepEqual((await clicked("zzc dun")).map(row => row.clicked_searches), [1, 1, 0]);
  // A search taken on without a click (#1873 redirect) counts as clicked, within the same cap.
  await analytics.recordSearch({ query: "zzc yonlenen", mode: "all", total: 5, engaged: true });
  await analytics.recordSearch({ query: "zzc yonlenen", mode: "all", total: 5, engaged: true });
  await analytics.recordSearch({ query: "zzc yonlenen", mode: "all", total: 0, engaged: true });
  assert.deepEqual((await clicked("zzc yonlenen")).map(row => row.clicked_searches), [2], "a zero-result search is not engaged");
  assert.equal(await analytics.recordSearchClick({ query: "zzc yonlenen", mode: "all" }), false);
  await analytics.recordSearch({ query: "zzc yonlenen", mode: "all", total: 5 });
  assert.deepEqual((await clicked("zzc yonlenen")).map(row => row.clicked_searches), [2], "a plain search adds no click");
  await analytics.recordSearch({ query: "zzc ilk sonucsuz", mode: "all", total: 0 });
  await analytics.recordSearch({ query: "zzc ilk sonucsuz", mode: "all", total: 3, engaged: true });
  assert.deepEqual((await clicked("zzc ilk sonucsuz")).map(row => row.clicked_searches), [1]);
  await analytics.recordSearch({ query: "zzc eski", mode: "all", total: 7, engaged: true });
  assert.deepEqual((await clicked("zzc eski")).map(row => row.clicked_searches), [null], "an untracked row stays untracked");
  // The zero-result rows would reach the AI suggestion test below.
  await schema.pool.query("DELETE FROM search_query_stats WHERE query LIKE 'zzc %'");
});

test("no-click searches list found-but-unopened queries, most unclicked first (#1866)", async () => {
  const rows = async () => (await analytics.loadNoClickSearches(30)).filter(row => row.query.startsWith("zzn "));
  for (let i = 0; i < 3; i += 1) await analytics.recordSearch({ query: "zzn hic", mode: "all", total: 8 });
  for (let i = 0; i < 4; i += 1) await analytics.recordSearch({ query: "zzn yarim", mode: "all", total: 6 });
  await analytics.recordSearchClick({ query: "zzn yarim", mode: "all" });
  await analytics.recordSearchClick({ query: "zzn yarim", mode: "all" });
  await analytics.recordSearch({ query: "zzn tam", mode: "all", total: 3 });
  await analytics.recordSearchClick({ query: "zzn tam", mode: "all" });
  await analytics.recordSearch({ query: "zzn artik sonucsuz", mode: "all", total: 5 });
  await analytics.recordSearch({ query: "zzn artik sonucsuz", mode: "all", total: 0 });
  await schema.pool.query("INSERT INTO search_query_stats (day,mode,query,searches,last_total) VALUES (current_date,'all','zzn izlenmeyen',9,7)");
  await analytics.recordSearch({ query: "ZZN-1", mode: "code", total: 2 });
  assert.deepEqual((await rows()).map(row => [row.query, row.mode, row.result_searches, row.clicked, row.unclicked, row.last_total]), [
    ["zzn hic", "all", 3, 0, 3, 8], ["zzn yarim", "all", 4, 2, 2, 6], ["zzn 1", "code", 1, 0, 1, 2],
  ], "fully clicked, now zero-result and untracked queries stay out");
  const totals = await analytics.loadSearchTotals(30);
  const all = (await schema.pool.query<{ result: number; clicked: number }>(
    "SELECT sum(searches - zero_results) FILTER (WHERE clicked_searches IS NOT NULL)::int AS result, sum(clicked_searches)::int AS clicked FROM search_query_stats")).rows[0];
  assert.deepEqual([totals.result_searches, totals.clicked], [all.result, all.clicked], "untracked rows stay out of the ratio");
  assert.ok(totals.result_searches < totals.searches - totals.zero_results);
  await schema.pool.query("DELETE FROM search_query_stats WHERE query LIKE 'zzn %'");
});

test("a click post is counted only from this site, with a valid body, and never from a crawler (#1866)", async () => {
  const { searchClickRequest } = await import("../src/modules/search/click-request");
  const base = { origin: "https://getirbakim.com", hosts: ["getirbakim.com"], siteOrigin: "https://getirbakim.com", userAgent: "Mozilla/5.0 (iPhone)", body: { q: " fren balatası ", mode: "all" } };
  assert.deepEqual(searchClickRequest(base), { status: 204, record: { q: "fren balatası", mode: "all" } });
  assert.deepEqual(searchClickRequest({ ...base, hosts: ["internal:3000"] }), { status: 204, record: { q: "fren balatası", mode: "all" } }, "the site origin behind a proxy");
  assert.deepEqual(searchClickRequest({ ...base, origin: "https://evil.example" }), { status: 403 });
  assert.deepEqual(searchClickRequest({ ...base, origin: null }), { status: 403 });
  assert.deepEqual(searchClickRequest({ ...base, origin: "not a url" }), { status: 403 });
  for (const body of [null, {}, { q: "  ", mode: "all" }, { q: "a".repeat(121), mode: "all" }, { q: "fren", mode: "vin" }, "fren"]) {
    assert.deepEqual(searchClickRequest({ ...base, body }), { status: 400 }, JSON.stringify(body));
  }
  assert.deepEqual(searchClickRequest({ ...base, userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)" }), { status: 204, record: null });
});

test("a request body is read up to its byte cap, whatever content-length says (#1866)", async () => {
  const { cappedText } = await import("../src/lib/capped-body");
  const post = (body: string) => new Request("http://localhost/api/search/click", { method: "POST", body, headers: { "content-length": "2" } });
  assert.equal(await cappedText(post('{"q":"fren","mode":"all"}'), 1024), '{"q":"fren","mode":"all"}');
  assert.equal(await cappedText(post("x".repeat(1025)), 1024), null);
  assert.equal(await cappedText(new Request("http://localhost/", { method: "POST" }), 1024), "");
});

test("the browser reports one click per shown search, and a search shown again does not re-arm (#1866)", async () => {
  const { createSearchClickTracker, searchClickKey } = await import("../src/modules/search/click-beacon");
  assert.equal(searchClickKey(" FREN Balatası ", "all"), "all|fren balatası");
  assert.equal(searchClickKey("IŞIK", "code"), "code|ışık", "Turkish case folding");
  const tracker = createSearchClickTracker();
  const key = searchClickKey("fren", "all");
  assert.equal(tracker.clicked(key), false, "nothing shown yet");
  tracker.opened("s1", key);
  assert.equal(tracker.clicked(key), true);
  assert.equal(tracker.clicked(key), false, "once per search");
  tracker.opened("s1", key);
  assert.equal(tracker.clicked(key), false, "back navigation shows the same search");
  tracker.opened("s2", key);
  assert.equal(tracker.clicked(searchClickKey("balata", "all")), false, "another query");
  assert.equal(tracker.clicked(key), true, "a new search of the same query");
  for (let i = 0; i < 250; i += 1) tracker.opened(`x${i}`, "all|x");
  tracker.opened("s1", key);
  assert.equal(tracker.clicked(key), true, "the oldest ids are forgotten past the cap");
});

test("a pair the parser already matches both ways is not worth a suggestion", async () => {
  const { alreadyEquivalent } = await import("../src/modules/search/synonym-suggestions");
  for (const [a, b] of [["traversi", "travers"], ["klips", "klipsi"], ["eksoz", "egzoz"], ["balatasi", "balata"]]) assert.ok(alreadyEquivalent(a, b), `${a}/${b}`);
  for (const [a, b] of [["zzqab", "zzqabcd"], ["kaportaa", "kaporta"]]) assert.ok(!alreadyEquivalent(a, b), `${a}/${b}`);
});

test("synonym input is normalized and deduplicated", () => {
  assert.deepEqual(analytics.parseSynonymInput("Antifriz, SOĞUTMA sıvısı;antifriz\n a, bir iki üç dört beş"), ["antifriz", "sogutma sivisi", "bir iki uc dort"]);
});

test("an admin group reaches the parser after the edit, and leaves it when deleted", async () => {
  const alternatives = () => parseSearchQuery("zzqfoo").terms[0].alternatives.map(a => a.value);
  await custom.ensureCustomSynonyms();
  assert.ok(!alternatives().includes("zzqbar"));
  await analytics.addCustomSynonymGroup(["zzqfoo", "zzqbar"], adminId);
  await epoch.invalidateListings();
  await custom.ensureCustomSynonyms();
  assert.ok(alternatives().includes("zzqbar"));
  const [group] = await analytics.loadCustomSynonyms();
  assert.equal(group.created_by_name, "Test");
  assert.equal(await analytics.deleteCustomSynonymGroup(group.id), true);
  await epoch.invalidateListings();
  await custom.ensureCustomSynonyms();
  assert.ok(!alternatives().includes("zzqbar"));
  // Built-in groups stay.
  assert.ok(parseSearchQuery("eksoz").terms[0].alternatives.some(a => a.value === "egzoz"));
});

test("a synonym load that times out keeps the last groups, is not retried within the hold, and loads after it (#1416)", async t => {
  const logged = t.mock.method(console, "error", () => {});
  const alternatives = () => parseSearchQuery("zzqlock").terms[0].alternatives.map(a => a.value);
  await custom.ensureCustomSynonyms();
  await analytics.addCustomSynonymGroup(["zzqlock", "zzqkept"], adminId);
  await epoch.invalidateListings();
  await custom.ensureCustomSynonyms();
  assert.ok(alternatives().includes("zzqkept"));
  const saved = { SUGGEST_STATEMENT_TIMEOUT_MS: process.env.SUGGEST_STATEMENT_TIMEOUT_MS, SEARCH_FAILURE_HOLD_MS: process.env.SEARCH_FAILURE_HOLD_MS, LISTING_STATEMENT_TIMEOUT_MS: process.env.LISTING_STATEMENT_TIMEOUT_MS };
  const sent = async (run: () => Promise<unknown>) => {
    const original = pg.Client.prototype.query;
    const texts: string[] = [];
    pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
      const config = args[0];
      texts.push(typeof config === "string" ? config : (config as { text?: string } | undefined)?.text ?? "");
      return (original as (...rest: unknown[]) => unknown).apply(this, args);
    } as typeof original;
    try { await run(); } finally { pg.Client.prototype.query = original; }
    return texts;
  };
  try {
    Object.assign(process.env, { SUGGEST_STATEMENT_TIMEOUT_MS: "200", SEARCH_FAILURE_HOLD_MS: "400" });
    const locker = await schema.pool.connect();
    try {
      await analytics.addCustomSynonymGroup(["zzqlock", "zzqnew"], adminId);
      await locker.query("BEGIN");
      await locker.query("LOCK TABLE search_synonyms IN ACCESS EXCLUSIVE MODE");
      await epoch.invalidateListings();
      const started = Date.now();
      await custom.ensureCustomSynonyms();
      assert.ok(Date.now() - started < 1_000, `${Date.now() - started} ms`);
      assert.ok(alternatives().includes("zzqkept") && !alternatives().includes("zzqnew"), "the last groups stay");
      assert.ok(logged.mock.calls.some(call => String(call.arguments[0]).startsWith("Custom synonyms: load failed")));
    } finally {
      await locker.query("ROLLBACK").catch(() => {});
      locker.release();
    }
    const texts = await sent(() => custom.ensureCustomSynonyms());
    assert.ok(!texts.some(text => text.includes("search_synonyms")), "no statement within the hold");
    assert.ok(!alternatives().includes("zzqnew"));
    await sleep(450);
    await custom.ensureCustomSynonyms();
    assert.ok(alternatives().includes("zzqnew"), "loaded after the hold");
    // Both limits off (the rollback): a plain statement, not statement_timeout = 1.
    Object.assign(process.env, { SUGGEST_STATEMENT_TIMEOUT_MS: "0", LISTING_STATEMENT_TIMEOUT_MS: "0" });
    await epoch.invalidateListings();
    const plain = await sent(() => custom.ensureCustomSynonyms());
    assert.ok(plain.some(text => text.includes("search_synonyms")), "the groups are loaded");
    assert.ok(!plain.some(text => text.includes("statement_timeout")), "no limit is set");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

// AI suggestions (#834) against a local stub of both providers: no request leaves the machine.
test("AI suggestions are grounded in the catalog, wait for approval and are never suggested twice", async () => {
  const { createServer } = await import("node:http");
  const requests: { path: string; body: string }[] = [];
  const answer = (body: string) => body.includes("pairs")
    ? { results: [{ a: "kaporta", b: "kaportaa", same: true, reason: "yazım hatası" }] }
    : { results: [{ query: "enjktor", spellings: ["Enjektör", "uydurmakelime parca"], reason: "yazım hatası" }] };
  const server = createServer((request, response) => {
    let body = ""; request.on("data", chunk => { body += chunk; });
    request.on("end", () => {
      requests.push({ path: request.url ?? "", body });
      const json = JSON.stringify(answer(body));
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(request.url?.endsWith("/chat/completions")
        ? { choices: [{ message: { content: json } }] }
        : { id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: json }],
          stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const env = { ...process.env };
  try {
    const insert = (name: string, count: number) => schema.pool.query(`INSERT INTO supplier_items(supplier,company,list_group,warehouse,code,product_data,price_data,stock_data,
      product_count,price_count,stock_count,presence,first_seen_at,last_seen_at,changed_at)
      SELECT 'basbug','test','G1','MRK',$1 || n,jsonb_build_object('uk','TEST','ac',$1::text),'{"nf":100}','{"stok":1}',1,1,1,'present',now(),now(),now()
      FROM generate_series(1,$2) n`, [name, count]);
    await insert("ENJEKTOR MEMESI", 3);
    await insert("KAPORTA SACI", 25);
    await insert("KAPORTAA SACI", 21);
    await schema.pool.query("SELECT refresh_search_vocabulary()");
    await analytics.recordSearch({ query: "enjktor", mode: "all", total: 0 });
    await analytics.recordSearch({ query: "ara 05321234567", mode: "all", total: 0 });
    const suggestions = await import("../src/modules/search/synonym-suggestions");
    assert.equal(suggestions.sendableQuery("ara 05321234567"), false);

    for (const provider of ["anthropic", "openai"] as const) {
      delete process.env.ANTHROPIC_API_KEY; delete process.env.OPENAI_API_KEY; delete process.env.SEARCH_SUGGESTION_MODEL;
      if (provider === "anthropic") Object.assign(process.env, { ANTHROPIC_API_KEY: "test-key", ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` });
      else Object.assign(process.env, { OPENAI_API_KEY: "test-key", OPENAI_BASE_URL: `http://127.0.0.1:${port}/v1` });
      await schema.pool.query("TRUNCATE search_synonym_suggestions, search_suggestion_checks");
      requests.length = 0;
      assert.deepEqual(await suggestions.suggestForZeroResults(), { sent: 1, added: 1 }, provider);
      assert.deepEqual(await suggestions.suggestForVocabulary(), { sent: 1, added: 1 }, provider);
      assert.ok(requests.every(r => r.path.endsWith(provider === "anthropic" ? "/v1/messages" : "/chat/completions")), provider);
      assert.ok(requests.every(r => !r.body.includes("05321234567")), "a phone-like query is never sent");
      const pending = await suggestions.loadPendingSuggestions();
      assert.deepEqual(pending.map(s => s.words).sort(), [["enjktor", "enjektor"], ["kaportaa", "kaporta"]], "the made-up spelling is dropped");
      assert.equal(pending.find(s => s.source === "zero_result")?.hits, 3);
      // Nothing is sent again: queries and pairs already asked are remembered.
      requests.length = 0;
      assert.deepEqual(await suggestions.suggestForZeroResults(), { sent: 0, added: 0 });
      assert.deepEqual(await suggestions.suggestForVocabulary(), { sent: 0, added: 0 });
      assert.equal(requests.length, 0);
    }

    const pending = await suggestions.loadPendingSuggestions();
    const typo = pending.find(s => s.source === "zero_result")!, pair = pending.find(s => s.source === "vocabulary")!;
    assert.equal(await suggestions.decideSuggestion(typo.id, true, adminId), true);
    assert.equal(await suggestions.decideSuggestion(typo.id, true, adminId), false, "a decided suggestion stays decided");
    assert.equal(await suggestions.decideSuggestion(pair.id, false, adminId), true);
    assert.ok(!parseSearchQuery("kaportaa").terms[0].alternatives.some(a => a.value === "kaporta"), "a rejected group stays out");
    assert.ok(parseSearchQuery("enjktor").terms[0].alternatives.some(a => a.value === "enjektor"), "an approved group reaches the parser");
    assert.equal(await suggestions.pendingSuggestionCount(), 0);
    // A rejected group is not suggested again even after its input is asked anew.
    await schema.pool.query("TRUNCATE search_suggestion_checks");
    assert.deepEqual(await suggestions.suggestForVocabulary(), { sent: 1, added: 0 });
  } finally {
    for (const key of ["ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "OPENAI_API_KEY", "OPENAI_BASE_URL"]) {
      if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
    }
    await new Promise(resolve => server.close(resolve));
  }
});
