#!/usr/bin/env bash
# Nightly backup of the VPS parts2world crawl database (#1545), run on the VPS host from cron (docs/product-enrichment.md,
# "VPS'te tarama"). The VPS database is the only source of truth for crawl state and the raw catalog copy, so a lost
# volume or disk would mean re-crawling weeks of requests. Writes a custom-format pg_dump to a temp file, checks that
# pg_restore can read its table of contents, then renames it; keeps the newest P2W_BACKUP_KEEP files (count, not age, so
# a run of failed nights never deletes the last good dumps). No off-host copy is kept (owner decision, 2026-12-01); the
# backup and restore path is tracked in #1648.
set -euo pipefail

dir=${P2W_BACKUP_DIR:-/opt/p2w-crawl/backups}
keep=${P2W_BACKUP_KEEP:-7}
container=${P2W_PG_CONTAINER:-p2w-crawl-postgres-1}

install -d -m 700 "$dir"
out="$dir/p2w-$(date +%Y%m%d-%H%M%S).dump"
tmp="$out.partial"
trap 'rm -f "$tmp"' EXIT

docker exec "$container" pg_dump -U p2w -d p2w -Fc > "$tmp"
docker exec -i "$container" pg_restore --list < "$tmp" > /dev/null
chmod 600 "$tmp"
mv "$tmp" "$out"

# Newest first; everything after the first $keep goes. Names carry no spaces.
ls -1t "$dir"/p2w-*.dump | tail -n +"$((keep + 1))" | while read -r old; do rm -f "$old"; done

echo "$(date -Is) backup ok: $out ($(du -h "$out" | cut -f1)); kept $(ls -1 "$dir"/p2w-*.dump | wc -l | tr -d ' ')"
