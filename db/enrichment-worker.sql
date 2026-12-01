CREATE TABLE IF NOT EXISTS enrichment_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seed text NOT NULL,
 status text NOT NULL DEFAULT 'prepared' CHECK(status IN ('prepared','running','complete','blocked','stopped')),
 sample_size integer NOT NULL CHECK(sample_size>0),
 cache_hits integer NOT NULL DEFAULT 0, started_at timestamptz, finished_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
-- Product runs enrich supplier items; vehicle_oil runs read Trodo's engine-oil data per vehicle type (scripts/vehicle-oil-trodo.ts).
-- Only product runs are picked up by the product worker.
-- Added only when missing: ADD COLUMN IF NOT EXISTS locks the table (ACCESS EXCLUSIVE) until setup commits even as a no-op.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='enrichment_runs'::regclass AND attname='kind' AND NOT attisdropped) THEN
  ALTER TABLE enrichment_runs ADD COLUMN kind text NOT NULL DEFAULT 'products' CHECK(kind IN ('products','vehicle_oil'));
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS enrichment_run_items (
 run_id uuid NOT NULL REFERENCES enrichment_runs(id),
 supplier_item_id uuid NOT NULL REFERENCES supplier_items(id), ordinal integer NOT NULL,
 supplier_code text NOT NULL,supplier_brand text NOT NULL,oem text NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','collecting','complete','partial','review','not_found','failed','blocked')),
 stage text NOT NULL DEFAULT 'search', checkpoint jsonb NOT NULL DEFAULT '{}',
 lease_token uuid, lease_until timestamptz, attempts integer NOT NULL DEFAULT 0,
 last_error text, started_at timestamptz, finished_at timestamptz,
 PRIMARY KEY(run_id,supplier_item_id), UNIQUE(run_id,ordinal)
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='enrichment_run_items'::regclass AND c.relname='enrichment_run_items_queue_idx') THEN
  CREATE INDEX enrichment_run_items_queue_idx ON enrichment_run_items(run_id,status,ordinal);
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS enrichment_source_hosts (
 host text PRIMARY KEY CHECK(host IN ('www.trodo.com','picdn.trodo.com')),
 interval_ms integer NOT NULL DEFAULT 2500 CHECK(interval_ms>=2500),
 next_allowed_at timestamptz NOT NULL DEFAULT now(),
 blocked boolean NOT NULL DEFAULT false,last_error text
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='enrichment_source_hosts'::regclass AND attname='challenge_since' AND NOT attisdropped) THEN
  ALTER TABLE enrichment_source_hosts ADD COLUMN challenge_since timestamptz;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='enrichment_source_hosts'::regclass AND attname='challenges' AND NOT attisdropped) THEN
  ALTER TABLE enrichment_source_hosts ADD COLUMN challenges integer NOT NULL DEFAULT 0;
 END IF;
 -- Pacing that avoids a perfectly regular, round-the-clock rhythm: a random extra delay on each request and an
 -- optional nightly window (Europe/Istanbul hours, may cross midnight) in which nothing is requested.
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='enrichment_source_hosts'::regclass AND attname='jitter_ms' AND NOT attisdropped) THEN
  ALTER TABLE enrichment_source_hosts ADD COLUMN jitter_ms integer NOT NULL DEFAULT 0 CHECK(jitter_ms BETWEEN 0 AND 600000);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='enrichment_source_hosts'::regclass AND attname='quiet_start_hour' AND NOT attisdropped) THEN
  ALTER TABLE enrichment_source_hosts ADD COLUMN quiet_start_hour smallint CHECK(quiet_start_hour BETWEEN 0 AND 23);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='enrichment_source_hosts'::regclass AND attname='quiet_end_hour' AND NOT attisdropped) THEN
  ALTER TABLE enrichment_source_hosts ADD COLUMN quiet_end_hour smallint CHECK(quiet_end_hour BETWEEN 0 AND 23);
 END IF;
