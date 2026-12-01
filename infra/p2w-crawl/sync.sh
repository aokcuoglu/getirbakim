#!/usr/bin/env bash
# Mac-side helper of the VPS crawl (#1521): seed / pull / replan / status / backup-pull (docs/product-enrichment.md,
# "VPS'te tarama").
# Needs DATABASE_URL (local main database) and P2W_VPS_SSH (e.g. root@host), from the environment or .env.local.
# P2W_VPS_SSH=local runs the container's docker exec on this machine instead of over ssh (tests against a throwaway stack).
# Needs psql >= 11 locally (ROW_COUNT variable). The VPS database is the source of truth for crawl state; the local one is
# a mirror. Articles are never deleted locally (article_matches references them with ON DELETE CASCADE).
set -euo pipefail
cd "$(dirname "$0")/../.."

for name in DATABASE_URL P2W_VPS_SSH; do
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
# Column lists of the two mirrored tables, in the order the COPY streams them; both sides name them, so the VPS and the local
# column order may differ. Keep in sync with db/parts2world-catalog.sql (a column missing here is reset to its default on each pull, or fails the copy if NOT NULL).
vehicle_crawl_cols='vehicle_type_id,phase,rank,fitments,status,lane,leaf_group_ids,cursor,failed_group_ids,requests,articles_seen,articles_new,last_error,started_at,finished_at,updated_at,group_attempts,consumable_count,consumables_done_at,consumable_retries,consumables_retried_at'
crawl_runs_cols='id,lane,started_at,finished_at,outcome,requests,vehicles_done,articles_new,detail'
# remote_copy <table or (query)>: text-format COPY of the VPS table to stdout.
remote_copy(){ printf 'COPY %s TO STDOUT\n' "$1" | remote_psql -At; }

seed(){
 # Local pg_dump must not be older than the local server. One transaction: a failure leaves nothing behind. The restore
 # fails when the schema already exists, which is the guard against seeding twice; to redo a seed on purpose, run
 # `DROP SCHEMA parts2world CASCADE` in the VPS database (never locally) first. Match results are local only.
 pg_dump "$DATABASE_URL" -Fc -n parts2world --no-owner --no-privileges --exclude-table-data=parts2world.article_matches \
  | remote pg_restore -U p2w -d p2w --no-owner --exit-on-error --single-transaction
 # The Mac's direct lane may have left a running vehicle behind: queue it again (the cursor stays).
 remote_psql <<'SQL'
UPDATE parts2world.vehicle_crawl SET status='queued',lane=NULL WHERE status='running' AND lane='direct';
SQL
 echo "seeded (running rows of the direct lane re-queued)"
}

pull(){
 local dir=$work since since_vehicles
 since=$(local_psql -At -c "SELECT COALESCE(max(first_seen_at)-interval '1 day','epoch'::timestamptz) FROM parts2world.articles")
 # Cutoff for vehicle_categories: only vehicles the VPS touched. Queued rows are skipped because a local replan rewrites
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
\echo article_categories rows without a local article (skipped): :count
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

# Pushes the local plan (vehicle_type_id,phase,rank,fitments, tab separated, on stdin) to the VPS queue.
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

backup_pull(){
 # Off-host copy of the nightly VPS dump (#1545, infra/p2w-crawl/backup.sh). Copies the newest dump into
 # P2W_BACKUP_LOCAL_DIR (default .local/p2w-backups, gitignored), checks it with the local pg_restore (>= the VPS
 # server's major, Homebrew 18) and keeps the newest P2W_BACKUP_LOCAL_KEEP (14). Exits 1 when the newest VPS dump is older
 # than two days (the cron job stopped), after copying it.
 [ "$P2W_VPS_SSH" != local ] || { echo "backup-pull needs a remote P2W_VPS_SSH" >&2; exit 1; }
 local dest=${P2W_BACKUP_LOCAL_DIR:-.local/p2w-backups} keep=${P2W_BACKUP_LOCAL_KEEP:-14} latest stale name
 # The launchd run can start before the network is back after a wake (#1556): wait for the VPS before giving up.
 local tries=${P2W_BACKUP_SSH_TRIES:-10} wait=${P2W_BACKUP_SSH_WAIT:-60} try=1
 until ssh -o BatchMode=yes -o ConnectTimeout=15 "$P2W_VPS_SSH" true 2>/dev/null; do
  [ "$try" -lt "$tries" ] || { echo "VPS unreachable after $tries tries ($P2W_VPS_SSH)" >&2; exit 1; }
  echo "VPS unreachable (try $try/$tries), retrying in ${wait}s" >&2
  try=$((try + 1)); sleep "$wait"
 done
 latest=$(ssh "$P2W_VPS_SSH" 'ls -1t /opt/p2w-crawl/backups/p2w-*.dump 2>/dev/null | head -n 1')
 [ -n "$latest" ] || { echo "no backup on the VPS yet (/opt/p2w-crawl/backups)" >&2; exit 1; }
 stale=$(ssh "$P2W_VPS_SSH" find "$latest" -mmin +2880)
 name=${latest##*/}
 mkdir -p "$dest"
 if [ -f "$dest/$name" ]; then
  echo "already copied: $name"
 else
  scp -q "$P2W_VPS_SSH:$latest" "$dest/$name.partial"
  pg_restore --list "$dest/$name.partial" > /dev/null
  mv "$dest/$name.partial" "$dest/$name"
  echo "$(date '+%Y-%m-%dT%H:%M:%S%z') copied $name ($(du -h "$dest/$name" | cut -f1))"
 fi
 ls -1t "$dest"/p2w-*.dump | tail -n +"$((keep + 1))" | while read -r old; do rm -f "$old"; done
 [ -z "$stale" ] || { echo "newest VPS backup is older than two days: $name (check the VPS cron job)" >&2; exit 1; }
}

case "${1:-}" in
 seed) seed ;;
 pull) pull ;;
 replan) replan ;;
 push-plan) push_plan ;;
 status) status ;;
 backup-pull) backup_pull ;;
 *) echo "Usage: sync.sh seed|pull|replan|status|backup-pull" >&2; exit 1 ;;
esac
