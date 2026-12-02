-- parts2world catalog clone (#1507): a light local copy of the site's TecDoc catalog (vehicle -> leaf spare group ->
-- article list), kept in its own schema. Owned by AWS from #1569 (the crawl clone is imported there; until then the tables are empty, or there is no schema when the
-- database role may not create one: the block then skips with a notice). No foreign keys to public tables, so the isolated test
-- schemas (search_path) can apply this file too. One DO block, one advisory lock: parallel test runs race on pg_type.
-- Not stored: applicability, compabilityParts, partInfo, documents, image binaries.
DO $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('parts2world-catalog-ddl',0));
 IF to_regnamespace('parts2world') IS NULL THEN
  IF NOT has_database_privilege(current_database(),'CREATE') THEN
   RAISE NOTICE 'parts2world catalog schema skipped: no CREATE privilege on the database';
   RETURN;
  END IF;
  CREATE SCHEMA parts2world;
 END IF;

 -- TecDoc spare-group tree; name_tr is seeded from the v1 archive (data/parts2world-categories-tr.tsv).
 CREATE TABLE IF NOT EXISTS parts2world.categories (
  id integer PRIMARY KEY, parent_id integer, name text NOT NULL, name_tr text, has_childs boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
 );

 -- One row per vehicle type: where the crawl is (leaf groups of spare-groups/{carId}/, cursor into them).
 CREATE TABLE IF NOT EXISTS parts2world.vehicle_crawl (
  vehicle_type_id integer PRIMARY KEY, phase text NOT NULL CHECK (phase IN ('A','B')), rank integer NOT NULL,
  fitments integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','partial','empty')),
  lane text, leaf_group_ids integer[], cursor integer NOT NULL DEFAULT 0, failed_group_ids integer[] NOT NULL DEFAULT '{}',
  requests integer NOT NULL DEFAULT 0, articles_seen integer NOT NULL DEFAULT 0, articles_new integer NOT NULL DEFAULT 0,
  last_error text, started_at timestamptz, finished_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
  group_attempts integer NOT NULL DEFAULT 0, consumable_count integer, consumables_done_at timestamptz,
  consumable_retries integer NOT NULL DEFAULT 0, consumables_retried_at timestamptz
 );

 -- One row per TecDoc articleId (articleLinkId differs per vehicle: the cause of the v1 duplicates).
 CREATE TABLE IF NOT EXISTS parts2world.articles (
  article_id bigint PRIMARY KEY, first_link_id bigint NOT NULL, first_car_id integer NOT NULL, first_group_id integer NOT NULL,
  brand text NOT NULL, brand_id integer, part_number text NOT NULL, brand_key text NOT NULL, part_key text NOT NULL,
  spare_info text, spare_info_id integer, properties jsonb,
  eans text[] NOT NULL DEFAULT '{}', oe_numbers jsonb, oe_keys text[] NOT NULL DEFAULT '{}', image_urls text[] NOT NULL DEFAULT '{}',
  first_seen_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now()
 ) WITH (fillfactor=90);

 -- Our supplier item against an article: how it matched, and whether it was fed to the collect queue.
 CREATE TABLE IF NOT EXISTS parts2world.article_matches (
  supplier_item_id uuid NOT NULL, article_id bigint NOT NULL REFERENCES parts2world.articles(article_id) ON DELETE CASCADE,
  basis text NOT NULL CHECK (basis IN ('part_number','oe','ean')), reference text, queued boolean NOT NULL,
  matched_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (supplier_item_id,article_id,basis)
 );

 -- Every leaf category an article is listed under (#1517); first_group_id stays the first one. Filled by the crawl from
 -- the same article lists; the one-time backfill takes first_group_id of the articles crawled before this table.
 IF to_regclass('parts2world.article_categories') IS NULL THEN
  CREATE TABLE parts2world.article_categories (
   article_id bigint NOT NULL REFERENCES parts2world.articles(article_id) ON DELETE CASCADE, category_id integer NOT NULL,
   PRIMARY KEY (article_id,category_id)
  );
  CREATE INDEX article_categories_category_idx ON parts2world.article_categories(category_id);
  INSERT INTO parts2world.article_categories(article_id,category_id) SELECT article_id,first_group_id FROM parts2world.articles ON CONFLICT DO NOTHING;
 END IF;

 -- Leaf categories of a vehicle type as spare-groups/{carId}/ lists them (#1517); parents come from categories. Kept apart
 -- from vehicle_crawl.leaf_group_ids, which --retry-failed narrows to the failed groups. Backfilled once from that list.
 IF to_regclass('parts2world.vehicle_categories') IS NULL THEN
  CREATE TABLE parts2world.vehicle_categories (
   vehicle_type_id integer NOT NULL, category_id integer NOT NULL, PRIMARY KEY (vehicle_type_id,category_id)
  );
  CREATE INDEX vehicle_categories_category_idx ON parts2world.vehicle_categories(category_id);
  INSERT INTO parts2world.vehicle_categories(vehicle_type_id,category_id)
   SELECT DISTINCT vehicle_type_id,unnest(leaf_group_ids) FROM parts2world.vehicle_crawl WHERE leaf_group_ids IS NOT NULL ON CONFLICT DO NOTHING;
 END IF;

 CREATE TABLE IF NOT EXISTS parts2world.crawl_runs (
  id bigserial PRIMARY KEY, lane text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  outcome text CHECK (outcome IN ('complete','blocked','outage','stopped','failed')),
  requests integer NOT NULL DEFAULT 0, vehicles_done integer NOT NULL DEFAULT 0, articles_new integer NOT NULL DEFAULT 0, detail text
 );

 -- One row per export the AWS importer merged (#1569, src/modules/enrichment/parts2world-crawl-transfer.ts): gap detection
 -- and idempotency. Never exported; the VPS database has the table but no rows.
 CREATE TABLE IF NOT EXISTS parts2world.crawl_imports (
  export_id text PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('full','incremental')), since timestamptz,
  snapshot_at timestamptz NOT NULL, imported_at timestamptz NOT NULL DEFAULT now(), counts jsonb NOT NULL
 );

 -- Failed spare-groups requests of a vehicle (parked as partial after 3).
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='parts2world.vehicle_crawl'::regclass AND attname='group_attempts' AND NOT attisdropped) THEN
  ALTER TABLE parts2world.vehicle_crawl ADD COLUMN group_attempts integer NOT NULL DEFAULT 0;
 END IF;
 -- Consumables-first crawl (#1539): consumable_count is the length of the consumable prefix of leaf_group_ids (NULL: a
 -- list stored before, in plain ascending order); consumables_done_at marks a vehicle whose consumable pass is over.
 -- New vehicle_crawl/crawl_runs columns go into VEHICLE_CRAWL_COLUMNS/CRAWL_RUNS_COLUMNS in src/modules/enrichment/parts2world-crawl-transfer.ts
 -- (the exporter and the AWS importer) and into the sync.sh column lists that its replan step uses.
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='parts2world.vehicle_crawl'::regclass AND attname='consumables_done_at' AND NOT attisdropped) THEN
  ALTER TABLE parts2world.vehicle_crawl ADD COLUMN consumable_count integer, ADD COLUMN consumables_done_at timestamptz;
 END IF;
 -- Consumable retry sweep (#1541): consumable_retries counts sweep attempts (capped), consumables_retried_at is the backoff
 -- clock and the cross-lane lease. Both columns are in VEHICLE_CRAWL_COLUMNS (parts2world-crawl-transfer.ts) and vehicle_crawl_cols of
 -- infra/p2w-crawl/sync.sh: apply this on the VPS schema first, then on the AWS database, before the next import.
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='parts2world.vehicle_crawl'::regclass AND attname='consumables_retried_at' AND NOT attisdropped) THEN
  ALTER TABLE parts2world.vehicle_crawl ADD COLUMN consumable_retries integer NOT NULL DEFAULT 0, ADD COLUMN consumables_retried_at timestamptz;
 END IF;
 -- Vehicles finished before the consumables-first pass (#1539) count as consumables-done; a no-op on re-run.
 UPDATE parts2world.vehicle_crawl SET consumables_done_at=COALESCE(finished_at,updated_at)
  WHERE consumables_done_at IS NULL AND (status IN ('done','empty') OR (status='partial' AND leaf_group_ids IS NOT NULL));
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='parts2world.vehicle_crawl'::regclass AND c.relname='vehicle_crawl_queue_idx') THEN
  CREATE INDEX vehicle_crawl_queue_idx ON parts2world.vehicle_crawl(status,phase,rank);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='parts2world.articles'::regclass AND c.relname='articles_key_idx') THEN
  CREATE INDEX articles_key_idx ON parts2world.articles(brand_key,part_key);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='parts2world.articles'::regclass AND c.relname='articles_oe_idx') THEN
  CREATE INDEX articles_oe_idx ON parts2world.articles USING gin(oe_keys);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='parts2world.articles'::regclass AND c.relname='articles_ean_idx') THEN
  CREATE INDEX articles_ean_idx ON parts2world.articles USING gin(eans);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='parts2world.article_matches'::regclass AND c.relname='article_matches_article_idx') THEN
  CREATE INDEX article_matches_article_idx ON parts2world.article_matches(article_id);
 END IF;
END $$;
