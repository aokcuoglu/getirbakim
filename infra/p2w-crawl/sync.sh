#!/usr/bin/env bash
# Operator helper of the VPS crawl (#1521): status / replan / seed (docs/product-enrichment.md, "VPS'te tarama").
# Needs P2W_VPS_SSH (e.g. root@host); replan and seed also need DATABASE_URL: a database that holds the parts2world
# schema (replan: the vehicle catalog too), e.g. dev RDS through `npm run db:tunnel:dev`. Both come from the
# environment or .env.local. Routine VPS -> AWS transfer is not this script: the VPS exporter and the AWS
# p2w-catalog-import schedule do it (#1569).
# P2W_VPS_SSH=local runs the container's docker exec on this machine instead of over ssh (tests against a throwaway stack).
# replan needs psql >= 11 on this machine (ROW_COUNT variable); seed needs pg_dump not older than the target server.
# replan and seed refuse a production target (see refuse_production); P2W_ALLOW_PRODUCTION=1 overrides on purpose.
# The VPS database is the source of truth for crawl state; the target is a mirror. Articles are never deleted in
# the target (article_matches references them with ON DELETE CASCADE).
set -euo pipefail
cd "$(dirname "$0")/../.."

case "${1:-}" in
 status|push-plan) required=(P2W_VPS_SSH) ;;
 replan|seed) required=(DATABASE_URL P2W_VPS_SSH) ;;
 *) echo "Usage: sync.sh status|push-plan|replan|seed" >&2; exit 1 ;;
