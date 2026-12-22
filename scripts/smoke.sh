#!/usr/bin/env bash
set -euo pipefail

# End-to-end health, API privacy, certificate, and DB audit smoke check.
# Requires a running stack (Supabase + Redis + MinIO + ML + API + Worker + Web).
API_URL="${API_URL:-http://127.0.0.1:3001}"
WEB_URL="${WEB_URL:-http://127.0.0.1:3000}"

echo "Waiting for API /health and /ready..."
api_ok=0
for i in $(seq 1 45); do
  if curl -fsS "${API_URL}/health" >/dev/null && curl -fsS "${API_URL}/ready" >/dev/null; then
    echo "API /health and /ready OK"
    api_ok=1
    break
  fi
  sleep 2
done

if [ "${api_ok}" -ne 1 ]; then
  echo "API /health or /ready check timed out" >&2
  curl -i -s "${API_URL}/ready" || true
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

if [ "${RUN_E2E:-1}" = "1" ]; then
  echo "Running full E2E verification (scripts/e2e-smoke.mjs)..."
  node scripts/e2e-smoke.mjs
fi

echo "Smoke checks passed."
