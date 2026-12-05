-- Cross-supplier product matching (Başbuğ, Dinamik, SETA, manual xlsx lists) and the master catalog (products) built from it.
-- Identity of a physical product = (canonical brand, part number). Codes are "BRAND-PREFIX PART-NO" in Başbuğ and
-- Dinamik with supplier-specific prefixes (SCH = SACHS), so the prefix is dropped and the brand comes from the
-- brand field instead. Başbuğ original parts (OE-*), SETA and manual list codes carry no prefix.
-- Advisory lock key for a lock slot, per schema (#792, #829). Slots: 5 matcher / state sync, 6 admin regrouping, 7 brand
-- decisions. public keeps the slot itself, so production keys stay as they are; any other schema is an isolated test
-- copy and gets its own negative key, so tests never queue behind the dev server's matcher, regrouping or brand work.
-- The default is evaluated at the call site; NULL (no schema on the path) means public.
CREATE OR REPLACE FUNCTION schema_lock_key(slot integer, namespace name DEFAULT current_schema()) RETURNS integer
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT CASE WHEN COALESCE(namespace,'public')='public' THEN slot ELSE -1-(hashtext(namespace||':'||slot::text) & 2147483647) END
$$;
CREATE OR REPLACE FUNCTION supplier_item_brand(supplier text, product_data jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT CASE supplier WHEN 'dinamik' THEN product_data->>'marka' ELSE product_data->>'uk' END
$$;
CREATE OR REPLACE FUNCTION supplier_item_name(supplier text, product_data jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT NULLIF(CASE supplier WHEN 'dinamik' THEN product_data->>'stokAdi' ELSE product_data->>'ac' END,'')
$$;
CREATE OR REPLACE FUNCTION supplier_item_part_number(supplier text, code text, product_data jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT regexp_replace(upper(CASE WHEN supplier IN ('seta','manual') OR (supplier='basbug' AND product_data->>'uk' LIKE 'OE-%') THEN code
  ELSE regexp_replace(code,'^\S+\s+','') END),'[^A-Z0-9]','','g')
$$;
-- OEM numbers a supplier states for its item. Başbuğ's `oe` may list several separated by , ; or /; spaces belong to
-- the number itself (Ford: "6C11 2282 EB"). Fragments shorter than 5 characters ("/SET") are noise.
CREATE OR REPLACE FUNCTION supplier_item_oem_numbers(supplier text, product_data jsonb) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT COALESCE(array_agg(DISTINCT n ORDER BY n) FILTER (WHERE length(n)>=5),'{}') FROM (
  SELECT regexp_replace(upper(v),'[^A-Z0-9]','','g') AS n FROM (
   SELECT jsonb_array_elements_text(product_data->'oems') WHERE supplier='seta' AND jsonb_typeof(product_data->'oems')='array'
   UNION ALL SELECT regexp_split_to_table(product_data->>'oe','[,;/]+') WHERE supplier='basbug'
  ) s(v)) x
$$;
-- GTIN-8/12/13/14 with a valid check digit. Dinamik's barcode fields also hold its own stock codes and OEM numbers.
CREATE OR REPLACE FUNCTION gtin_valid(code text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT code ~ '^([0-9]{8}|[0-9]{12,14})$' AND code !~ '^0+$' AND (10-(
  SELECT sum(substr(lpad(code,14,'0'),i,1)::int*CASE WHEN i%2=1 THEN 3 ELSE 1 END) FROM generate_series(1,13) i)%10)%10
  =substr(lpad(code,14,'0'),14,1)::int
$$;
-- Default brand key before reviewed aliases: spelling-insensitive, "-AV" (aftermarket list) suffix dropped, and every
-- original-equipment label (OE-PSA, PSA ORIJINAL, OPAR, GM…) folded into one ORIJINAL family keyed by OEM number.
-- A single expression without FROM so the planner inlines it; the old subquery form cost ~3 s per catalog scan.
CREATE OR REPLACE FUNCTION product_brand_key(brand text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT CASE WHEN upper(trim(brand)) ~ '^I?OE-' OR upper(trim(brand)) ~ '(^|[^A-Z])(ORIJINAL|ORJINAL)([^A-Z]|$)'
   OR upper(trim(brand)) IN ('GM','OPAR','MOPAR') THEN 'ORIJINAL'
  ELSE NULLIF(regexp_replace(regexp_replace(upper(trim(brand)),'-AV$',''),'[^A-Z0-9]','','g'),'') END
$$;

-- Reviewed brand decisions; the review unit is the brand pair, not individual rows.
-- same: both labels sell the same physical parts (MAGNETI MARELLI / M.MARELLI, MAHLE / MAHLE FILTRE); their master
--   brands are merged (brands below). product_brand_aliases holds the decisions made before master brands existed;
--   only sync_supplier_brands() still reads it, to place labels seen for the first time.
-- equivalent: same numbering, different product (CONTITECH / DAYCO belt sizes, EUROREPAR / ORIJINAL OEM numbers).
-- unrelated: the shared numbers are coincidences. Decided pairs are not suggested again.
CREATE TABLE IF NOT EXISTS product_brand_aliases (
 alias text PRIMARY KEY, canonical text NOT NULL CHECK (canonical<>alias),
 decided_by uuid REFERENCES accounts(id), decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS product_brand_pair_decisions (
 brand_a text NOT NULL, brand_b text NOT NULL, status text NOT NULL CHECK (status IN ('same','equivalent','unrelated')),
 decided_by uuid REFERENCES accounts(id), decided_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (brand_a,brand_b), CHECK (brand_a<brand_b)
);
-- Master brands: the deduplicated union of every supplier's brand labels (Başbuğ `uk`, Dinamik `marka`, SETA), one
-- row per real manufacturer. Dinamik alone lists ABA and ABA-AV (heavy vehicle line), MAHLE and MAHLE FILTRE…; each
-- set is one brand here. `key` is the identity products group by (products.brand) and never changes; a rename only
-- touches `name`. Only items whose labels belong to the same master brand can be the same product.
CREATE TABLE IF NOT EXISTS brands (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, key text NOT NULL UNIQUE, name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
-- Each supplier's own label and its master brand. auto: placed by the brand key when first seen (a new label joins
-- the brand its key already belongs to); manual: confirmed or moved by an admin. Neither is ever moved automatically.
-- `items` counts the label's present rows at the last sync.
CREATE TABLE IF NOT EXISTS supplier_brands (
 supplier text NOT NULL, label text NOT NULL, brand_id bigint NOT NULL REFERENCES brands(id),
 method text NOT NULL DEFAULT 'auto' CHECK (method IN ('auto','manual')), items integer NOT NULL DEFAULT 0,
 decided_by uuid REFERENCES accounts(id), decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (supplier,label)
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='supplier_brands'::regclass AND c.relname='supplier_brands_brand_idx') THEN
  CREATE INDEX supplier_brands_brand_idx ON supplier_brands(brand_id);
 END IF;
END $$;
-- Curated class (Budget, Price/Performance, Premium) per master brand for Bakım Robotu (#1662). It beats the REPXPERT
-- brand majority and loses to a product's own class and the admin's spec override. No seed: set in /yonetim/urun-eslestirme
-- (#1681); clearing it deletes the row.
CREATE TABLE IF NOT EXISTS brand_tiers (
 brand_id bigint PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
 tier text NOT NULL CHECK (tier IN ('Budget','Price/Performance','Premium')),
 updated_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
 -- Who set it (audit). The FK takes SHARE ROW EXCLUSIVE on accounts once, on the first deploy that adds the column.
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='brand_tiers'::regclass AND attname='updated_by' AND NOT attisdropped) THEN
  ALTER TABLE brand_tiers ADD COLUMN updated_by uuid REFERENCES accounts(id) ON DELETE SET NULL;
 END IF;
END $$;
-- A label's spelling-insensitive key → master brand key, for brand names that are not a supplier's own label (SETA's
-- competitor references). When labels of one key sit in different brands, the brand with more items wins.
DO $setup$ DECLARE def text := $view$
 SELECT DISTINCT ON (product_brand_key(sb.label)) product_brand_key(sb.label) AS alias, b.key AS canonical
 FROM supplier_brands sb JOIN brands b ON b.id=sb.brand_id
 ORDER BY product_brand_key(sb.label), sb.items DESC, b.key;
$view$; cur regclass := (SELECT c.oid FROM pg_class c
  WHERE c.relname='brand_key_aliases' AND c.relnamespace=current_schema()::regnamespace AND c.relkind='v'); BEGIN
 EXECUTE 'CREATE VIEW pg_temp.setup_view_probe AS '||def;
 IF pg_get_viewdef('pg_temp.setup_view_probe'::regclass) IS DISTINCT FROM pg_get_viewdef(cur) THEN
  -- Views that read this one first (#1046, db/schema.sql); a new view has none.
  IF cur IS NOT NULL THEN PERFORM setup_lock_dependent_views(cur); END IF;
  EXECUTE 'CREATE OR REPLACE VIEW brand_key_aliases AS '||def;
 END IF;
 DROP VIEW pg_temp.setup_view_probe;
END $setup$;
-- Master brand key of one supplier row; the plain brand key for a label not synced yet. Bulk queries join
-- supplier_brands directly instead (a function with a subquery is not inlined).
CREATE OR REPLACE FUNCTION supplier_item_brand_key(supplier text, product_data jsonb) RETURNS text
LANGUAGE sql STABLE PARALLEL SAFE AS $$
 SELECT COALESCE((SELECT b.key FROM supplier_brands sb JOIN brands b ON b.id=sb.brand_id
   WHERE sb.supplier=$1 AND sb.label=supplier_item_brand($1,$2)), product_brand_key(supplier_item_brand($1,$2)))
$$;
-- A new master brand named `name`, keyed by its brand key, or by its full spelling when that key is taken (ABA-AV
-- split off from ABA becomes ABAAV), numbered as a last resort.
CREATE OR REPLACE FUNCTION brand_create(name text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE base text := product_brand_key(name); spelled text := NULLIF(regexp_replace(upper(trim(name)),'[^A-Z0-9]','','g'),'');
 k text; n integer := 1; bid bigint;
BEGIN
 IF base IS NULL THEN RETURN NULL; END IF;
 k := CASE WHEN NOT EXISTS (SELECT 1 FROM brands WHERE key=base) THEN base ELSE COALESCE(spelled,base) END;
 WHILE EXISTS (SELECT 1 FROM brands WHERE key=k) LOOP n := n+1; k := COALESCE(spelled,base)||n; END LOOP;
 INSERT INTO brands(key,name) VALUES (k,upper(trim(name))) RETURNING id INTO bid;
 RETURN bid;
END $$;
-- Registers labels seen for the first time and refreshes item counts. A new label joins the master brand that labels
-- with its key already belong to, else the brand of its key (through the pair decisions made before master brands
-- existed), created when missing and named after the shortest plain label spelling that key (KALE RADYATOR, which the
-- pair decision chose over Başbuğ's KALE).
CREATE OR REPLACE FUNCTION sync_supplier_brands() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE added integer;
BEGIN
 PERFORM pg_advisory_xact_lock(20261001,schema_lock_key(7));
 DROP TABLE IF EXISTS brand_labels, new_brand_labels;
 CREATE TEMP TABLE brand_labels ON COMMIT DROP AS
 SELECT supplier, label, product_brand_key(label) AS key, count(*)::int AS items
 FROM (SELECT supplier, supplier_item_brand(supplier,product_data) AS label FROM supplier_items WHERE presence='present') s
 WHERE product_brand_key(label) IS NOT NULL GROUP BY supplier, label;
 CREATE TEMP TABLE new_brand_labels ON COMMIT DROP AS
 SELECT l.*, COALESCE(a.canonical,l.key) AS target,
  (SELECT sb.brand_id FROM supplier_brands sb WHERE product_brand_key(sb.label)=l.key
   GROUP BY sb.brand_id ORDER BY sum(sb.items) DESC, sb.brand_id LIMIT 1) AS existing
 FROM brand_labels l LEFT JOIN product_brand_aliases a ON a.alias=l.key
 WHERE NOT EXISTS (SELECT 1 FROM supplier_brands sb WHERE sb.supplier=l.supplier AND sb.label=l.label);
 INSERT INTO brands(key,name)
 SELECT DISTINCT ON (target) target, upper(trim(label)) FROM new_brand_labels WHERE existing IS NULL
 ORDER BY target, upper(trim(label))<>'ORIJINAL', key<>target, upper(trim(label)) ~ '[- ]AV$', length(trim(label)), items DESC, label
 ON CONFLICT (key) DO NOTHING;
 INSERT INTO supplier_brands(supplier,label,brand_id,items)
 SELECT n.supplier, n.label, COALESCE(n.existing,b.id), n.items FROM new_brand_labels n LEFT JOIN brands b ON b.key=n.target;
 GET DIAGNOSTICS added = ROW_COUNT;
 UPDATE supplier_brands sb SET items=COALESCE(l.items,0)
 FROM supplier_brands s LEFT JOIN brand_labels l ON l.supplier=s.supplier AND l.label=s.label
 WHERE sb.supplier=s.supplier AND sb.label=s.label AND sb.items IS DISTINCT FROM COALESCE(l.items,0);
 RETURN added;
END $$;
-- A master brand's logo set by an admin (#819): uploaded or fetched from a URL, always rasterised to WebP (SVG is never
-- stored or served). NULL bytes = the admin hid the brand's logo (no automatic logo either); no row = the automatic
-- logo (data/brand-logos.json, then manufacturer_logos). Supplier sync and enrichment never write here, so a logo entered on production is not overwritten.
CREATE TABLE IF NOT EXISTS brand_logos (
 brand_id bigint PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
 image_data bytea CHECK (octet_length(image_data) BETWEEN 1 AND 1048576),
 sha256 text CHECK (sha256 ~ '^[a-f0-9]{64}$'),
 width integer CHECK (width BETWEEN 1 AND 2048),
 height integer CHECK (height BETWEEN 1 AND 2048),
 source_url text NOT NULL DEFAULT '' CHECK (char_length(source_url)<=2048),
 file_name text NOT NULL DEFAULT '' CHECK (char_length(file_name)<=200),
 updated_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((image_data IS NULL)=(sha256 IS NULL) AND (image_data IS NULL)=(width IS NULL) AND (image_data IS NULL)=(height IS NULL))
);
-- An admin decision: every label of brand `source` moves to `target` and `source` is removed.
CREATE OR REPLACE FUNCTION brand_merge(source bigint, target bigint, actor uuid) RETURNS bigint LANGUAGE plpgsql AS $$
BEGIN
 IF source IS NULL OR target IS NULL OR source=target OR NOT EXISTS (SELECT 1 FROM brands WHERE id=target) THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(20261001,schema_lock_key(7));
 UPDATE supplier_brands SET brand_id=target, method='manual', decided_by=actor, decided_at=now() WHERE brand_id=source;
 -- The merged brand's admin logo moves along unless the target has its own; a real logo replaces the target's hidden mark.
 DELETE FROM brand_logos WHERE brand_id=target AND image_data IS NULL
  AND EXISTS (SELECT 1 FROM brand_logos WHERE brand_id=source AND image_data IS NOT NULL);
 UPDATE brand_logos SET brand_id=target WHERE brand_id=source AND NOT EXISTS (SELECT 1 FROM brand_logos WHERE brand_id=target);
 -- The merged brand's class (#1681) moves along unless the target has its own; then the source's goes with the cascade.
 UPDATE brand_tiers SET brand_id=target WHERE brand_id=source AND NOT EXISTS (SELECT 1 FROM brand_tiers WHERE brand_id=target);
 DELETE FROM brands WHERE id=source;
 UPDATE brands SET updated_at=now() WHERE id=target;
 RETURN target;
END $$;
-- Master brands start from the labels already present and the pair decisions made so far.
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM brands) THEN PERFORM sync_supplier_brands(); END IF; END $$;
-- Rebuilt by refresh_product_matches(): one row per present supplier item.
CREATE TABLE IF NOT EXISTS product_match_items (
 supplier_item_id uuid PRIMARY KEY REFERENCES supplier_items(id) ON DELETE CASCADE,
 supplier text NOT NULL, brand text NOT NULL, part_number text NOT NULL, name text
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_match_items'::regclass AND c.relname='product_match_items_key_idx') THEN
  CREATE INDEX product_match_items_key_idx ON product_match_items(brand,part_number);
 END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_match_items'::regclass AND c.relname='product_match_items_part_idx') THEN
  CREATE INDEX product_match_items_part_idx ON product_match_items(part_number);
 END IF;
END $$;
-- Keys shared by two or more items (same supplier or not).
CREATE TABLE IF NOT EXISTS product_match_groups (
 brand text NOT NULL, part_number text NOT NULL, members integer NOT NULL, suppliers text[] NOT NULL,
 PRIMARY KEY (brand,part_number)
);
-- Brand-pair suggestions (same part number or barcode under two master brands) were retired once every master brand
-- had been reviewed (#218); the table only ever held what the last refresh computed. Past pair decisions still apply.
DROP TABLE IF EXISTS product_brand_pair_suggestions;
-- Equivalents (muadil), not the same product: SETA's competitor references and OEM numbers from SETA and Başbuğ.
CREATE TABLE IF NOT EXISTS product_references (
 supplier_item_id uuid NOT NULL REFERENCES supplier_items(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('cross','oem')), brand text NOT NULL, part_number text NOT NULL,
 PRIMARY KEY (supplier_item_id,kind,brand,part_number)
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_references'::regclass AND c.relname='product_references_key_idx') THEN
  CREATE INDEX product_references_key_idx ON product_references(brand,part_number);
 END IF;
END $$;
-- Reference keys (ORIJINAL + OEM number, or a competitor's brand + part number) that tie at least two different
-- products together: items whose own key is the reference (direct) plus items that state it (referencing).
CREATE TABLE IF NOT EXISTS product_equivalence_groups (
 brand text NOT NULL, part_number text NOT NULL, direct integer NOT NULL, referencing integer NOT NULL,
 products integer NOT NULL, members integer NOT NULL, suppliers text[] NOT NULL, PRIMARY KEY (brand,part_number)
);
-- Storefront offers. Saleable Başbuğ/Dinamik items that are the same product (brand key + part number) share one
-- listing: the primary (Başbuğ first, then the lowest code) is what the store lists, and every item of the group,
-- primary included, is an offer competing on price and stock. SETA is a brand of its own and never joins.
CREATE TABLE IF NOT EXISTS product_offers (
 item_id uuid PRIMARY KEY REFERENCES supplier_items(id) ON DELETE CASCADE,
 primary_id uuid NOT NULL REFERENCES supplier_items(id) ON DELETE CASCADE
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_offers'::regclass AND c.relname='product_offers_primary_idx') THEN
  CREATE INDEX product_offers_primary_idx ON product_offers(primary_id);
 END IF;
END $$;
-- One counter bumped by every statement that changes product_offers, whatever the writer (matcher, admin decisions,
-- supplier_items cascades) or process. App processes key their in-memory grouping (admin "Eşleşenler", #504) by it;
-- being transactional, a new value becomes visible together with the rows that caused it. Statement-level and only
-- when rows changed: the matcher's bulk rewrite costs one UPDATE per statement, not per row. The row lock is held
-- until the writer commits, so concurrent offer writers queue on it; the matcher and the admin regrouping functions
-- also share advisory lock slot 6 (schema_lock_key), so they serialise before taking any row lock.
CREATE TABLE IF NOT EXISTS product_grouping_version (
 id integer PRIMARY KEY DEFAULT 1 CHECK (id=1), version bigint NOT NULL DEFAULT 0
);
INSERT INTO product_grouping_version(id,version) VALUES (1,0) ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION product_grouping_bump() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- Transition tables exist only for their own event; each branch names only its own.
 IF TG_OP='TRUNCATE' THEN
  UPDATE product_grouping_version SET version=version+1 WHERE id=1;
 ELSIF TG_OP='DELETE' THEN
  IF EXISTS (SELECT 1 FROM old_rows) THEN UPDATE product_grouping_version SET version=version+1 WHERE id=1; END IF;
 ELSIF EXISTS (SELECT 1 FROM new_rows) THEN
  UPDATE product_grouping_version SET version=version+1 WHERE id=1;
 END IF;
 RETURN NULL;
END $$;
-- Created only when missing: CREATE/DROP TRIGGER would lock product_offers against the matcher for the rest of the
-- setup transaction on every deploy. A changed definition needs a DROP TRIGGER here first.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='product_offers'::regclass AND tgname='product_offers_grouping_insert') THEN
  CREATE TRIGGER product_offers_grouping_insert AFTER INSERT ON product_offers
   REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION product_grouping_bump();
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='product_offers'::regclass AND tgname='product_offers_grouping_update') THEN
  CREATE TRIGGER product_offers_grouping_update AFTER UPDATE ON product_offers
   REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION product_grouping_bump();
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='product_offers'::regclass AND tgname='product_offers_grouping_delete') THEN
  CREATE TRIGGER product_offers_grouping_delete AFTER DELETE ON product_offers
   REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION product_grouping_bump();
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='product_offers'::regclass AND tgname='product_offers_grouping_truncate') THEN
  CREATE TRIGGER product_offers_grouping_truncate AFTER TRUNCATE ON product_offers
   FOR EACH STATEMENT EXECUTE FUNCTION product_grouping_bump();
 END IF;
END $$;
-- Items an admin split off a group ("Ayır"); they stay separate listings across refreshes.
CREATE TABLE IF NOT EXISTS product_offer_exclusions (
 item_id uuid PRIMARY KEY REFERENCES supplier_items(id) ON DELETE CASCADE,
 decided_by uuid REFERENCES accounts(id), decided_at timestamptz NOT NULL DEFAULT now()
);
-- SETA equivalents of a Başbuğ/Dinamik item: SETA items stating one of its OEM numbers or its own brand + number.
CREATE TABLE IF NOT EXISTS product_seta_references (
 item_id uuid NOT NULL REFERENCES supplier_items(id) ON DELETE CASCADE,
 seta_item_id uuid NOT NULL REFERENCES supplier_items(id) ON DELETE CASCADE,
 brand text NOT NULL, part_number text NOT NULL, PRIMARY KEY (item_id,seta_item_id)
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_seta_references'::regclass AND c.relname='product_seta_references_seta_idx') THEN
  CREATE INDEX product_seta_references_seta_idx ON product_seta_references(seta_item_id);
 END IF;
END $$;
-- Master catalog: one row per physical product, persistent across refreshes. Supplier rows attach through
-- product_sources; price and stock stay on the supplier rows (the store sells the cheapest available source).
-- Identity is (brand key, part number); variant 0 is the automatic product of that key, variants above 0 were split
-- off by an admin. A new product takes the id of its first item (Başbuğ first), so listing ids stay what they were.
CREATE TABLE IF NOT EXISTS products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 brand text NOT NULL, part_number text NOT NULL, variant integer NOT NULL DEFAULT 0 CHECK (variant>=0),
 name text, brand_label text NOT NULL, code text NOT NULL,
 -- Set when every source moved to another product (brand alias decided later); old links can redirect there.
 merged_into uuid REFERENCES products(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (brand,part_number,variant)
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='products'::regclass AND c.relname='products_part_idx') THEN
  CREATE INDEX products_part_idx ON products(part_number);
 END IF;
END $$;
-- The admin product list's default order (and its brand A→Z header sort) among listed products: the first pages read
-- the index instead of sorting every product (deep pages spilled ~36 MB to disk). The columns are NOT NULL, so the
-- index's ascending NULLS LAST order is what sortOrder()'s `ASC NULLS LAST` asks for.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='products'::regclass AND c.relname='products_listing_idx') THEN
  CREATE INDEX products_listing_idx ON products(brand_label,part_number,variant) WHERE merged_into IS NULL;
 END IF;
END $$;
-- Suppliers currently selling the product (saleable sources), kept by the refresh and by split/undo for list filters.
-- Added only when missing: ADD COLUMN IF NOT EXISTS locks the table (ACCESS EXCLUSIVE) until setup commits even as a no-op.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='products'::regclass AND attname='suppliers' AND NOT attisdropped) THEN
  -- Views that read the table first (#1046, db/schema.sql); fixtures that load this file alone have no helper.
  IF to_regprocedure('setup_lock_dependent_views(regclass)') IS NOT NULL THEN PERFORM setup_lock_dependent_views('products'); END IF;
  ALTER TABLE products ADD COLUMN suppliers text[] NOT NULL DEFAULT '{}';
 END IF;
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='products'::regclass AND c.relname='products_suppliers_idx') THEN
  CREATE INDEX products_suppliers_idx ON products USING gin(suppliers);
 END IF;
END $$;
-- Which supplier row is which product. auto rows follow the brand key + part number on every refresh; manual rows
-- are admin decisions and are never moved by a refresh.
CREATE TABLE IF NOT EXISTS product_sources (
 supplier_item_id uuid PRIMARY KEY REFERENCES supplier_items(id) ON DELETE CASCADE,
 product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 method text NOT NULL DEFAULT 'auto' CHECK (method IN ('auto','manual')),
 decided_by uuid REFERENCES accounts(id), linked_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_sources'::regclass AND c.relname='product_sources_product_idx') THEN
  CREATE INDEX product_sources_product_idx ON product_sources(product_id);
 END IF;
END $$;
-- The matching page's "Elle kararlar" list, newest first (#523); only the few manual rows are indexed.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_sources'::regclass AND c.relname='product_sources_manual_idx') THEN
  CREATE INDEX product_sources_manual_idx ON product_sources(linked_at DESC,supplier_item_id) WHERE method='manual';
 END IF;
END $$;
-- Equivalent (muadil) products, both directions; rebuilt by every refresh. `brand`/`part_number` is the shared
-- reference: ORIJINAL + OEM number (oem), a competitor's number stated by a supplier (cross), or the shared part
-- number of a brand pair decided as equivalent (brand).
CREATE TABLE IF NOT EXISTS product_equivalents (
 product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 equivalent_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('oem','cross','brand')), brand text NOT NULL, part_number text NOT NULL,
 PRIMARY KEY (product_id,equivalent_id), CHECK (product_id<>equivalent_id)
);
-- manual: an admin linked the pair as equivalent (product_equivalent_decisions).
-- Replaced only when the validated constraint's quoted values differ from this list: DROP + ADD locks the table
-- (ACCESS EXCLUSIVE, re-validating every row) until setup commits. The guard's ARRAY must match the CHECK exactly, so
-- any change to the list (add, remove, rename, reorder) edits both. Inline, not a helper: tests load single files.
DO $$ BEGIN
 IF ARRAY(SELECT r.m[1] FROM pg_constraint k, regexp_matches(pg_get_constraintdef(k.oid),'''([^'']*)''','g') WITH ORDINALITY r(m,i)
   WHERE k.conrelid='product_equivalents'::regclass AND k.conname='product_equivalents_kind_check' AND k.convalidated ORDER BY r.i)
  IS DISTINCT FROM ARRAY['oem','cross','brand','manual'] THEN
  ALTER TABLE product_equivalents DROP CONSTRAINT IF EXISTS product_equivalents_kind_check;
  ALTER TABLE product_equivalents ADD CONSTRAINT product_equivalents_kind_check CHECK (kind IN ('oem','cross','brand','manual'));
 END IF;
END $$;
-- Admin decisions on a product pair, kept across refreshes: equivalent adds the link the rules missed (different
-- brands are never merged), unrelated suppresses a wrong automatic one.
CREATE TABLE IF NOT EXISTS product_equivalent_decisions (
 product_a uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 product_b uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 status text NOT NULL CHECK (status IN ('equivalent','unrelated')),
 decided_by uuid REFERENCES accounts(id), decided_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (product_a,product_b), CHECK (product_a<product_b)
);

-- Products the automatic key missed but that look the same (same brand, part numbers differing only in a supplier
-- prefix, leading zeros or a short suffix): a Başbuğ-only product (a, kept) and a Dinamik-only product (b). Rebuilt
-- by every refresh; decided pairs are never suggested again.
CREATE TABLE IF NOT EXISTS product_match_candidates (
 product_a uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 product_b uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 reason text NOT NULL CHECK (reason IN ('prefix','leading_zero','suffix')), name_similarity real,
 PRIMARY KEY (product_a,product_b)
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='product_match_candidates'::regclass AND attname='name_conflict' AND NOT attisdropped) THEN
  ALTER TABLE product_match_candidates ADD COLUMN name_conflict boolean;
 END IF;
END $$;
-- The shared-candidate check looks for other candidates of the same Dinamik product (#543).
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_match_candidates'::regclass AND c.relname='product_match_candidates_b_idx') THEN
  CREATE INDEX product_match_candidates_b_idx ON product_match_candidates(product_b);
 END IF;
END $$;
-- Part-type terms of a product name, for telling candidates apart whose numbers collide by chance (EL FREN TEL KLIPSI
-- vs MOTOR SUBAP TAKIMI). Turkish letters are folded, possessive endings and position words dropped, and words cut to
-- four letters so AYNA/AYNASI and FILTRE/FILTRESI meet; a few trade synonyms share one term (SUPAP=SUBAP,
-- EKSANTRIK=TRIGER, MOTOR KULAGI=TAKOZ, PORYA/YATAK=RULMAN, TAPET=ITICI, MEMBRAN=DIYAFRAM, KECE=CONTA, VIRAJ=DENGE).
CREATE OR REPLACE FUNCTION product_name_terms(name text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT COALESCE(array_agg(DISTINCT CASE t WHEN 'SUPA' THEN 'SUBA' WHEN 'EKSA' THEN 'TRIG' WHEN 'EKSE' THEN 'TRIG' WHEN 'KULA' THEN 'TAKO'
   WHEN 'PORY' THEN 'RULM' WHEN 'YATA' THEN 'RULM' WHEN 'TAPE' THEN 'ITIC' WHEN 'MEBR' THEN 'DIYA' WHEN 'MEMB' THEN 'DIYA'
   WHEN 'KECE' THEN 'CONT' WHEN 'VIRA' THEN 'DENG' ELSE t END),'{}')
 FROM (SELECT left(CASE WHEN length(w)>3 THEN regexp_replace(w,'(LARI|LERI|SI|SU|I|U)$','') ELSE w END,4) AS t
  FROM regexp_split_to_table(translate(upper(name),'ÇĞİÖŞÜÂ','CGIOSUA'),'[^A-Z]+') w
  WHERE (length(w)>=3 OR w='SU') AND w NOT IN ('ARKA','SAG','SOL','UST','ALT','ORTA','DIS','KOMPLE','SET','SETI','TAKIM','TAKIMI',
   'KIT','KITI','ADET','MOTOR','MOTORU','ICIN','ILE','TIP')) x
$$;
-- Words glued from several (SUPAPKAPAGICONTASI) cannot be cut into terms; they are searched for terms instead.
CREATE OR REPLACE FUNCTION product_name_glued(name text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT COALESCE(string_agg(replace(w,'SUPAP','SUBAP'),' '),'')
 FROM regexp_split_to_table(translate(upper(name),'ÇĞİÖŞÜÂ','CGIOSUA'),'[^A-Z]+') w WHERE length(w)>=10
$$;
-- Two names conflict when both name a part and share no term.
CREATE OR REPLACE FUNCTION product_names_conflict(name_a text, name_b text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT a<>'{}' AND b<>'{}' AND NOT a && b
  AND NOT EXISTS (SELECT 1 FROM unnest(b) t WHERE position(t IN product_name_glued(name_a))>0)
  AND NOT EXISTS (SELECT 1 FROM unnest(a) t WHERE position(t IN product_name_glued(name_b))>0)
 FROM (SELECT product_name_terms(name_a) a, product_name_terms(name_b) b) x
$$;
-- Part-number endings known to name another part (#534). Measured on the fully decided local suffix queue (438 pairs,
-- 240 different / 198 same): these rows block 213 different and 3 same pairs. Rows are (brand key or '*', pattern of
-- the shorter number, pattern of the extension, verdict). Ambiguous endings (DAYCO/GATES xPK…HD, letter suffixes, VW
-- index letters) are left out on purpose. Brand rows use canonical brand keys (products.brand); update the row when a
-- brand key is merged or renamed.
-- 'same' rows (#535) are endings reviewed as the same part (measured on the decided local pairs, none decided as
-- different): Ford colour codes, MAYSAN MM/WM/PM, KENTPAR 01, GMB M/T/A, STONE 1, OSRAM 1BL. Their candidates may be
-- merged in bulk; everything else stays a decision by hand. OSRAM nBL with n>1 is a multi-blister pack (Dinamik sells
-- 5007ULT and 5007ULT-2BL at 2.2–2.9× the price) like nHB. SKF VKJA…G stays 'review': Başbuğ prices two such pairs
-- far apart (VKJA3028 vs VKJA3028G).
-- Precedence (product_suffix_verdict): brand rows before '*'; within one scope 'different' before 'review' before
-- 'same' (safety first); then row order. A brand 'same' row therefore overrides a '*' 'different' row (STONE 1).
CREATE OR REPLACE FUNCTION product_suffix_rules() RETURNS TABLE(brand text, base_pattern text, ext_pattern text, verdict text)
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ VALUES
 ('*','[0-9]$','^[0-9]$','different'),
 ('*','^[0-9]+$','^[0-9]{2,3}$','different'),
 ('OSRAM','.','^[0-9]HB$','different'),
 ('DAYCO','^KPV','^HD$','different'),
 ('DAYCO','.','^SF$','different'),
 ('GATES','.','^SF$','different'),
 ('SILBAK','[A-Z]$','^2$','different'),
 ('CONTITECH','PK[0-9]+$','^K[0-9]$','different'),
 ('OSRAM','.','^[2-9]BL$','different'),
 ('ORIJINAL','^[A-Z0-9]{4}[A-Z]?[0-9]{5,6}[A-Z]{1,2}5YZ$','^9$','same'),
 ('ORIJINAL','^[A-Z0-9]{4}[A-Z]?[0-9]{5,6}[A-Z]{1,2}3JA$','^6$','same'),
 ('MAYSAN','^[A-Z]{1,2}[0-9]{7}$','^(MM|WM|PM)$','same'),
 ('KENTPAR','^[0-9]{3}T[0-9]{3}$','^01$','same'),
 ('GMB','^GH[0-9]{5}$','^[MTA]$','same'),
 ('STONE','[0-9]$','^1$','same'),
 ('OSRAM','.','^1BL$','same')
$$;
-- Verdict for two part numbers of one brand (brand, number, number): NULL when neither number extends the other, else
-- 'different' (never suggested as a suffix candidate), 'same' (suggested; may be merged in bulk) or 'review'
-- (suggested and decided by hand). Overlapping rows resolve as described above product_suffix_rules().
CREATE OR REPLACE FUNCTION product_suffix_verdict(text, text, text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT COALESCE((SELECT r.verdict FROM product_suffix_rules() WITH ORDINALITY r(brand,base_pattern,ext_pattern,verdict,ord)
   WHERE r.brand IN ($1,'*') AND x.base ~ r.base_pattern AND x.ext ~ r.ext_pattern
   ORDER BY r.brand='*', CASE r.verdict WHEN 'different' THEN 0 WHEN 'review' THEN 1 ELSE 2 END, r.ord LIMIT 1),'review')
 FROM (SELECT CASE WHEN length($2)<length($3) THEN $2 ELSE $3 END AS base,
   substr(CASE WHEN length($2)<length($3) THEN $3 ELSE $2 END, least(length($2),length($3))+1) AS ext) x
 WHERE $2<>$3 AND (starts_with($2,$3) OR starts_with($3,$2))
$$;
UPDATE product_match_candidates c SET name_conflict=product_names_conflict(a.name,b.name) FROM products a, products b
WHERE c.name_conflict IS NULL AND a.id=c.product_a AND b.id=c.product_b;
-- Suffix candidates written before the rules above (#534) are dropped; the next refresh does not suggest them again.
DELETE FROM product_match_candidates c USING products a, products b
WHERE c.reason='suffix' AND a.id=c.product_a AND b.id=c.product_b AND product_suffix_verdict(a.brand,a.part_number,b.part_number)='different';
CREATE TABLE IF NOT EXISTS product_match_decisions (
 product_a uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 product_b uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 status text NOT NULL CHECK (status IN ('same','different')),
 decided_by uuid REFERENCES accounts(id), decided_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (product_a,product_b)
);
CREATE OR REPLACE FUNCTION product_refresh_suppliers(ids uuid[]) RETURNS void LANGUAGE sql AS $$
 UPDATE products p SET suppliers=x.suppliers, updated_at=now()
 FROM (SELECT p.id, COALESCE((SELECT array_agg(DISTINCT i.supplier ORDER BY i.supplier) FROM product_sources s
   JOIN commerce_supplier_items i ON i.id=s.supplier_item_id WHERE s.product_id=p.id),'{}') AS suppliers
  FROM products p WHERE p.id=ANY(ids)) x
 WHERE p.id=x.id AND p.suppliers IS DISTINCT FROM x.suppliers
$$;
-- Split a supplier row off into a product of its own (a new variant of its key) and lock the link.
CREATE OR REPLACE FUNCTION product_split_item(item uuid, actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE k record; old_id uuid; pid uuid;
BEGIN
 SELECT supplier_item_brand_key(i.supplier,i.product_data) AS brand,
  supplier_item_part_number(i.supplier,i.code,i.product_data) AS part_number, supplier_item_name(i.supplier,i.product_data) AS name,
  COALESCE(supplier_item_brand(i.supplier,i.product_data),'') AS label, i.code
 INTO k FROM supplier_items i WHERE i.id=item;
 IF NOT FOUND OR k.brand IS NULL THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(20261001,schema_lock_key(6));
 SELECT product_id INTO old_id FROM product_sources WHERE supplier_item_id=item;
 INSERT INTO products(id,brand,part_number,variant,name,brand_label,code)
 VALUES (CASE WHEN EXISTS (SELECT 1 FROM products WHERE id=item) THEN gen_random_uuid() ELSE item END, k.brand, k.part_number,
  (SELECT COALESCE(max(variant),0)+1 FROM products WHERE brand=k.brand AND part_number=k.part_number), k.name, k.label, k.code)
 RETURNING id INTO pid;
 INSERT INTO product_sources(supplier_item_id,product_id,method,decided_by) VALUES (item,pid,'manual',actor)
 ON CONFLICT (supplier_item_id) DO UPDATE SET product_id=pid, method='manual', decided_by=actor, linked_at=now();
 PERFORM product_refresh_suppliers(ARRAY[pid,old_id]);
 RETURN pid;
END $$;
DROP FUNCTION IF EXISTS product_unsplit_item(uuid);
-- Recompute the storefront projection (product_offers) for a few products after a manual decision.
CREATE OR REPLACE FUNCTION product_refresh_offers(ids uuid[]) RETURNS void LANGUAGE sql AS $$
 DELETE FROM product_offers o USING product_sources s
 WHERE s.product_id=ANY(ids) AND (o.item_id=s.supplier_item_id OR o.primary_id=s.supplier_item_id);
 INSERT INTO product_offers
 WITH offers AS (
  SELECT s.product_id, i.id AS item_id, CASE i.supplier WHEN 'basbug' THEN 0 WHEN 'dinamik' THEN 1 ELSE 3 END AS supplier_rank, i.code
  FROM product_sources s JOIN commerce_supplier_items i ON i.id=s.supplier_item_id
  WHERE s.product_id=ANY(ids) AND i.supplier IN ('basbug','dinamik','manual')
   AND EXISTS (SELECT 1 FROM product_match_items m WHERE m.supplier_item_id=i.id)
 ), ranked AS (
  SELECT item_id, count(*) OVER (PARTITION BY product_id) AS offers,
   first_value(item_id) OVER (PARTITION BY product_id ORDER BY item_id=product_id DESC,supplier_rank,code,item_id) AS primary_id
  FROM offers
 )
 SELECT item_id, primary_id FROM ranked WHERE offers>1 ON CONFLICT (item_id) DO UPDATE SET primary_id=excluded.primary_id
$$;
-- "Aynı ürün": every row of `source` joins `target` as a locked manual link; `source` redirects to `target`.
CREATE OR REPLACE FUNCTION product_merge(source uuid, target uuid, actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(20261001,schema_lock_key(6));
 -- A target merged earlier stands for the product it was merged into.
 SELECT COALESCE(merged_into,id) INTO target FROM products WHERE id=target;
 -- A source without rows of its own (already merged elsewhere) is left alone: relinking it would point it at a
 -- product that does not sell its rows.
 IF target IS NULL OR source IS NULL OR source=target OR NOT EXISTS (SELECT 1 FROM product_sources WHERE product_id=source) THEN RETURN NULL; END IF;
 UPDATE product_sources SET product_id=target, method='manual', decided_by=actor, linked_at=now() WHERE product_id=source;
 UPDATE products SET merged_into=target, updated_at=now() WHERE id=source OR merged_into=source;
 UPDATE products SET merged_into=NULL, updated_at=now() WHERE id=target AND merged_into IS NOT NULL;
 PERFORM product_refresh_suppliers(ARRAY[source,target]);
 PERFORM product_refresh_offers(ARRAY[source,target]);
 RETURN target;
END $$;
-- Undo a manual decision (split or merge) for one row: it rejoins the automatic product of its own key, which is
-- created or revived when needed; a product left without rows redirects there. A merge undone this way is recorded
-- as "different" (product_a = the product the row was merged into; refresh_product_matches() checks decisions in both
-- directions, since a merge from the product page need not follow the candidate's a/b order) so the pair is not
-- suggested again, whether or not the merge left a decision row (#551); undoing a split (back to the same key) records
-- nothing. `actor` is the admin who undid it; the one-argument form came first.
DROP FUNCTION IF EXISTS product_reset_item(uuid);
CREATE OR REPLACE FUNCTION product_reset_item(item uuid, actor uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE k record; old_id uuid; pid uuid;
BEGIN
 SELECT s.product_id INTO old_id FROM product_sources s WHERE s.supplier_item_id=item AND s.method='manual';
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT supplier_item_brand_key(i.supplier,i.product_data) AS brand,
  supplier_item_part_number(i.supplier,i.code,i.product_data) AS part_number, supplier_item_name(i.supplier,i.product_data) AS name,
  COALESCE(supplier_item_brand(i.supplier,i.product_data),'') AS label, i.code
 INTO k FROM supplier_items i WHERE i.id=item;
 IF k.brand IS NULL THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(20261001,schema_lock_key(6));
 SELECT id INTO pid FROM products WHERE brand=k.brand AND part_number=k.part_number AND variant=0;
 IF pid IS NULL THEN
  INSERT INTO products(id,brand,part_number,name,brand_label,code)
  VALUES (CASE WHEN EXISTS (SELECT 1 FROM products WHERE id=item) THEN gen_random_uuid() ELSE item END, k.brand, k.part_number, k.name, k.label, k.code)
  RETURNING id INTO pid;
 END IF;
 UPDATE products SET merged_into=NULL, updated_at=now() WHERE id=pid AND merged_into IS NOT NULL;
 UPDATE product_sources SET product_id=pid, method='auto', decided_by=NULL, linked_at=now() WHERE supplier_item_id=item;
 IF old_id<>pid THEN
  UPDATE products SET merged_into=pid, updated_at=now() WHERE id=old_id AND NOT EXISTS (SELECT 1 FROM product_sources WHERE product_id=old_id);
  IF NOT EXISTS (SELECT 1 FROM products WHERE id=old_id AND brand=k.brand AND part_number=k.part_number) THEN
   INSERT INTO product_match_decisions(product_a,product_b,status,decided_by) VALUES (old_id,pid,'different',actor)
   ON CONFLICT (product_a,product_b) DO UPDATE SET status='different', decided_by=excluded.decided_by, decided_at=now();
  END IF;
 END IF;
 PERFORM product_refresh_suppliers(ARRAY[pid,old_id]);
 PERFORM product_refresh_offers(ARRAY[pid,old_id]);
 RETURN pid;
END $$;
-- "Ayır" on one offer of a group (#523): a row merged by hand returns to its own key's product; a row grouped by its
-- key (or a manual row already on its key's product) becomes a locked product of its own. Either way the pair is
-- recorded as different (product_a = the group's product; candidate generation checks both directions), so it is not
-- suggested again.
-- Only a non-primary offer of the group the admin saw (`expected_primary`, product_offers.primary_id) can be split:
-- the primary is the listing itself, and a stale form (the row has since moved to another group) changes nothing.
-- NULL when the row is no such offer. The two-argument form came first (#523).
DROP FUNCTION IF EXISTS product_split_offer(uuid, uuid);
CREATE OR REPLACE FUNCTION product_split_offer(item uuid, expected_primary uuid, actor uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE src record; pid uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(20261001,schema_lock_key(6));
 SELECT s.product_id, s.method INTO src FROM product_sources s WHERE s.supplier_item_id=item
  AND EXISTS (SELECT 1 FROM product_offers o WHERE o.item_id=item AND o.primary_id=expected_primary AND o.primary_id<>o.item_id);
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF src.method='manual' THEN pid := product_reset_item(item, actor); END IF;
 IF pid IS NULL OR pid=src.product_id THEN
  -- product_split_item locks the link and refreshes suppliers; the storefront grouping is refreshed here.
  pid := product_split_item(item, actor);
  IF pid IS NULL THEN RETURN NULL; END IF;
  PERFORM product_refresh_offers(ARRAY[src.product_id,pid]);
 END IF;
 INSERT INTO product_match_decisions(product_a,product_b,status,decided_by) VALUES (src.product_id,pid,'different',actor)
 ON CONFLICT (product_a,product_b) DO UPDATE SET status='different', decided_by=excluded.decided_by, decided_at=now();
 RETURN pid;
END $$;
CREATE TABLE IF NOT EXISTS product_match_runs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, started_at timestamptz NOT NULL, completed_at timestamptz NOT NULL,
 stats jsonb NOT NULL
);

-- New master brands (every label placed automatically, none confirmed yet) and the existing brand each most likely
-- is under another spelling (KALE RADYATOR / KALE): shared part numbers first, then name similarity. Rebuilt by
-- refresh_product_matches(); confirming the brand ("Onayla") keeps it separate, merging removes it (cascade).
CREATE TABLE IF NOT EXISTS brand_merge_suggestions (
 brand_id bigint PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE,
 target_id bigint NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
 shared_parts integer NOT NULL, parts integer NOT NULL, name_similarity real NOT NULL
);
-- Evidence, strongest first: one key starts with the other (KRAFTVOLL AKS / KRAFTVOLL, MONROE AGIR VASITA / MONROE;
-- the longest such key wins), then shared part numbers of 5+ characters when at least 3 and half of the new brand's
-- numbers are shared (unrelated brands share up to ~10% through short numeric codes and reused OEM numbers; BEHR
-- shares 78% with MAHLE), then trigram name similarity 0.4+. Targets are reviewed brands; another new brand is one
-- only when its key is a shorter prefix of this one (PRESTOLITE AV / PRESTOLITE arriving together, #471), never the
-- other way round, so two new brands never point at each other; a reviewed target wins over a new one. ORIJINAL is
-- never a target: its numbers are OEMs. Measured locally (#469): 148 of the 154 labels merged
-- by hand before get the brand they were merged into; 95 of 598 brands reviewed as separate get a suggestion (19 by
-- part numbers), which "Onayla" dismisses.
CREATE OR REPLACE FUNCTION brand_keys_prefixed(a text, b text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT least(length(a),length(b))>=3 AND (starts_with(a,b) OR starts_with(b,a))
$$;
CREATE OR REPLACE FUNCTION refresh_brand_merge_suggestions() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE added integer;
BEGIN
 DELETE FROM brand_merge_suggestions;
 INSERT INTO brand_merge_suggestions
 WITH fresh AS (
  SELECT b.id, b.key, b.name FROM brands b JOIN supplier_brands sb ON sb.brand_id=b.id
  WHERE b.key<>'ORIJINAL' GROUP BY b.id HAVING bool_and(sb.method='auto')
 ), targets AS (
  -- A renamed brand keeps its key (MAHLEFILTRE named MAHLE): prefixes are checked against the name's spelling too.
  SELECT b.id, b.key, b.name, regexp_replace(upper(b.name),'[^A-Z0-9]','','g') AS spelled FROM brands b
  WHERE b.key<>'ORIJINAL' AND NOT EXISTS (SELECT 1 FROM fresh f WHERE f.id=b.id)
 ), parts AS (
  SELECT f.id, m.part_number FROM fresh f JOIN product_match_items m ON m.brand=f.key WHERE length(m.part_number)>=5 GROUP BY 1,2
 ), sizes AS (SELECT id, count(*)::int AS parts FROM parts GROUP BY id
 ), shared AS (
  SELECT p.id, t.id AS target_id, count(DISTINCT p.part_number)::int AS shared_parts
  FROM parts p JOIN product_match_items o ON o.part_number=p.part_number JOIN targets t ON t.key=o.brand GROUP BY 1,2
 ), named AS (
  SELECT f.id, t.id AS target_id FROM fresh f JOIN targets t
   ON similarity(f.name,t.name)>=0.4 OR brand_keys_prefixed(f.key,t.key) OR brand_keys_prefixed(f.key,t.spelled)
 ), scored AS (
  SELECT c.id, c.target_id, COALESCE(s.shared_parts,0) AS shared_parts, COALESCE(z.parts,0) AS parts,
   similarity(f.name,t.name) AS name_similarity, length(t.key) AS target_length,
   brand_keys_prefixed(f.key,t.key) OR brand_keys_prefixed(f.key,t.spelled) AS prefix,
   COALESCE(s.shared_parts,0)>=3 AND COALESCE(s.shared_parts,0)>=0.5*COALESCE(z.parts,0) AS by_parts, true AS reviewed
  FROM (SELECT id, target_id FROM shared UNION SELECT id, target_id FROM named) c
  JOIN fresh f ON f.id=c.id JOIN targets t ON t.id=c.target_id
  LEFT JOIN shared s ON s.id=c.id AND s.target_id=c.target_id LEFT JOIN sizes z ON z.id=c.id
  UNION ALL
  SELECT f.id, e.id, 0, COALESCE(z.parts,0), similarity(f.name,e.name), length(e.key), true, false, false
  FROM fresh f JOIN fresh e ON length(e.key)>=3 AND length(e.key)<length(f.key) AND starts_with(f.key,e.key)
  LEFT JOIN sizes z ON z.id=f.id
 )
 SELECT DISTINCT ON (id) id, target_id, shared_parts, parts, name_similarity FROM scored
 WHERE prefix OR by_parts OR name_similarity>=0.4
 ORDER BY id, prefix DESC, reviewed DESC, CASE WHEN prefix THEN target_length END DESC NULLS LAST, by_parts DESC, shared_parts DESC,
  name_similarity DESC, target_id;
 GET DIAGNOSTICS added = ROW_COUNT;
 RETURN added;
END $$;

-- Short part numbers ("1", "12") collide across unrelated brands; they never form groups.
CREATE OR REPLACE FUNCTION refresh_product_matches() RETURNS jsonb LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE started timestamptz := clock_timestamp(); result jsonb; pairing int;
BEGIN
 PERFORM pg_advisory_xact_lock(20261001,schema_lock_key(5));
 -- Also the admin regrouping lock, slot 6 (schema_lock_key): product_merge/split/reset take it before touching rows, so
 -- matcher and admin queue on the advisory lock instead of meeting on product_sources rows and the grouping version
 -- row (deadlock, #504).
 PERFORM pg_advisory_xact_lock(20261001,schema_lock_key(6));
 -- DELETE, not TRUNCATE: readers (admin screen) keep seeing the previous results until this transaction commits.
 DELETE FROM product_match_groups; DELETE FROM product_equivalence_groups;
 DELETE FROM product_references; DELETE FROM product_offers; DELETE FROM product_seta_references;
 DELETE FROM product_match_items;
 -- Brand identity is the master brand of the item's label (supplier_brands); labels seen first now are placed first.
 PERFORM sync_supplier_brands();
 INSERT INTO product_match_items
 SELECT i.id, i.supplier, COALESCE(b.key,product_brand_key(i.label)), supplier_item_part_number(i.supplier,i.code,i.product_data),
  supplier_item_name(i.supplier,i.product_data)
 FROM (SELECT *, supplier_item_brand(supplier,product_data) AS label FROM supplier_items WHERE presence='present') i
 LEFT JOIN supplier_brands sb ON sb.supplier=i.supplier AND sb.label=i.label LEFT JOIN brands b ON b.id=sb.brand_id
 WHERE COALESCE(b.key,product_brand_key(i.label)) IS NOT NULL;
 DELETE FROM product_match_items WHERE length(part_number)<4;
 ANALYZE product_match_items;
 PERFORM refresh_brand_merge_suggestions();
 INSERT INTO product_match_groups
 SELECT brand, part_number, count(*), array_agg(DISTINCT supplier ORDER BY supplier)
 FROM product_match_items GROUP BY brand, part_number HAVING count(*)>1;
 DROP TABLE IF EXISTS barcodes;
 -- Dinamik barcode fields, split into real GTINs and other codes (stock codes, OEM numbers).
 CREATE TEMP TABLE barcodes ON COMMIT DROP AS
 SELECT m.supplier_item_id, m.brand, m.part_number, m.name, b.code, gtin_valid(b.code) AS gtin
 FROM product_match_items m JOIN supplier_items i ON i.id=m.supplier_item_id
 CROSS JOIN LATERAL (SELECT DISTINCT regexp_replace(upper(v),'[^A-Z0-9]','','g') FROM unnest(ARRAY[i.product_data->>'barkod1',
  i.product_data->>'barkod2',i.product_data->>'barkod3']) v) b(code)
 WHERE m.supplier='dinamik' AND length(b.code)>=7;
 INSERT INTO product_references
 SELECT DISTINCT i.id, 'cross', COALESCE(a.canonical,product_brand_key(x.key)), regexp_replace(upper(x.value),'[^A-Z0-9]','','g')
 FROM supplier_items i CROSS JOIN LATERAL jsonb_each_text(COALESCE(i.product_data->'cross','{}')) x
 LEFT JOIN brand_key_aliases a ON a.alias=product_brand_key(x.key)
 WHERE i.supplier='seta' AND i.presence='present' AND product_brand_key(x.key) IS NOT NULL
  AND length(regexp_replace(x.value,'[^A-Za-z0-9]','','g'))>=4
 UNION
 -- An original part's own number is its key already; any other number it lists is a superseded/alternative OEM.
 -- A supplier OEM field the admin hid (#615, commerce_item_overrides.hide_oem) feeds no OEM equivalents either (#631).
 -- A row leaving a hidden product in this refresh still reads its old edit here: its OEM numbers return next run.
 SELECT m.supplier_item_id, 'oem', 'ORIJINAL', o
 FROM product_match_items m JOIN supplier_items i ON i.id=m.supplier_item_id
 CROSS JOIN LATERAL unnest(supplier_item_oem_numbers(i.supplier,i.product_data)) o
 WHERE m.supplier IN ('seta','basbug') AND NOT (m.brand='ORIJINAL' AND m.part_number=o)
  AND NOT EXISTS (SELECT 1 FROM commerce_item_overrides ho WHERE ho.supplier_item_id=m.supplier_item_id AND ho.hide_oem);
 -- A non-GTIN Dinamik barcode counts as an OEM number only when the catalog already knows that number as one.
 INSERT INTO product_references
 SELECT DISTINCT b.supplier_item_id, 'oem', 'ORIJINAL', b.code FROM barcodes b
 WHERE NOT b.gtin AND NOT (b.brand='ORIJINAL' AND b.part_number=b.code)
  AND (EXISTS (SELECT 1 FROM product_match_items m WHERE m.brand='ORIJINAL' AND m.part_number=b.code)
   OR EXISTS (SELECT 1 FROM product_references r WHERE r.kind='oem' AND r.part_number=b.code))
 ON CONFLICT DO NOTHING;
 ANALYZE product_references;
 INSERT INTO product_equivalence_groups
 WITH links AS (
  SELECT r.brand AS ref_brand, r.part_number AS ref_part, r.supplier_item_id, false AS direct FROM product_references r
  UNION
  SELECT m.brand, m.part_number, m.supplier_item_id, true FROM product_match_items m
  WHERE EXISTS (SELECT 1 FROM product_references r WHERE r.brand=m.brand AND r.part_number=m.part_number)
 ), members AS (
  -- An item both owning and stating the key counts once, as direct.
  SELECT DISTINCT ON (l.ref_brand,l.ref_part,l.supplier_item_id) l.*, m.supplier, m.brand, m.part_number
  FROM links l JOIN product_match_items m ON m.supplier_item_id=l.supplier_item_id
  ORDER BY l.ref_brand,l.ref_part,l.supplier_item_id,l.direct DESC
 )
 SELECT ref_brand, ref_part, count(*) FILTER (WHERE direct), count(*) FILTER (WHERE NOT direct),
  count(DISTINCT (brand,part_number)), count(*), array_agg(DISTINCT supplier ORDER BY supplier)
 FROM members GROUP BY ref_brand, ref_part HAVING count(DISTINCT (brand,part_number))>1;
 -- Master catalog. Splits decided before product_sources existed become manual products once.
 PERFORM product_split_item(x.item_id,x.decided_by) FROM product_offer_exclusions x
 WHERE NOT EXISTS (SELECT 1 FROM product_sources s WHERE s.supplier_item_id=x.item_id AND s.method='manual');
 DELETE FROM product_offer_exclusions;
 DROP TABLE IF EXISTS linkable, auto_items, old_links;
 -- Saleable rows with a brand key and part number; the first per key (Başbuğ, Dinamik, SETA, manual, then code) names it.
 CREATE TEMP TABLE linkable ON COMMIT DROP AS
 SELECT m.supplier_item_id AS item_id, m.supplier, m.brand, m.part_number, m.name, i.code,
  COALESCE(supplier_item_brand(i.supplier,i.product_data),'') AS label,
  CASE m.supplier WHEN 'basbug' THEN 0 WHEN 'dinamik' THEN 1 WHEN 'seta' THEN 2 ELSE 3 END AS supplier_rank
 FROM product_match_items m JOIN commerce_supplier_items i ON i.id=m.supplier_item_id;
 CREATE INDEX ON linkable(item_id);
 CREATE TEMP TABLE old_links ON COMMIT DROP AS SELECT supplier_item_id, product_id FROM product_sources;
 CREATE TEMP TABLE auto_items ON COMMIT DROP AS
 SELECT l.* FROM linkable l WHERE NOT EXISTS (SELECT 1 FROM product_sources s WHERE s.supplier_item_id=l.item_id AND s.method='manual');
 ANALYZE linkable; ANALYZE auto_items;
 INSERT INTO products(id,brand,part_number,name,brand_label,code)
 SELECT CASE WHEN EXISTS (SELECT 1 FROM products p WHERE p.id=f.item_id) THEN gen_random_uuid() ELSE f.item_id END,
  f.brand, f.part_number, f.name, f.label, f.code
 FROM (SELECT DISTINCT ON (brand,part_number) * FROM auto_items ORDER BY brand,part_number,supplier_rank,code,item_id) f
 WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.brand=f.brand AND p.part_number=f.part_number AND p.variant=0)
 ON CONFLICT DO NOTHING;
 INSERT INTO product_sources(supplier_item_id,product_id)
 SELECT a.item_id, p.id FROM auto_items a JOIN products p ON p.brand=a.brand AND p.part_number=a.part_number AND p.variant=0
 ON CONFLICT (supplier_item_id) DO UPDATE SET product_id=excluded.product_id, linked_at=now()
 WHERE product_sources.method='auto' AND product_sources.product_id<>excluded.product_id;
 -- Display fields follow the product's own row (its id), else Başbuğ, Dinamik, SETA, manual.
 UPDATE products p SET name=r.name, brand_label=r.label, code=r.code, updated_at=now()
 FROM (SELECT DISTINCT ON (s.product_id) s.product_id, l.name, l.label, l.code FROM product_sources s JOIN linkable l ON l.item_id=s.supplier_item_id
  ORDER BY s.product_id, l.item_id=s.product_id DESC, l.supplier_rank, l.code, l.item_id) r
 WHERE p.id=r.product_id AND (p.name,p.brand_label,p.code) IS DISTINCT FROM (r.name,r.label,r.code);
 UPDATE products p SET suppliers=COALESCE(x.suppliers,'{}'), updated_at=now()
 FROM products q LEFT JOIN (SELECT s.product_id, array_agg(DISTINCT l.supplier ORDER BY l.supplier) AS suppliers
  FROM product_sources s JOIN linkable l ON l.item_id=s.supplier_item_id GROUP BY s.product_id) x ON x.product_id=q.id
 WHERE p.id=q.id AND p.suppliers IS DISTINCT FROM COALESCE(x.suppliers,'{}');
 -- A product whose rows all moved elsewhere (a brand alias decided since) points to where most of them went.
 UPDATE products p SET merged_into=t.target, updated_at=now()
 FROM (SELECT DISTINCT ON (o.product_id) o.product_id, s.product_id AS target FROM old_links o
  JOIN product_sources s ON s.supplier_item_id=o.supplier_item_id AND s.product_id<>o.product_id
  GROUP BY o.product_id, s.product_id ORDER BY o.product_id, count(*) DESC, s.product_id) t
 WHERE p.id=t.product_id AND p.merged_into IS DISTINCT FROM t.target AND NOT EXISTS (SELECT 1 FROM product_sources s WHERE s.product_id=p.id);
 UPDATE products p SET merged_into=NULL, updated_at=now()
 WHERE p.merged_into IS NOT NULL AND EXISTS (SELECT 1 FROM product_sources s WHERE s.product_id=p.id);
 -- Rows a supplier dropped before they were ever linked (#475) join the existing product of their key, so the storefront
 -- lists that product once (storefront_catalog) and old links redirect. No product, offer or supplier list changes.
 INSERT INTO product_sources(supplier_item_id,product_id)
 SELECT i.id, p.id FROM (SELECT *, supplier_item_brand(supplier,product_data) AS label FROM supplier_items
  WHERE ((supplier='basbug' AND warehouse='MRK') OR supplier IN ('seta','manual') OR (supplier='dinamik' AND stock_data IS NOT NULL))
   AND presence IN ('pending_missing','inactive') AND NOT conflicting) i
 LEFT JOIN supplier_brands sb ON sb.supplier=i.supplier AND sb.label=i.label LEFT JOIN brands b ON b.id=sb.brand_id
 JOIN products p ON p.brand=COALESCE(b.key,product_brand_key(i.label)) AND p.part_number=supplier_item_part_number(i.supplier,i.code,i.product_data)
  AND p.variant=0 AND p.merged_into IS NULL
 WHERE length(p.part_number)>=4 AND NOT EXISTS (SELECT 1 FROM product_sources s WHERE s.supplier_item_id=i.id)
 ON CONFLICT DO NOTHING;
 ANALYZE products; ANALYZE product_sources;
 -- Rows linked to a product with a hidden supplier OEM in this run took its edits (source trigger) only now: their OEM
 -- numbers leave before the SETA references and equivalents below are built (#631). product_equivalence_groups was
 -- counted with them, so its counters can be one run stale in that rare case.
 DELETE FROM product_references r USING commerce_item_overrides ho, product_match_items m
 WHERE ho.supplier_item_id=r.supplier_item_id AND ho.hide_oem AND m.supplier_item_id=r.supplier_item_id
  AND m.supplier IN ('seta','basbug') AND r.kind='oem';
 -- Storefront projection until the store reads products directly: the listed row is the product's own row (else
 -- Başbuğ first, then the lowest code); every Başbuğ/Dinamik/manual row of the product competes on price and stock.
 INSERT INTO product_offers
 WITH offers AS (
  SELECT s.product_id, l.item_id, l.supplier_rank, l.code FROM product_sources s JOIN linkable l ON l.item_id=s.supplier_item_id
  WHERE l.supplier IN ('basbug','dinamik','manual')
 ), ranked AS (
  SELECT item_id, count(*) OVER (PARTITION BY product_id) AS offers,
   first_value(item_id) OVER (PARTITION BY product_id ORDER BY item_id=product_id DESC,supplier_rank,code,item_id) AS primary_id
  FROM offers
 )
 SELECT item_id, primary_id FROM ranked WHERE offers>1;
 ANALYZE product_offers;
 DELETE FROM product_match_candidates;
 DROP TABLE IF EXISTS cand_a, cand_b;
 -- Pairs: Başbuğ-only (a) with Dinamik-only (b), then a manual-list-only product (b) with any Başbuğ/Dinamik product (a).
 -- The b side joins a when accepted (product_merge), so the API supplier's product keeps its identity.
 FOR pairing IN 1..2 LOOP
  DROP TABLE IF EXISTS cand_a, cand_b;
  CREATE TEMP TABLE cand_a ON COMMIT DROP AS SELECT id, brand, part_number, name, regexp_replace(upper(code),'[^A-Z0-9]','','g') AS full_code
  FROM products WHERE merged_into IS NULL AND CASE pairing WHEN 1 THEN suppliers='{basbug}'
   ELSE suppliers && '{basbug,dinamik}' AND NOT suppliers && '{manual}' END;
  CREATE TEMP TABLE cand_b ON COMMIT DROP AS SELECT id, brand, part_number, name, regexp_replace(upper(code),'[^A-Z0-9]','','g') AS full_code
  FROM products WHERE merged_into IS NULL AND suppliers=CASE pairing WHEN 1 THEN '{dinamik}'::text[] ELSE '{manual}'::text[] END;
  ANALYZE cand_a; ANALYZE cand_b;
  INSERT INTO product_match_candidates
  SELECT DISTINCT ON (a,b) a, b, reason, similarity(lower(name_a),lower(name_b)), product_names_conflict(name_a,name_b) FROM (
   SELECT a.id AS a, b.id AS b, 'prefix' AS reason, a.name AS name_a, b.name AS name_b, 1 AS priority FROM cand_a a JOIN cand_b b ON b.brand=a.brand AND b.part_number=a.full_code
   UNION ALL SELECT a.id, b.id, 'prefix', a.name, b.name, 1 FROM cand_a a JOIN cand_b b ON b.brand=a.brand AND a.part_number=b.full_code
   UNION ALL SELECT a.id, b.id, 'leading_zero', a.name, b.name, 2 FROM cand_a a JOIN cand_b b
    ON b.brand=a.brand AND ltrim(b.part_number,'0')=ltrim(a.part_number,'0') AND b.part_number<>a.part_number
   UNION ALL SELECT a.id, b.id, 'suffix', a.name, b.name, 3 FROM cand_a a JOIN cand_b b ON b.brand=a.brand AND left(b.part_number,5)=left(a.part_number,5)
    AND b.part_number<>a.part_number AND length(a.part_number)>=6 AND length(b.part_number)>=6 AND abs(length(a.part_number)-length(b.part_number))<=3
    AND (starts_with(a.part_number,b.part_number) OR starts_with(b.part_number,a.part_number))
    AND product_suffix_verdict(a.brand,a.part_number,b.part_number)<>'different'
  ) c WHERE NOT EXISTS (SELECT 1 FROM product_match_decisions d WHERE d.product_a=c.a AND d.product_b=c.b)
   AND NOT EXISTS (SELECT 1 FROM product_match_decisions d WHERE d.product_a=c.b AND d.product_b=c.a)
  ORDER BY a, b, priority
  ON CONFLICT DO NOTHING;
 END LOOP;
 INSERT INTO product_seta_references
 SELECT DISTINCT ON (k.item_id,r.supplier_item_id) k.item_id, r.supplier_item_id, k.brand, k.part_number
 FROM (
  SELECT supplier_item_id AS item_id, brand, part_number FROM product_match_items WHERE supplier IN ('basbug','dinamik')
  UNION SELECT r.supplier_item_id, r.brand, r.part_number FROM product_references r
  JOIN product_match_items m ON m.supplier_item_id=r.supplier_item_id AND m.supplier IN ('basbug','dinamik')
 ) k JOIN product_references r ON r.brand=k.brand AND r.part_number=k.part_number
 JOIN product_match_items s ON s.supplier_item_id=r.supplier_item_id AND s.supplier='seta'
 ORDER BY k.item_id, r.supplier_item_id, k.brand, k.part_number;
 ANALYZE product_seta_references;
 DELETE FROM product_equivalents;
 INSERT INTO product_equivalents
 WITH item_products AS (
  SELECT s.supplier_item_id AS item_id, s.product_id FROM product_sources s JOIN linkable l ON l.item_id=s.supplier_item_id
 ), refs AS (
  -- Products tied by a reference key: those owning it and those stating it. The largest real groups are ~40 products
  -- (timing belt kits, cabin filters); a key shared by more than 100 would be a generic placeholder.
  SELECT DISTINCT r.brand, r.part_number, ip.product_id FROM product_references r JOIN item_products ip ON ip.item_id=r.supplier_item_id
  JOIN product_equivalence_groups g ON g.brand=r.brand AND g.part_number=r.part_number
  UNION
  SELECT m.brand, m.part_number, ip.product_id FROM product_match_items m JOIN item_products ip ON ip.item_id=m.supplier_item_id
  JOIN product_equivalence_groups g ON g.brand=m.brand AND g.part_number=m.part_number
 ), keyed AS (
  SELECT *, count(*) OVER (PARTITION BY brand,part_number) AS n FROM refs
 ), pairs AS (
  SELECT x.product_id, y.product_id AS equivalent_id, CASE WHEN x.brand='ORIJINAL' THEN 'oem' ELSE 'cross' END AS kind,
   x.brand, x.part_number, 1 AS priority
  FROM keyed x JOIN keyed y ON y.brand=x.brand AND y.part_number=x.part_number AND y.product_id<>x.product_id WHERE x.n<=100
  UNION ALL
  -- SETA equivalents regardless of group size (the store shows them on the product page).
  SELECT ip.product_id, sp.product_id, CASE WHEN r.brand='ORIJINAL' THEN 'oem' ELSE 'cross' END, r.brand, r.part_number, 0
  FROM product_seta_references r JOIN item_products ip ON ip.item_id=r.item_id JOIN item_products sp ON sp.item_id=r.seta_item_id
  UNION ALL
  SELECT sp.product_id, ip.product_id, CASE WHEN r.brand='ORIJINAL' THEN 'oem' ELSE 'cross' END, r.brand, r.part_number, 0
  FROM product_seta_references r JOIN item_products ip ON ip.item_id=r.item_id JOIN item_products sp ON sp.item_id=r.seta_item_id
  UNION ALL
  -- Brand pairs decided as equivalent (same numbering, different product): every shared part number. A trailing HD
  -- (DAYCO's heavy-duty line of the same size: 10PK1725HD) is not part of the numbering.
  SELECT a.id, b.id, 'brand', b.brand, b.part_number, 2
  FROM product_brand_pair_decisions d
  JOIN products a ON a.brand IN (d.brand_a,d.brand_b) AND a.variant=0
  JOIN products b ON b.brand IN (d.brand_a,d.brand_b) AND b.brand<>a.brand AND b.variant=0
   AND regexp_replace(b.part_number,'HD$','')=regexp_replace(a.part_number,'HD$','')
  WHERE d.status='equivalent' AND length(regexp_replace(a.part_number,'HD$',''))>=5
  UNION ALL
  -- Pairs an admin linked by hand; only used when no rule ties them.
  SELECT product_a, product_b, 'manual', p.brand_label, p.part_number, 3 FROM product_equivalent_decisions JOIN products p ON p.id=product_b
  WHERE status='equivalent'
  UNION ALL
  SELECT product_b, product_a, 'manual', p.brand_label, p.part_number, 3 FROM product_equivalent_decisions JOIN products p ON p.id=product_a
  WHERE status='equivalent'
 )
 SELECT DISTINCT ON (product_id,equivalent_id) product_id, equivalent_id, kind, brand, part_number FROM pairs
 WHERE product_id<>equivalent_id AND NOT EXISTS (SELECT 1 FROM product_equivalent_decisions d WHERE d.status='unrelated'
  AND d.product_a=LEAST(product_id,equivalent_id) AND d.product_b=GREATEST(product_id,equivalent_id))
 ORDER BY product_id, equivalent_id, priority, brand, part_number;
 ANALYZE product_equivalents;
 SELECT jsonb_build_object(
  'offer_groups', (SELECT count(DISTINCT primary_id) FROM product_offers),
  'offer_items', (SELECT count(*) FROM product_offers),
  'basbug_dinamik_groups', (SELECT count(*) FROM (SELECT primary_id FROM product_offers o JOIN supplier_items i ON i.id=o.item_id
    GROUP BY primary_id HAVING count(*) FILTER (WHERE i.supplier='basbug')>0 AND count(*) FILTER (WHERE i.supplier='dinamik')>0) g),
  'dinamik_only', (SELECT count(*) FROM commerce_supplier_items i WHERE i.supplier='dinamik'
    AND NOT EXISTS (SELECT 1 FROM product_offers o WHERE o.item_id=i.id AND o.primary_id IN (SELECT o2.item_id FROM product_offers o2 JOIN supplier_items b ON b.id=o2.item_id AND b.supplier='basbug'))),
  'products', (SELECT count(*) FROM products),
  'listed_products', (SELECT count(DISTINCT product_id) FROM product_sources s JOIN linkable l ON l.item_id=s.supplier_item_id),
  'multi_source_products', (SELECT count(*) FROM (SELECT product_id FROM product_sources s JOIN linkable l ON l.item_id=s.supplier_item_id
    GROUP BY product_id HAVING count(*)>1) x),
  'manual_sources', (SELECT count(*) FROM product_sources WHERE method='manual'),
  'merged_products', (SELECT count(*) FROM products WHERE merged_into IS NOT NULL),
  'product_equivalents', (SELECT count(*) FROM product_equivalents),
  'match_candidates', (SELECT count(*) FROM product_match_candidates),
  'pending_brands', (SELECT count(DISTINCT brand_id) FROM supplier_brands WHERE method='auto'),
  'new_brands', (SELECT count(*) FROM (SELECT brand_id FROM supplier_brands GROUP BY brand_id HAVING bool_and(method='auto')) b),
  'brand_merge_suggestions', (SELECT count(*) FROM brand_merge_suggestions),
  'seta_linked_items', (SELECT count(DISTINCT seta_item_id) FROM product_seta_references),
  'seta_linked_products', (SELECT count(DISTINCT item_id) FROM product_seta_references),
  'items', (SELECT count(*) FROM product_match_items),
  'groups', (SELECT count(*) FROM product_match_groups),
  'cross_supplier_groups', (SELECT count(*) FROM product_match_groups WHERE cardinality(suppliers)>1),
  'duplicate_groups', (SELECT count(*) FROM product_match_groups WHERE cardinality(suppliers)=1),
  'grouped_items', (SELECT COALESCE(sum(members),0) FROM product_match_groups),
  'references', (SELECT count(*) FROM product_references),
  'oem_references', (SELECT count(*) FROM product_references WHERE kind='oem'),
  'referenced_items', (SELECT count(DISTINCT r.supplier_item_id) FROM product_references r
    JOIN product_match_items m ON m.brand=r.brand AND m.part_number=r.part_number),
  'equivalence_groups', (SELECT count(*) FROM product_equivalence_groups),
  'cross_supplier_equivalence_groups', (SELECT count(*) FROM product_equivalence_groups WHERE cardinality(suppliers)>1),
  'equivalent_items', (SELECT count(DISTINCT supplier_item_id) FROM (
    SELECT r.supplier_item_id FROM product_references r JOIN product_equivalence_groups g USING(brand,part_number)
    UNION ALL SELECT m.supplier_item_id FROM product_match_items m JOIN product_equivalence_groups g USING(brand,part_number)) x)
 ) INTO result;
 INSERT INTO product_match_runs(started_at,completed_at,stats) VALUES(started,clock_timestamp(),result);
 RETURN result;
END $$;
