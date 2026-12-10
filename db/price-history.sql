-- Daily lowest selling price of every priced catalog row (#1871), kept as change points.
-- item_id is commerce_catalog.id (a supplier item or a store product), without a foreign key: history outlives a row.
-- day is the Istanbul calendar day. A row means "from this day on, the day's lowest price was min_price_kurus, until
-- the item's next row"; the same day's price is the lowest of every sample taken that day. A NULL price means "not
-- priced from this day" (the row left the priced catalog). Unchanged days store nothing: the run log proves which days
-- were sampled (src/modules/store/price-history.ts, scripts/record-price-history.ts).
CREATE TABLE IF NOT EXISTS commerce_price_history (
 item_id uuid NOT NULL, day date NOT NULL, min_price_kurus integer CHECK (min_price_kurus > 0),
 PRIMARY KEY (item_id, day)
);
CREATE TABLE IF NOT EXISTS commerce_price_history_runs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, day date NOT NULL,
 started_at timestamptz NOT NULL, finished_at timestamptz NOT NULL,
 priced integer NOT NULL, written integer NOT NULL, closed integer NOT NULL, pruned integer
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='commerce_price_history_runs'::regclass AND c.relname='commerce_price_history_runs_day_idx') THEN
  CREATE INDEX commerce_price_history_runs_day_idx ON commerce_price_history_runs(day);
 END IF;
END $$;
