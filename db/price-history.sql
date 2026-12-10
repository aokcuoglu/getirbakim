-- Daily lowest selling price of every priced catalog row (#1871), kept as change points.
-- item_id is commerce_catalog.id (a supplier item or a store product), without a foreign key: history outlives a row.
-- day is the Istanbul calendar day. A row says: on that day the lowest price was min_price_kurus (it includes the price
-- the item entered the day with), and the price last seen was last_price_kurus, which holds on the following days until
-- the item's next row. last_price_kurus NULL means "not priced from then on" (the row left the priced catalog).
-- Unchanged days store nothing: the run log proves which days were sampled (src/modules/store/price-history.ts,
-- scripts/record-price-history.ts). product_id is the product the offer belonged to when the row was written (NULL for
-- store products), so an offer later regrouped keeps its earlier history with the old product.
CREATE TABLE IF NOT EXISTS commerce_price_history (
 item_id uuid NOT NULL, day date NOT NULL,
 min_price_kurus integer NOT NULL CHECK (min_price_kurus > 0),
 last_price_kurus integer CHECK (last_price_kurus > 0),
 product_id uuid,
 PRIMARY KEY (item_id, day)
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='commerce_price_history'::regclass AND c.relname='commerce_price_history_product_idx') THEN
  CREATE INDEX commerce_price_history_product_idx ON commerce_price_history(product_id) WHERE product_id IS NOT NULL;
 END IF;
END $$;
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