END $$;
INSERT INTO enrichment_source_hosts(host) VALUES('www.trodo.com'),('picdn.trodo.com') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS enrichment_source_cache (
 host text NOT NULL,path text NOT NULL,body jsonb NOT NULL,fetched_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,PRIMARY KEY(host,path)
);
CREATE TABLE IF NOT EXISTS enrichment_source_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL REFERENCES enrichment_runs(id),
 host text NOT NULL REFERENCES enrichment_source_hosts(host),path text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('json','image','logo','html')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','leased','complete','failed','blocked')),
 available_at timestamptz NOT NULL DEFAULT now(),lease_token uuid,lease_until timestamptz,
 attempts integer NOT NULL DEFAULT 0,last_error text,body jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,
 UNIQUE(run_id,host,path)
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='enrichment_source_requests'::regclass AND c.relname='enrichment_source_requests_queue_idx') THEN
  CREATE INDEX enrichment_source_requests_queue_idx ON enrichment_source_requests(host,status,available_at);
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS enrichment_request_events (
 id bigserial PRIMARY KEY,run_id uuid NOT NULL REFERENCES enrichment_runs(id),request_id uuid REFERENCES enrichment_source_requests(id),
 host text NOT NULL,path text NOT NULL,http_status integer,elapsed_ms integer NOT NULL DEFAULT 0,
 bytes integer NOT NULL DEFAULT 0,outcome text NOT NULL,retry_after_ms integer,created_at timestamptz NOT NULL DEFAULT now()
);
-- Statement triggers invalidate the in-memory matcher even for manual catalog writes.
CREATE TABLE IF NOT EXISTS vehicle_catalog_revision(id boolean PRIMARY KEY DEFAULT true CHECK(id),revision bigint NOT NULL DEFAULT 1);
INSERT INTO vehicle_catalog_revision(id) VALUES(true) ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION bump_vehicle_catalog_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN UPDATE vehicle_catalog_revision SET revision=revision+1 WHERE id=true; RETURN NULL; END $$;
-- Created only when missing: CREATE [OR REPLACE] TRIGGER locks the table against writers (SHARE ROW EXCLUSIVE) until setup
-- commits. A changed function body needs only its CREATE OR REPLACE FUNCTION; a changed trigger definition needs a
-- DROP TRIGGER in the same change. Looked up per table (tgrelid): a same-named trigger in another schema does not count.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='vehicle_brands'::regclass AND tgname='vehicle_brands_revision') THEN
  CREATE TRIGGER vehicle_brands_revision AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON vehicle_brands FOR EACH STATEMENT EXECUTE FUNCTION bump_vehicle_catalog_revision();
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='vehicle_models'::regclass AND tgname='vehicle_models_revision') THEN
  CREATE TRIGGER vehicle_models_revision AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON vehicle_models FOR EACH STATEMENT EXECUTE FUNCTION bump_vehicle_catalog_revision();
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='vehicle_types'::regclass AND tgname='vehicle_types_revision') THEN
  CREATE TRIGGER vehicle_types_revision AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON vehicle_types FOR EACH STATEMENT EXECUTE FUNCTION bump_vehicle_catalog_revision();
 END IF;
END $$;
-- One row per product a fallback source searched (otoparcasan.com, spareto.com); the admin page reads their progress
-- and each product's searched sources from it, since their checkpoints are local files. 'blocked' marks the product a
-- run stopped on. A NULL queue is a search imported from a checkpoint written before this table existed.
CREATE TABLE IF NOT EXISTS enrichment_source_attempts (
 id bigserial PRIMARY KEY, source text NOT NULL CHECK(source IN ('otoparcasan','spareto')),
 queue text CHECK(queue IN ('pending','not_found','review','partial','price_only')), supplier_item_id uuid NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('found','not_found','error','blocked')), attempted_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='enrichment_source_attempts'::regclass AND attname='queue' AND attnotnull) THEN
  ALTER TABLE enrichment_source_attempts ALTER COLUMN queue DROP NOT NULL;
 END IF;
