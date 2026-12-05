-- Verified-purchase product reviews (#1716). One review per delivered order line; nothing is shown in the store until
-- an admin approves it. `product_id` is the order line's key, a supplier item id (commerce_order_items.product_id).
-- The master product is resolved at read time through product_sources; `master_product_id` (#1728) keeps the master the
-- item belonged to when the review was approved, used only once the item's product_sources link is gone (a deleted
-- supplier row), so its reviews stay on the product's page.
CREATE TABLE IF NOT EXISTS product_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL, product_id uuid NOT NULL,
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
 title text NOT NULL DEFAULT '' CHECK(char_length(title)<=80),
 body text NOT NULL DEFAULT '' CHECK(char_length(body)<=2000),
 -- The masked name, snapshotted at submission: later account or order changes never alter it.
 display_name text NOT NULL CHECK(char_length(display_name) BETWEEN 1 AND 60),
 show_first_name boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 reject_reason text CHECK(char_length(reject_reason)<=500),
 moderated_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
 moderated_at timestamptz,
 -- Set when the rejection e-mail (#1721) went out; NULL on a rejected row = the buyer has not been told yet. Never
 -- touches updated_at (the moderation version check).
 reject_notified_at timestamptz,
 -- The item's master product at approval (#1728); see the header and the guarded block below.
 master_product_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(order_id,product_id),
 FOREIGN KEY(order_id,product_id) REFERENCES commerce_order_items(order_id,product_id),
 CHECK((status='pending')=(moderated_at IS NULL))
);
-- reject_notified_at on a table created before #1721: added only when missing (ADD COLUMN IF NOT EXISTS locks the table
-- even as a no-op). Rejections made before it are marked as told once, so they are never mailed retroactively.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='product_reviews'::regclass AND attname='reject_notified_at' AND NOT attisdropped) THEN
  ALTER TABLE product_reviews ADD COLUMN reject_notified_at timestamptz;
  UPDATE product_reviews SET reject_notified_at=moderated_at WHERE status='rejected';
 END IF;
END $$;
-- Submission and moderation history; actor NULL = the buyer.
CREATE TABLE IF NOT EXISTS product_review_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 review_id uuid NOT NULL REFERENCES product_reviews(id) ON DELETE CASCADE,
 action text NOT NULL CHECK(action IN ('submitted','edited','approved','rejected')),
 actor uuid REFERENCES accounts(id) ON DELETE SET NULL,
 reason text,
 created_at timestamptz NOT NULL DEFAULT now()
);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_reviews'::regclass AND c.relname='product_reviews_status_idx') THEN
  CREATE INDEX product_reviews_status_idx ON product_reviews(status,created_at DESC,id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_reviews'::regclass AND c.relname='product_reviews_product_idx') THEN
  CREATE INDEX product_reviews_product_idx ON product_reviews(product_id) WHERE status='approved';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_review_events'::regclass AND c.relname='product_review_events_review_idx') THEN
  CREATE INDEX product_review_events_review_idx ON product_review_events(review_id,id);
 END IF;
END $$;
-- master_product_id (#1728) on a table created before it: plain uuid without FK (products are never deleted, only merged;
-- the read follows merged_into). Added only when missing; approved reviews take their item's current master once. The
-- backfill never touches updated_at (the moderation version check).
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='product_reviews'::regclass AND attname='master_product_id' AND NOT attisdropped) THEN
  ALTER TABLE product_reviews ADD COLUMN master_product_id uuid;
  -- Fixtures that load this file without the catalog (scripts/test-order-email.ts) have no product_sources.
  IF to_regclass('product_sources') IS NOT NULL THEN
   UPDATE product_reviews r SET master_product_id=s.product_id FROM product_sources s WHERE s.supplier_item_id=r.product_id AND r.status='approved';
  END IF;
 END IF;
END $$;
-- The read's second arm (approved reviews of a master whose item lost its link) and its merged_into step (#1728). The
-- products index is built CONCURRENTLY by scripts/setup-concurrent-indexes.ts before the schema transaction (products is
-- large and write-hot); the guarded block below then finds it.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='product_reviews'::regclass AND c.relname='product_reviews_master_idx') THEN
  CREATE INDEX product_reviews_master_idx ON product_reviews(master_product_id) WHERE status='approved' AND master_product_id IS NOT NULL;
 END IF;
 IF to_regclass('products') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid=to_regclass('products') AND c.relname='products_merged_into_idx') THEN
  CREATE INDEX products_merged_into_idx ON products(merged_into) WHERE merged_into IS NOT NULL;
 END IF;
END $$;
