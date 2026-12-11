import "server-only";
// Callers check the admin session.
import { db } from "@/lib/db";
import { assistantAccountRetentionDays } from "./assistant";

// The Parça Asistanı's daily usage for /yonetim/arama (#1904), read from ai_search_usage. Account rows hold only a
// hashed key, so users are counted, never named.

export type AssistantUsageDay = {
  /** Null for a day whose account rows the nightly prune has already deleted. */
  day: string; requests: number; users: number | null;
  answered: number; clarified: number; off_topic: number; no_match: number; limited: number; failed: number;
  input_tokens: number; output_tokens: number;
};

const today = "(now() AT TIME ZONE 'Europe/Istanbul')::date";

/** The last `days` days (today included), newest first: one row per day with a global row, and the period's distinct users. */
export async function loadAssistantUsage(days: number) {
  const [daily, users] = await Promise.all([
    db.query<AssistantUsageDay>(`
      SELECT to_char(g.day,'YYYY-MM-DD') AS day, g.requests, g.answered, g.clarified, g.off_topic, g.no_match, g.limited, g.failed,
        g.input_tokens::float8 AS input_tokens, g.output_tokens::float8 AS output_tokens,
        CASE WHEN g.day >= ${today} - $2::int THEN
          (SELECT count(*)::int FROM ai_search_usage a WHERE a.day=g.day AND a.key<>'global' AND a.requests>0) END AS users
      FROM ai_search_usage g WHERE g.key='global' AND g.day > ${today} - $1::int ORDER BY g.day DESC`, [days, assistantAccountRetentionDays]),
    db.query<{ users: number }>(`SELECT count(DISTINCT key)::int AS users FROM ai_search_usage
      WHERE key<>'global' AND requests>0 AND day > ${today} - $1::int`, [days]),
  ]);
  return { rows: daily.rows, users: users.rows[0].users };
}
