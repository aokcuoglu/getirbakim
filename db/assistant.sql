-- Parça Asistanı (#1868): daily usage counters for the AI part assistant (src/modules/search/assistant.server.ts).
-- key is 'global' or a hashed account key (attemptKey), never an id or e-mail; no question text is stored.
-- Rows older than 35 days are deleted by the nightly prune (src/modules/auth/prune-attempts.ts).
CREATE TABLE IF NOT EXISTS ai_search_usage (
 day date NOT NULL,
 key text NOT NULL CHECK (length(key) BETWEEN 1 AND 100),
 requests integer NOT NULL DEFAULT 0,
 input_tokens bigint NOT NULL DEFAULT 0,
 output_tokens bigint NOT NULL DEFAULT 0,
 PRIMARY KEY (day, key)
);
