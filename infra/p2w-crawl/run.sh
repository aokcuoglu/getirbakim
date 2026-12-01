#!/bin/sh
# Supervisor of the VPS crawler (#1521): runs `crawl --lane $P2W_LANE` (default vps; vps2 = second IPv4, #1547), pauses
# after it ends, runs it again.
# Exit 0 (queue empty, skipped, or stopped) -> P2W_IDLE_SECONDS (default 3600); 2 (outage, failure) -> P2W_RETRY_SECONDS
# (default 1800); 3 (blocked by HTTP 403/429/503) -> P2W_BLOCKED_SECONDS (default 21600 = 6 h), doubling per consecutive
# block up to 24 h, reset by a successful run. SIGTERM is forwarded to the crawl, which finishes its current request (outcome `stopped`).
child=
stopping=
blocked_pause=
forward(){
 stopping=1
 [ -n "$child" ] && kill -TERM "$child" 2>/dev/null
}
trap forward TERM INT

while [ -z "$stopping" ]; do
 node --conditions=react-server --import tsx scripts/parts2world-catalog.ts crawl --lane "${P2W_LANE:-vps}" --phase "${P2W_PHASE:-all}" &
 child=$!
 wait "$child"
 code=$?
 # wait returns early (>128) when the trap fires; wait again for the real exit status.
 while kill -0 "$child" 2>/dev/null; do wait "$child"; code=$?; done
 child=
 [ -n "$stopping" ] && break
 if [ "$code" -eq 0 ]; then blocked_pause=; pause=${P2W_IDLE_SECONDS:-3600}
 elif [ "$code" -eq 3 ]; then
  if [ -z "$blocked_pause" ]; then blocked_pause=${P2W_BLOCKED_SECONDS:-21600}; else blocked_pause=$((blocked_pause*2)); fi
  [ "$blocked_pause" -gt 86400 ] && blocked_pause=86400
  pause=$blocked_pause
 else pause=${P2W_RETRY_SECONDS:-1800}; fi
 echo "crawl exited with code $code; next run in ${pause}s"
 sleep "$pause" &
 child=$!
 wait "$child"
 kill "$child" 2>/dev/null
 child=
done
