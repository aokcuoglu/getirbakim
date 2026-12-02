#!/usr/bin/env bash
# Rebuilds the VPS parts2world crawl database from the S3 exports (#1648, docs/product-enrichment.md, "Yedek ve geri yükleme").
#   restore.sh fetch                 operator machine: streams the newest full export and every later export from S3 to the
#                                    VPS (nothing lands on this machine's disk). Needs P2W_EXPORT_BUCKET, P2W_VPS_SSH and an
#                                    AWS identity that can read the bucket (AWS_PROFILE, default getirbakim-prod).
#   restore.sh apply <dir>           on the VPS, against a running, empty postgres: applies db/parts2world-catalog.sql, then
#                                    imports the full export and each later export in order through the exporter container.
# P2W_RESTORE_SCHEMA (default parts2world) targets another schema for a restore drill. apply refuses a schema that has articles but no import
# record; after a failed import a re-run continues where it stopped (the importer skips imported exports).
# A fully successful apply empties crawl_imports, so a later accidental apply is refused again. The restore point is the newest export, at most about six hours behind.
set -euo pipefail

prefix=p2w-crawl/exports
vps_dir=/opt/p2w-crawl/restore

usage() { echo "usage: restore.sh fetch | restore.sh apply <dir>" >&2; exit 64; }

id_pattern='^[0-9]{8}T[0-9]{6}Z$'

# Export ids newest first; ids are timestamps, so the lexical order is the time order. Anything else under the prefix is ignored.
fetch() {
  local bucket=${P2W_EXPORT_BUCKET:?P2W_EXPORT_BUCKET required} ssh_target=${P2W_VPS_SSH:?P2W_VPS_SSH required}
  export AWS_PROFILE=${AWS_PROFILE:-getirbakim-prod}
  local list; list=$(aws s3 ls "s3://$bucket/$prefix/") || { echo "cannot list s3://$bucket/$prefix/" >&2; exit 1; }
  local ids=() full="" id manifest
  while read -r id; do
    [[ "$id" =~ $id_pattern ]] && ids+=("$id")
  done < <(printf '%s\n' "$list" | sed -n 's#^ *PRE \(.*\)/$#\1#p' | sort -r)
  [ "${#ids[@]}" -gt 0 ] || { echo "no exports in s3://$bucket/$prefix/" >&2; exit 1; }
  for id in "${ids[@]}"; do
    if manifest=$(aws s3 cp "s3://$bucket/$prefix/$id/manifest.json" - 2> /dev/null) && [[ $manifest == *'"kind":"full"'* ]]; then full=$id; break; fi
  done
  [ -n "$full" ] || { echo "no full export in s3://$bucket/$prefix/" >&2; exit 1; }
  echo "restoring from full export $full"
  for id in "${ids[@]}"; do
    # Ids are sorted newest first: take the full export and everything newer; an id without a manifest is an unfinished upload.
    [[ "$id" < "$full" ]] && continue
    aws s3 cp "s3://$bucket/$prefix/$id/manifest.json" - > /dev/null 2>&1 || { echo "skip $id (no manifest)"; continue; }
    local keys; keys=$(aws s3api list-objects-v2 --bucket "$bucket" --prefix "$prefix/$id/" --query 'Contents[].Key' --output text) \
      || { echo "cannot list $id" >&2; exit 1; }
    printf '%s\n' "$keys" | tr '\t' '\n' | while read -r key; do
      # shellcheck disable=SC2029 # the target path is meant to expand on this side
      aws s3 cp "s3://$bucket/$key" - | ssh "$ssh_target" "install -D -m 644 /dev/stdin '$vps_dir/$key'"
    done
  done
  echo "fetched to $ssh_target:$vps_dir; next: restore.sh apply $vps_dir (on the VPS)"
}

apply() {
  local dir=${1:?directory required} container=${P2W_PG_CONTAINER:-p2w-crawl-postgres-1} schema=${P2W_RESTORE_SCHEMA:-parts2world}
  [[ "$schema" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "invalid P2W_RESTORE_SCHEMA: $schema" >&2; exit 1; }
  local repo; repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
  dir=$(cd "$dir" && pwd)
  chmod -R a+rX "$dir"   # the image runs as USER node

  # The export chain in <dir>: the newest full export and everything after it. Checked before anything is written.
  local ids=() full="" id
  while read -r id; do
    [[ "$id" =~ $id_pattern ]] && ids+=("$id")
  done < <(find "$dir/$prefix" -mindepth 2 -maxdepth 2 -name manifest.json | sed "s#/manifest.json\$##; s#.*/##" | sort)
  [ "${#ids[@]}" -gt 0 ] || { echo "no exports under $dir/$prefix" >&2; exit 1; }
  for id in "${ids[@]}"; do grep -q '"kind":"full"' "$dir/$prefix/$id/manifest.json" && full=$id; done
  [ -n "$full" ] || { echo "no full export under $dir/$prefix" >&2; exit 1; }

  local psql=(docker exec -i "$container" psql -U p2w -d p2w -v ON_ERROR_STOP=1 -qAt)
  # Refuse a schema that holds articles but no import record; a partial restore has crawl_imports rows, so a re-run resumes.
  local exists has_articles="f" imports=0
  exists=$("${psql[@]}" -c "select to_regclass('$schema.articles') is not null") || { echo "psql failed (is $container running?)" >&2; exit 1; }
  case "$exists" in
    t) has_articles=$("${psql[@]}" -c "select exists (select 1 from $schema.articles)") || { echo "psql failed" >&2; exit 1; } ;;
    f) ;;
    *) echo "unexpected psql output: $exists" >&2; exit 1 ;;
  esac
  [[ "$has_articles" == [tf] ]] || { echo "unexpected psql output: $has_articles" >&2; exit 1; }
  if [ "$has_articles" = t ]; then
    imports=$("${psql[@]}" -c "select case when to_regclass('$schema.crawl_imports') is null then 0 else (select count(*) from $schema.crawl_imports) end") \
      || { echo "psql failed" >&2; exit 1; }
    [[ "$imports" =~ ^[0-9]+$ ]] || { echo "unexpected psql output: $imports" >&2; exit 1; }
    [ "$imports" -gt 0 ] || { echo "$schema.articles already has rows and no import record; refusing to restore into it" >&2; exit 1; }
    echo "resuming: $imports export(s) already imported into $schema"
  fi
  sed "s/parts2world/$schema/g" "$repo/db/parts2world-catalog.sql" | "${psql[@]}" > /dev/null
  for id in "${ids[@]}"; do
    [[ "$id" < "$full" ]] && continue
    docker compose -p p2w-crawl --env-file /opt/p2w-crawl/.env -f "$repo/infra/p2w-crawl/compose.yml" --profile export run --rm -T --no-deps \
      -v "$dir":/restore:ro -e P2W_TRANSFER_SCHEMA="$schema" exporter \
      node --conditions=react-server --import tsx scripts/parts2world-crawl-transfer.ts import --dir /restore --export "$id"
  done
  for table in articles article_categories categories vehicle_categories vehicle_crawl crawl_runs; do
    echo "$schema.$table: $("${psql[@]}" -c "select count(*) from $schema.$table")"
  done
  # Only a fully successful restore gets here: emptying the import log re-arms the guard above, so a later accidental apply is refused.
  "${psql[@]}" -c "truncate $schema.crawl_imports" > /dev/null
  echo "restore complete; $schema.crawl_imports emptied so a repeated apply is refused"
}

case "${1:-}" in
  fetch) fetch ;;
  apply) apply "${2:-}" ;;
  *) usage ;;
esac
