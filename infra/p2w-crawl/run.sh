#!/bin/sh
# Supervisor of the VPS crawler (#1521): runs `crawl --lane vps`, pauses after it ends, runs it again.
# Exit 0 (queue empty, skipped, or stopped) -> P2W_IDLE_SECONDS (default 3600); non-zero (blocked, outage, failure) ->
# P2W_RETRY_SECONDS (default 1800). SIGTERM is forwarded to the crawl, which finishes its current request (outcome `stopped`).
child=
stopping=
forward(){
 stopping=1
 [ -n "$child" ] && kill -TERM "$child" 2>/dev/null
}
trap forward TERM INT

while [ -z "$stopping" ]; do
 node --conditions=react-server --import tsx scripts/parts2world-catalog.ts crawl --lane vps --phase "${P2W_PHASE:-A}" &
 child=$!
 wait "$child"
 code=$?
 # wait returns early (>128) when the trap fires; wait again for the real exit status.
 while kill -0 "$child" 2>/dev/null; do wait "$child"; code=$?; done
 child=
 [ -n "$stopping" ] && break
 if [ "$code" -eq 0 ]; then pause=${P2W_IDLE_SECONDS:-3600}; else pause=${P2W_RETRY_SECONDS:-1800}; fi
 echo "crawl exited with code $code; next run in ${pause}s"
 sleep "$pause" &
 child=$!
 wait "$child"
 kill "$child" 2>/dev/null
 child=
done
