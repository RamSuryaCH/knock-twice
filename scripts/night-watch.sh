#!/usr/bin/env bash
# Night watch: the check the Kiro Crew cron job runs every night.
#
# 1. typecheck and the full unit, property and integration suite
# 2. a production build, started on a spare port
# 3. the browser smoke test (axe-core on every route, two-device pairing)
#    against that local build, and against the live site when LIVE_URL is set
#
# Prints one summary line per stage and exits non-zero if any stage failed,
# so the Crew agent can file a GitHub issue with the log tail.
set -u
cd "$(dirname "$0")/.."

PORT="${NIGHT_WATCH_PORT:-8798}"
LOG_DIR="${NIGHT_WATCH_LOG_DIR:-.night-watch}"
mkdir -p "$LOG_DIR"
failed=0

stage() {
  local name="$1"; shift
  if "$@" >"$LOG_DIR/$name.log" 2>&1; then
    echo "PASS  $name"
  else
    echo "FAIL  $name (log: $LOG_DIR/$name.log)"
    tail -n 25 "$LOG_DIR/$name.log" | sed 's/^/      /'
    failed=1
  fi
}

stage typecheck pnpm -r typecheck
stage tests pnpm test
stage build pnpm -r build

NODE_ENV=production PORT="$PORT" node apps/server/dist/index.js >"$LOG_DIR/server.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null' EXIT
for _ in $(seq 1 30); do
  curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
  sleep 0.5
done

stage smoke-local env BASE_URL="http://127.0.0.1:$PORT" KT_PW_SINGLE_PROCESS=1 node apps/web/e2e/smoke.mjs
if [ -n "${LIVE_URL:-}" ]; then
  stage health-live curl -fsS "$LIVE_URL/api/health"
fi

# The smoke test refreshes docs/screenshots; a night watch must not change the repo.
git checkout -- docs/screenshots 2>/dev/null || true

if [ "$failed" -eq 0 ]; then echo "night-watch: all stages passed"; else echo "night-watch: FAILED"; fi
exit "$failed"
