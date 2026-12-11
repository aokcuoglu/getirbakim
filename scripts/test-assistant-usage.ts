import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { isolatedSchema } from "./isolated-schema";

// The assistant usage tab of /yonetim/arama (#1904): daily counts from the global row, users from hashed account rows.
let schema: Awaited<ReturnType<typeof isolatedSchema>> | undefined;
let loadAssistantUsage: typeof import("../src/modules/search/assistant-usage").loadAssistantUsage;
let closeDb: (() => Promise<void>) | undefined;
const withDb = { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" };

before(async () => {
  if (!process.env.DATABASE_URL) return;
  schema = await isolatedSchema("assistant_usage_test");
  const [{ db }, module] = await Promise.all([import("../src/lib/db"), import("../src/modules/search/assistant-usage")]);
  ({ loadAssistantUsage } = module); closeDb = () => db.end();
});
after(async () => { await closeDb?.(); await schema?.drop(); });

const day = (ago: number) => `(now() AT TIME ZONE 'Europe/Istanbul')::date - ${ago}`;
const isoDay = async (ago: number) => (await schema!.pool.query<{ day: string }>(`SELECT to_char(${day(ago)},'YYYY-MM-DD') AS day`)).rows[0].day;

test("daily rows come from the global row; users are distinct hashed keys with a question", withDb, async () => {
  const pool = schema!.pool;
  await pool.query(`INSERT INTO ai_search_usage (day,key,requests,answered,clarified,off_topic,no_match,limited,failed,input_tokens,output_tokens) VALUES
    (${day(0)},'global',5,2,1,1,0,1,1,4500,900),
    (${day(6)},'global',3,0,0,0,3,0,0,2700,540),
    (${day(7)},'global',9,9,0,0,0,0,0,8100,1600)`);
  await pool.query(`INSERT INTO ai_search_usage (day,key,requests) VALUES
    (${day(0)},'acct-a',3),(${day(0)},'acct-b',2),(${day(0)},'acct-c',0),
    (${day(6)},'acct-a',3),
    (${day(2)},'acct-d',1),
    (${day(7)},'acct-e',9)`);

  const week = await loadAssistantUsage(7);
  assert.deepEqual(week.rows.map(row => row.day), [await isoDay(0), await isoDay(6)], "the period is the last 7 days, newest first; an account-only day is not listed");
  assert.deepEqual(week.rows[0], { day: await isoDay(0), requests: 5, answered: 2, clarified: 1, off_topic: 1, no_match: 0, limited: 1, failed: 1,
    input_tokens: 4500, output_tokens: 900, users: 2 });
  assert.equal(week.rows[1].users, 1);
  assert.equal(week.users, 3, "a, b and d: a counted once, c without a question and e outside the period are not");

  const month = await loadAssistantUsage(30);
  assert.equal(month.rows.length, 3);
  assert.equal(month.rows[2].users, 1);
  assert.equal(month.users, 4);
});

test("a day whose account rows are pruned shows no user count", withDb, async () => {
  const pool = schema!.pool;
  await pool.query("TRUNCATE ai_search_usage");
  await pool.query(`INSERT INTO ai_search_usage (day,key,requests) VALUES (${day(35)},'global',2),(${day(35)},'acct-a',2),(${day(36)},'global',4)`);
  const { rows } = await loadAssistantUsage(90);
  assert.deepEqual(rows.map(row => [row.day, row.users]), [[await isoDay(35), 1], [await isoDay(36), null]]);
});
