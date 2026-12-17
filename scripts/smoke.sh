#!/usr/bin/env bash
# Starts the production server on a throwaway database and checks that every page and API route responds.
# Usage: npm run build && npm run smoke
set -u
PORT="${PORT:-3300}"
DB="$(mktemp -d)/smoke.db"
DATABASE_PATH="$DB" PORT="$PORT" npx next start > /tmp/smoke-server.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null' EXIT

for _ in $(seq 1 30); do curl -s -o /dev/null "http://localhost:$PORT/api/orders?tenant=1&limit=1" && break; sleep 1; done

fail=0
check() { # path expected_status
  code=$(curl -s -o /tmp/smoke-body.txt -w "%{http_code}" "http://localhost:$PORT$1")
  if [ "$code" = "$2" ]; then echo "ok   $code $1"; else echo "FAIL $code (wanted $2) $1"; fail=1; fi
}
check "/" 200
check "/?tenant=2&days=7" 200
check "/orders" 200
check "/orders?tenant=1&status=rto&method=cod&q=Patel" 200
check "/api/summary?tenant=1&days=30" 200
check "/api/orders?tenant=1&limit=2" 200
check "/api/summary?tenant=99" 404
exit $fail