END $$;
-- spareto re-collects its own partial products (queue 'partial'); 'price_only' marks a search of an unlinked Dinamik
-- price-list-only code (#1075, src/modules/enrichment/price-only-queue.ts).
-- Replaced only when the validated constraint's quoted values differ from this list: DROP + ADD locks the table
-- (ACCESS EXCLUSIVE, re-validating every row) until setup commits. The guard's ARRAY must match the CHECK exactly, so
-- any change to the list (add, remove, rename, reorder) edits both. Inline, not a helper: tests load single files.
DO $$ BEGIN
 IF ARRAY(SELECT r.m[1] FROM pg_constraint k, regexp_matches(pg_get_constraintdef(k.oid),'''([^'']*)''','g') WITH ORDINALITY r(m,i)
   WHERE k.conrelid='enrichment_source_attempts'::regclass AND k.conname='enrichment_source_attempts_queue_check' AND k.convalidated ORDER BY r.i)
  IS DISTINCT FROM ARRAY['pending','not_found','review','partial','price_only'] THEN
  ALTER TABLE enrichment_source_attempts DROP CONSTRAINT IF EXISTS enrichment_source_attempts_queue_check;
  ALTER TABLE enrichment_source_attempts ADD CONSTRAINT enrichment_source_attempts_queue_check CHECK(queue IN ('pending','not_found','review','partial','price_only'));
 END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='enrichment_source_attempts'::regclass AND c.relname='enrichment_source_attempts_recent_idx') THEN
  CREATE INDEX enrichment_source_attempts_recent_idx ON enrichment_source_attempts(source,attempted_at);
 END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='enrichment_source_attempts'::regclass AND c.relname='enrichment_source_attempts_item_idx') THEN
  CREATE INDEX enrichment_source_attempts_item_idx ON enrichment_source_attempts(supplier_item_id);
 END IF;
END $$;
-- Brands whose Dinamik price-list-only codes (no stock-list row, linked to no master product) spareto searches after
-- the storefront's pending products (#1075); `label` is supplier_item_brand()'s label (Dinamik's marka). Set with
-- `npm run enrichment:price-only -- enable|disable`; parts2world takes every brand's matched codes regardless.
CREATE TABLE IF NOT EXISTS enrichment_price_only_brands (
 label text PRIMARY KEY, note text, enabled_at timestamptz NOT NULL DEFAULT now()
);
-- Every Trodo search lists ~10 products, often exact parts of other pending items. They are kept by part number so a
-- later item opens its product page directly instead of spending its own rate-limited search (#376). The keys follow
-- partKey()/manufacturerBrandKey()/supplierPartKeys() in enrichment-contract.ts; the SQL functions only order batches,
-- identity is always re-checked in the worker.
CREATE TABLE IF NOT EXISTS enrichment_search_products (
 part_key text NOT NULL, entity_id text NOT NULL, brand_key text NOT NULL,
 product jsonb NOT NULL CHECK(jsonb_typeof(product)='object'), seen_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(part_key,entity_id)
);
-- Folds a name or code to the ASCII key normalize() in enrichment-contract.ts builds. These SQL keys match supplier
-- brands and codes at query time (createRun's listed lookup); before #1139 they dropped every non-ASCII letter
-- (LUBRİCO -> LUBRCO) and missed the TS-written keys. Diacritics are stripped
-- after NFD (LEMFÖRDER -> LEMFORDER, LUBRİCO -> LUBRICO), the letters toUpperCase() expands to ASCII (ß, ı, ſ, ŉ, ẚ,
-- the ﬀ-ﬆ ligatures) are spelled out first, and the ASCII-only C upper() keeps the key independent of the locale.
-- Each function names its argument once and has no FROM, so the planner inlines it into the caller: the per-call
-- SQL function overhead, not the Unicode steps, is what a key costs over the 638k pending codes of createRun.
CREATE OR REPLACE FUNCTION enrichment_key_fold(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT regexp_replace(upper(translate(regexp_replace(normalize(
  replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
   value,'ß','ss'),'ŉ','n'),'ẚ','a'),'ﬀ','ff'),'ﬁ','fi'),'ﬂ','fl'),'ﬃ','ffi'),'ﬄ','ffl'),'ﬅ','st'),'ﬆ','st'),NFD),
  '['||chr(768)||'-'||chr(879)||']','','g'),'ıſ','is') COLLATE "C"),'[^A-Z0-9]','','g') $$;
