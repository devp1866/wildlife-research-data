#!/usr/bin/env bash
set -euo pipefail

# End-to-end health and smoke check for a running stack (API + ML + Web).
# Set SKIP_READY_CHECK=1 only in CI runs that use placeholder Supabase credentials.
API_URL="${API_URL:-http://127.0.0.1:3001}"
WEB_URL="${WEB_URL:-http://127.0.0.1:3000}"
SKIP_READY_CHECK="${SKIP_READY_CHECK:-0}"

echo "Waiting for API /health..."
api_ok=0
for i in $(seq 1 30); do
  if curl -fsS "${API_URL}/health" >/dev/null; then
    if [ "${SKIP_READY_CHECK}" = "1" ] || curl -fsS "${API_URL}/ready" >/dev/null; then
      echo "API health check OK (SKIP_READY_CHECK=${SKIP_READY_CHECK})"
      api_ok=1
      break
    fi
  fi
  sleep 2
done

if [ "${api_ok}" -ne 1 ]; then
  echo "API health/ready check timed out" >&2
  exit 1
fi

echo "Checking /.well-known/cert-public-key..."
curl -fsS "${API_URL}/.well-known/cert-public-key" | grep -q "Ed25519"

echo "Checking Web HTTP 200..."
WEB_CODE=$(curl -s -o /dev/null -w "%{http_code}" "${WEB_URL}/")
if [ "${WEB_CODE}" -ne 200 ]; then
  echo "Web check failed with HTTP ${WEB_CODE}" >&2
  exit 1
fi

echo "Smoke checks passed."