esac
for name in "${required[@]}"; do
 if [ -z "${!name:-}" ] && [ -f .env.local ]; then
  value=$(grep -E "^${name}=" .env.local | tail -n 1 | cut -d= -f2- || true)
  value=${value%\"}; value=${value#\"}; value=${value%\'}; value=${value#\'}
  [ -n "$value" ] && export "$name=$value"
 fi
 [ -n "${!name:-}" ] || { echo "$name is not set (environment or .env.local)" >&2; exit 1; }
done

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Runs a command in the VPS postgres container. Only plain words as arguments: ssh joins them and the remote shell
# re-parses them, so every SQL statement goes in on stdin.
remote(){
 if [ "$P2W_VPS_SSH" = local ]; then docker exec -i p2w-crawl-postgres-1 "$@"
 else ssh "$P2W_VPS_SSH" docker exec -i p2w-crawl-postgres-1 "$@"; fi
}
remote_psql(){ remote psql -q -U p2w -d p2w -v ON_ERROR_STOP=1 "$@"; }
local_psql(){ psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 "$@"; }
# The same lists are VEHICLE_CRAWL_COLUMNS/CRAWL_RUNS_COLUMNS in src/modules/enrichment/parts2world-crawl-transfer.ts (the AWS importer, #1569);
# scripts/test-parts2world-crawl-transfer.ts fails when the two drift apart.
# Column lists of the two mirrored tables, in the order the COPY streams them; both sides name them, so the VPS and the target
# column order may differ. Keep in sync with db/parts2world-catalog.sql (a column missing here is reset to its default on each pull, or fails the copy if NOT NULL).
vehicle_crawl_cols='vehicle_type_id,phase,rank,fitments,status,lane,leaf_group_ids,cursor,failed_group_ids,requests,articles_seen,articles_new,last_error,started_at,finished_at,updated_at,group_attempts,consumable_count,consumables_done_at,consumable_retries,consumables_retried_at'
crawl_runs_cols='id,lane,started_at,finished_at,outcome,requests,vehicles_done,articles_new,detail'
# remote_copy <table or (query)>: text-format COPY of the VPS table to stdout.
remote_copy(){ printf 'COPY %s TO STDOUT\n' "$1" | remote_psql -At; }

# replan and seed write into DATABASE_URL (replan rewrites parts2world.*, seed dumps from it), so production must never be the target.
# The URL host is no proof: both tunnels (scripts/aws/db-tunnel.sh, dev-db-tunnel.sh) make it localhost:<port>. Two checks:
# 1. fast path: the production tunnel's default local port 15432 is refused (dev uses 15433).
# 2. the authority is a positive dev marker in the target: the dev refresh writes the dev admin account
#    yonetim@dev.getirbakim.invalid (docs/aws-dev-environment.md) and production never has it. Without the marker the target is
#    refused, unless it has no accounts table at all (a throwaway test database).
# P2W_ALLOW_PRODUCTION=1 skips both; it must be a deliberate, per-command choice.
refuse_production(){
 [ "${P2W_ALLOW_PRODUCTION:-}" = 1 ] && return 0
 local has_table marker
 case "$DATABASE_URL" in
  *:15432|*:15432/*|*:15432\?*) echo "Refusing: DATABASE_URL uses port 15432, the production tunnel's default. Set P2W_ALLOW_PRODUCTION=1 to override." >&2; exit 1 ;;
 esac
 has_table=$(local_psql -At -c "SELECT to_regclass('public.accounts') IS NOT NULL") \
  || { echo "Refusing: could not inspect the target database. Set P2W_ALLOW_PRODUCTION=1 to override." >&2; exit 1; }
 [ "$has_table" = f ] && return 0
 [ "$has_table" = t ] || { echo "Refusing: unexpected answer while inspecting the target database. Set P2W_ALLOW_PRODUCTION=1 to override." >&2; exit 1; }
 marker=$(local_psql -At -c "SELECT EXISTS (SELECT 1 FROM public.accounts WHERE email = 'yonetim@dev.getirbakim.invalid')") \
  || { echo "Refusing: could not inspect the target database. Set P2W_ALLOW_PRODUCTION=1 to override." >&2; exit 1; }
 [ "$marker" = t ] || { echo "Refusing: the target has no dev admin marker (yonetim@dev.getirbakim.invalid), so it may be production. Set P2W_ALLOW_PRODUCTION=1 to override." >&2; exit 1; }
}

seed(){
 refuse_production
 # pg_dump on this machine must not be older than the target server. One transaction: a failure leaves nothing behind.
 # The restore fails when the schema already exists, which is the guard against seeding twice; to redo a seed on purpose,
 # run `DROP SCHEMA parts2world CASCADE` in the VPS database (never in the target) first. Match results and the import
 # log (crawl_imports, AWS's, see db/parts2world-catalog.sql) stay in the target.
 pg_dump "$DATABASE_URL" -Fc -n parts2world --no-owner --no-privileges --exclude-table-data=parts2world.article_matches \
  --exclude-table-data=parts2world.crawl_imports \
  | remote pg_restore -U p2w -d p2w --no-owner --exit-on-error --single-transaction
 # A retired direct (Mac) lane row may still be mirrored as running: queue it again (the cursor stays).
 remote_psql <<'SQL'
UPDATE parts2world.vehicle_crawl SET status='queued',lane=NULL WHERE status='running' AND lane='direct';
SQL
 echo "seeded (running rows of the direct lane re-queued)"
}

# Step one of replan (not a mode of its own since #1647; routine transfer is the AWS import). Mirrors the VPS into the target so the plan ranks rows by their current state.
pull(){
 local dir=$work since since_vehicles
 since=$(local_psql -At -c "SELECT COALESCE(max(first_seen_at)-interval '1 day','epoch'::timestamptz) FROM parts2world.articles")
 # Cutoff for vehicle_categories: only vehicles the VPS touched. Queued rows are skipped because a replan rewrites
 # their updated_at; a vehicle queued again after its consumable pass (#1539) counts by consumables_done_at.
 since_vehicles=$(local_psql -At -c "SELECT COALESCE(GREATEST(max(updated_at) FILTER (WHERE status<>'queued'),max(consumables_done_at))-interval '1 day','epoch'::timestamptz) FROM parts2world.vehicle_crawl")
 remote_copy "(SELECT * FROM parts2world.articles WHERE first_seen_at > '$since')" > "$dir/articles"
 remote_copy "(SELECT vc.* FROM parts2world.vehicle_categories vc JOIN parts2world.vehicle_crawl v USING (vehicle_type_id) WHERE v.updated_at > '$since_vehicles')" > "$dir/vehicle_categories"
 for t in categories article_categories; do remote_copy "parts2world.$t" > "$dir/$t"; done
 remote_copy "(SELECT $vehicle_crawl_cols FROM parts2world.vehicle_crawl)" > "$dir/vehicle_crawl"
 remote_copy "(SELECT $crawl_runs_cols FROM parts2world.crawl_runs)" > "$dir/crawl_runs"
 local_psql -1 <<SQL
CREATE TEMP TABLE t_articles (LIKE parts2world.articles) ON COMMIT DROP;
CREATE TEMP TABLE t_categories (LIKE parts2world.categories) ON COMMIT DROP;
CREATE TEMP TABLE t_article_categories (LIKE parts2world.article_categories) ON COMMIT DROP;
CREATE TEMP TABLE t_vehicle_categories (LIKE parts2world.vehicle_categories) ON COMMIT DROP;
CREATE TEMP TABLE t_vehicle_crawl (LIKE parts2world.vehicle_crawl) ON COMMIT DROP;
CREATE TEMP TABLE t_crawl_runs (LIKE parts2world.crawl_runs) ON COMMIT DROP;
\copy t_articles FROM '$dir/articles'
\copy t_categories FROM '$dir/categories'
\copy t_article_categories FROM '$dir/article_categories'
\copy t_vehicle_categories FROM '$dir/vehicle_categories'
\copy t_vehicle_crawl ($vehicle_crawl_cols) FROM '$dir/vehicle_crawl'
\copy t_crawl_runs ($crawl_runs_cols) FROM '$dir/crawl_runs'
INSERT INTO parts2world.articles SELECT * FROM t_articles ON CONFLICT (article_id) DO NOTHING;
\echo articles inserted: :ROW_COUNT
INSERT INTO parts2world.categories AS c(id,parent_id,name,name_tr,has_childs,updated_at)
 SELECT id,parent_id,name,name_tr,has_childs,updated_at FROM t_categories
 ON CONFLICT (id) DO UPDATE SET parent_id=EXCLUDED.parent_id,name=EXCLUDED.name,has_childs=EXCLUDED.has_childs,
  name_tr=COALESCE(c.name_tr,EXCLUDED.name_tr),updated_at=EXCLUDED.updated_at;
SELECT count(*) AS count FROM t_article_categories t
 WHERE NOT EXISTS (SELECT 1 FROM parts2world.articles a WHERE a.article_id=t.article_id) \gset
\echo article_categories rows without a target article (skipped): :count
INSERT INTO parts2world.article_categories SELECT t.* FROM t_article_categories t JOIN parts2world.articles USING (article_id) ON CONFLICT DO NOTHING;
\echo article_categories inserted: :ROW_COUNT
INSERT INTO parts2world.vehicle_categories SELECT * FROM t_vehicle_categories ON CONFLICT DO NOTHING;
\echo vehicle_categories inserted: :ROW_COUNT
DELETE FROM parts2world.vehicle_crawl v USING t_vehicle_crawl t WHERE v.vehicle_type_id=t.vehicle_type_id;
INSERT INTO parts2world.vehicle_crawl ($vehicle_crawl_cols) SELECT $vehicle_crawl_cols FROM t_vehicle_crawl;
\echo vehicle_crawl mirrored: :ROW_COUNT
DELETE FROM parts2world.crawl_runs r USING t_crawl_runs t WHERE r.id=t.id;
INSERT INTO parts2world.crawl_runs ($crawl_runs_cols) SELECT $crawl_runs_cols FROM t_crawl_runs;
\echo crawl_runs mirrored: :ROW_COUNT
SELECT setval(pg_get_serial_sequence('parts2world.crawl_runs','id'),GREATEST((SELECT max(id) FROM parts2world.crawl_runs),1)) > 0 AS crawl_runs_sequence_ok;
SQL
}

# Pushes the target's plan (vehicle_type_id,phase,rank,fitments, tab separated, on stdin) to the VPS queue.
push_plan(){
 {
  cat <<'SQL'
CREATE TEMP TABLE t_plan (vehicle_type_id integer PRIMARY KEY, phase text NOT NULL, rank integer NOT NULL, fitments integer NOT NULL) ON COMMIT DROP;
COPY t_plan FROM STDIN;
SQL
  cat
  cat <<'SQL'
\.
INSERT INTO parts2world.vehicle_crawl AS v(vehicle_type_id,phase,rank,fitments)
 SELECT * FROM t_plan
 ON CONFLICT (vehicle_type_id) DO UPDATE SET phase=EXCLUDED.phase,rank=EXCLUDED.rank,fitments=EXCLUDED.fitments,updated_at=now()
 WHERE v.status='queued' AND (v.phase,v.rank,v.fitments) IS DISTINCT FROM (EXCLUDED.phase,EXCLUDED.rank,EXCLUDED.fitments);
\echo replan rows inserted or re-ranked: :ROW_COUNT
SQL
 } | remote_psql -1
}

replan(){
 refuse_production
 pull
 npm run -s enrichment:parts2world-catalog -- plan
 # Rows already started or finished on the VPS keep their state; only still-queued ones are re-ranked, new ones start queued.
 local_psql -At -c "COPY (SELECT vehicle_type_id,phase,rank,fitments FROM parts2world.vehicle_crawl) TO STDOUT" | push_plan
}

status(){
 # Per phase: consumable pass pending / consumables-done / queued for the full pass / fully done (#1539).
 remote_psql <<'SQL'
SELECT phase,
 count(*) FILTER (WHERE consumables_done_at IS NULL AND status IN ('queued','running')) AS consumables_pending,
 count(*) FILTER (WHERE consumables_done_at IS NOT NULL) AS consumables_done,
 count(*) FILTER (WHERE status='queued' AND consumables_done_at IS NOT NULL) AS full_queued,
 count(*) FILTER (WHERE status IN ('done','empty')) AS full_done,
 count(*) FILTER (WHERE status='partial') AS partial,
 count(*) FILTER (WHERE status='running') AS running,
 count(*) FILTER (WHERE consumable_retries>0) AS consumables_retried
 FROM parts2world.vehicle_crawl GROUP BY phase ORDER BY phase;
SELECT phase,status,COALESCE(lane,'-') AS lane,count(*) FROM parts2world.vehicle_crawl GROUP BY 1,2,3 ORDER BY 1,2,3;
SELECT id,lane,started_at,finished_at,outcome,requests,vehicles_done,articles_new,left(detail,80) AS detail FROM parts2world.crawl_runs ORDER BY id DESC LIMIT 3;
SQL
}

case "${1:-}" in
 seed) seed ;;
 replan) replan ;;
 push-plan) push_plan ;;
 status) status ;;
 *) echo "Usage: sync.sh status|push-plan|replan|seed" >&2; exit 1 ;;
esac
