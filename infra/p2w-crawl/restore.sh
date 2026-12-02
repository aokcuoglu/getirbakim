#!/usr/bin/env bash
# Rebuilds the VPS parts2world crawl database from the S3 exports (#1648, docs/product-enrichment.md, "Yedek ve geri yükleme").
#   restore.sh fetch                 operator machine: streams the newest full export and every later export from S3 to the
#                                    VPS (nothing lands on this machine's disk). Needs P2W_EXPORT_BUCKET, P2W_VPS_SSH and an
#                                    AWS identity that can read the bucket (AWS_PROFILE, default getirbakim-prod).
#   restore.sh apply <dir>           on the VPS, against a running, empty postgres: applies db/parts2world-catalog.sql, then
#                                    imports the full export and each later export in order through the exporter container.
# P2W_RESTORE_SCHEMA (default parts2world) targets another schema for a restore drill. apply refuses a schema that already
# has articles. The restore point is the newest export, at most about six hours behind.
set -euo pipefail

prefix=p2w-crawl/exports
vps_dir=/opt/p2w-crawl/restore

usage() { echo "usage: restore.sh fetch | restore.sh apply <dir>" >&2; exit 64; }

# Export ids newest first; sorted ids are timestamps, so the lexical order is the time order.
fetch() {
  local bucket=${P2W_EXPORT_BUCKET:?P2W_EXPORT_BUCKET required} ssh_target=${P2W_VPS_SSH:?P2W_VPS_SSH required}
  export AWS_PROFILE=${AWS_PROFILE:-getirbakim-prod}
  local ids=() full=""
  while read -r id; do ids+=("$id"); done < <(aws s3api list-objects-v2 --bucket "$bucket" --prefix "$prefix/" --delimiter / \
    --query 'CommonPrefixes[].Prefix' --output text | tr '\t' '\n' | sed "s#^$prefix/##; s#/\$##" | sort -r)
  for id in "${ids[@]}"; do
    if aws s3 cp "s3://$bucket/$prefix/$id/manifest.json" - 2> /dev/null | grep -q '"kind":"full"'; then full=$id; break; fi
  done
  [ -n "$full" ] || { echo "no full export in s3://$bucket/$prefix/" >&2; exit 1; }
  echo "restoring from full export $full"
  for id in "${ids[@]}"; do
    # Ids sorted newest first: take the full export and everything newer; an id without a manifest is an unfinished upload.
    [[ "$id" < "$full" ]] && continue
    aws s3 cp "s3://$bucket/$prefix/$id/manifest.json" - > /dev/null 2>&1 || { echo "skip $id (no manifest)"; continue; }
    aws s3api list-objects-v2 --bucket "$bucket" --prefix "$prefix/$id/" --query 'Contents[].Key' --output text | tr '\t' '\n' | while read -r key; do
      # shellcheck disable=SC2029 # the target path is meant to expand on this side
      aws s3 cp "s3://$bucket/$key" - | ssh "$ssh_target" "install -D -m 644 /dev/stdin '$vps_dir/$key'"
    done
  done
  echo "fetched to $ssh_target:$vps_dir; next: restore.sh apply $vps_dir (on the VPS)"
}

apply() {
  local dir=${1:?directory required} container=${P2W_PG_CONTAINER:-p2w-crawl-postgres-1} schema=${P2W_RESTORE_SCHEMA:-parts2world}
  local repo; repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
  dir=$(cd "$dir" && pwd)
  local psql=(docker exec -i "$container" psql -U p2w -d p2w -v ON_ERROR_STOP=1 -qAt)
  if [ "$("${psql[@]}" -c "select coalesce(to_regclass('$schema.articles')::text,'') <> '' and exists (select 1 from $schema.articles)" 2> /dev/null || echo f)" = t ]; then
    echo "$schema.articles already has rows; refusing to restore into it" >&2; exit 1
  fi
  sed "s/parts2world/$schema/g" "$repo/db/parts2world-catalog.sql" | "${psql[@]}" > /dev/null
  chmod -R a+rX "$dir"   # the image runs as USER node
  local ids=() full=""
  while read -r id; do ids+=("$id"); done < <(find "$dir/$prefix" -mindepth 2 -maxdepth 2 -name manifest.json | sed "s#/manifest.json\$##; s#.*/##" | sort)
  for id in "${ids[@]}"; do grep -q '"kind":"full"' "$dir/$prefix/$id/manifest.json" && full=$id; done
  [ -n "$full" ] || { echo "no full export under $dir/$prefix" >&2; exit 1; }
  for id in "${ids[@]}"; do
    [[ "$id" < "$full" ]] && continue
    docker compose -p p2w-crawl --env-file /opt/p2w-crawl/.env -f "$repo/infra/p2w-crawl/compose.yml" --profile export run --rm -T --no-deps \
      -v "$dir":/restore:ro -e P2W_TRANSFER_SCHEMA="$schema" exporter \
      node --conditions=react-server --import tsx scripts/parts2world-crawl-transfer.ts import --dir /restore --export "$id"
  done
  for table in articles article_categories categories vehicle_categories vehicle_crawl crawl_runs; do
    echo "$schema.$table: $("${psql[@]}" -c "select count(*) from $schema.$table")"
  done
}

case "${1:-}" in
  fetch) fetch ;;
  apply) apply "${2:-}" ;;
  *) usage ;;
esac
