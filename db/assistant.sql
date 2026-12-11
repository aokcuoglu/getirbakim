-- Parça Asistanı (#1868): daily usage counters for the AI part assistant (src/modules/search/assistant.server.ts).
-- key is 'global' or a hashed account key (attemptKey), never an id or e-mail; no question text is stored.
-- The nightly prune (src/modules/auth/prune-attempts.ts) deletes account rows after 35 days and the global row after 100 (#1904).
CREATE TABLE IF NOT EXISTS ai_search_usage (
 day date NOT NULL,
 key text NOT NULL CHECK (length(key) BETWEEN 1 AND 100),
 requests integer NOT NULL DEFAULT 0,
 input_tokens bigint NOT NULL DEFAULT 0,
 output_tokens bigint NOT NULL DEFAULT 0,
 PRIMARY KEY (day, key)
);
-- Outcome counts of the asked questions (#1904), on the global row only: answered with products, clarified, off topic,
-- no matching product, refused at a limit, failed. Rows recorded before the columns read 0. Added only when missing:
-- ADD COLUMN IF NOT EXISTS locks the table (ACCESS EXCLUSIVE) until setup commits even as a no-op.
DO $$
DECLARE
 col text;
BEGIN
 FOREACH col IN ARRAY ARRAY['answered','clarified','off_topic','no_match','limited','failed'] LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='ai_search_usage'::regclass AND attname=col AND NOT attisdropped) THEN
   EXECUTE format('ALTER TABLE ai_search_usage ADD COLUMN %I integer NOT NULL DEFAULT 0', col);
  END IF;
 END LOOP;
END $$;