-- An all-digit key loses its leading zeros but keeps one digit, as partKey().
CREATE OR REPLACE FUNCTION enrichment_part_key(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT regexp_replace(enrichment_key_fold(value),'^0+(?=[0-9]+$)','') $$;
CREATE OR REPLACE FUNCTION enrichment_brand_key(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE k WHEN 'FEBI' THEN 'FEBIBILSTEIN' WHEN 'MANN' THEN 'MANNFILTER' WHEN 'HENGST' THEN 'HENGSTFILTER'
  WHEN 'SCHAEFFLERINA' THEN 'INA' WHEN 'SCHAEFFLERLUK' THEN 'LUK' WHEN 'SCHAEFFLERFAG' THEN 'FAG' WHEN 'AVACLEVERCHOICE' THEN 'AVA'
  WHEN 'BORGWARNERBERU' THEN 'BERU' WHEN 'VDOCONTINENTAL' THEN 'VDO' WHEN 'AMSOSRAM' THEN 'OSRAM' WHEN 'REINZ' THEN 'VICTORREINZ' ELSE k END
 FROM (SELECT enrichment_key_fold(value) AS k) s $$;
-- Part keys of a supplier code and of every word suffix of it, as supplierPartKeys() (#1117): a brand prefix may span
-- several words ("VICTOR REINZ 61-36960-00").
CREATE OR REPLACE FUNCTION enrichment_supplier_part_keys(code text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
 SELECT COALESCE(array_agg(DISTINCT k) FILTER(WHERE k<>''),'{}'::text[])
 FROM (SELECT enrichment_part_key(array_to_string(w[i:],' ')) AS k
  FROM (SELECT regexp_split_to_array(btrim(code),'[[:space:]]+') AS w) s,generate_subscripts(w,1) i) t $$;
-- Stored keys are written by manufacturerBrandKey() in TS; rows stored before an alias was added carry a stale one
-- (REINZ, AVACLEVERCHOICE seen locally). Every key is recomputed from the stored manufacturer, so alias changes and any
-- drift between the SQL and TS keys heal on the next setup (#1139), and touching only changed rows keeps re-runs
-- write-free. part_key is in the primary key and is left as written.
UPDATE enrichment_search_products SET brand_key=enrichment_brand_key(product->>'manufacturer')
 WHERE brand_key<>enrichment_brand_key(product->>'manufacturer');

-- parts2world.com (TecDoc, #382) has no part-number search: its article-info call needs the article id, the article link
-- id and a vehicle type the link belongs to. The ids come from the archive of the old v1 parts2world catalog crawl
-- (public.parts / part_vehicle_types), loaded by `parts2world-enrichment.ts index`. Keys follow manufacturerBrandKey()
-- and partKey() in enrichment-contract.ts; identity is re-checked on the live answer.
CREATE TABLE IF NOT EXISTS parts2world_articles (
 brand_key text NOT NULL, part_key text NOT NULL, brand text NOT NULL, part_number text NOT NULL,
 article_id bigint NOT NULL, link_id bigint NOT NULL, vehicle_type_id integer NOT NULL,
 PRIMARY KEY(brand_key,part_key)
);
-- Open enrichment jobs whose supplier brand/part names an archived article; rebuilt by `parts2world-enrichment.ts match`.
CREATE TABLE IF NOT EXISTS parts2world_job_articles (
 supplier_item_id uuid PRIMARY KEY, brand_key text NOT NULL, part_key text NOT NULL, matched_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(brand_key,part_key) REFERENCES parts2world_articles(brand_key,part_key) ON DELETE CASCADE
);
-- OE numbers of archived articles with vehicles (#394), loaded by `parts2world-enrichment.ts index-oems`: an original-part
-- row (OE-PSA, OE-OPEL…) is reached through an aftermarket article that lists its number. Keys are upper-case A–Z0–9.
CREATE TABLE IF NOT EXISTS parts2world_article_oems (oem_key text NOT NULL, link_id bigint NOT NULL, PRIMARY KEY(oem_key,link_id));
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='parts2world_articles'::regclass AND c.relname='parts2world_articles_link_idx') THEN
  CREATE INDEX parts2world_articles_link_idx ON parts2world_articles(link_id);
 END IF;
END $$;
-- The OE number a job was matched through; NULL for a brand/part match.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='parts2world_job_articles'::regclass AND attname='oem_reference' AND NOT attisdropped) THEN
  ALTER TABLE parts2world_job_articles ADD COLUMN oem_reference text;
 END IF;
END $$;
-- Whether the matched article is listed under a consumable leaf group (filters, wipers, oils, fluids; #1539): the
-- collect queue takes those first. Set by rebuildJobArticles from parts2world.article_categories.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='parts2world_job_articles'::regclass AND attname='consumable' AND NOT attisdropped) THEN
  ALTER TABLE parts2world_job_articles ADD COLUMN consumable boolean NOT NULL DEFAULT false;
 END IF;
END $$;
-- Replaced only when the validated constraint's quoted values differ from this list: DROP + ADD locks the table
-- (ACCESS EXCLUSIVE, re-validating every row) until setup commits. The guard's ARRAY must match the CHECK exactly, so
-- any change to the list (add, remove, rename, reorder) edits both. Inline, not a helper: tests load single files.
DO $$ BEGIN
 IF ARRAY(SELECT r.m[1] FROM pg_constraint k, regexp_matches(pg_get_constraintdef(k.oid),'''([^'']*)''','g') WITH ORDINALITY r(m,i)
   WHERE k.conrelid='enrichment_source_attempts'::regclass AND k.conname='enrichment_source_attempts_source_check' AND k.convalidated ORDER BY r.i)
  IS DISTINCT FROM ARRAY['otoparcasan','spareto','parts2world'] THEN
  ALTER TABLE enrichment_source_attempts DROP CONSTRAINT IF EXISTS enrichment_source_attempts_source_check;
  ALTER TABLE enrichment_source_attempts ADD CONSTRAINT enrichment_source_attempts_source_check CHECK(source IN ('otoparcasan','spareto','parts2world'));
 END IF;
END $$;
-- One row per fallback-source run over a fixed queue (#403); the admin page counts its progress from the source's
-- attempts since started_at. A run that ends without closing (process killed) is closed as stopped by the next one.
CREATE TABLE IF NOT EXISTS enrichment_source_runs (
 id bigserial PRIMARY KEY, source text NOT NULL, queue text NOT NULL, total integer NOT NULL CHECK(total>=0),
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 outcome text CHECK(outcome IN ('complete','blocked','stopped','failed'))
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='enrichment_source_runs'::regclass AND c.relname='enrichment_source_runs_latest_idx') THEN
  CREATE INDEX enrichment_source_runs_latest_idx ON enrichment_source_runs(source,started_at DESC);
 END IF;
END $$;
-- Latest outcome of a parts2world collect pass per supplier item and lane (PARTS2WORLD_CHECKPOINT=db, #1567): the headless
-- worker has no persistent checkpoint file. No package is stored; an item whose write failed (an import exception) stays unrecorded and is asked again;
-- only a job that is no longer open or a poorer partial is recorded as skipped.
CREATE TABLE IF NOT EXISTS parts2world_collect_state (
 supplier_item_id uuid NOT NULL, lane text NOT NULL, outcome text NOT NULL, status_code integer, error text, url text,
 attempted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(supplier_item_id,lane)
);
