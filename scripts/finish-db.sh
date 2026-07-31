#!/usr/bin/env bash
set -euo pipefail
cd /home/deploy/fitapp

DB_URL='postgresql://postgres:D4k1sh1m3t%40@db.qfzotvyifowppsthpxao.supabase.co:5432/postgres'
sed -i "s|^DATABASE_URL=.*|DATABASE_URL=${DB_URL}|" .env

# Recreate server so it picks up DATABASE_URL (compose v1 bug: use rm + up)
docker rm -f fitapp_server_1 2>/dev/null || true
docker-compose -f docker-compose.tunnel.yml up -d server
sleep 6

echo "== health =="
curl -sS http://127.0.0.1:3080/health
echo

echo "== setup.mjs =="
# Prefer running setup on host if node available; else inside a one-off container with env
if command -v node >/dev/null 2>&1; then
  export $(grep -v '^#' .env | xargs -d '\n')
  node scripts/setup.mjs
else
  docker-compose -f docker-compose.tunnel.yml run --rm --no-deps \
    -e DATABASE_URL="$DB_URL" \
    -e SUPABASE_URL="$(grep '^SUPABASE_URL=' .env | cut -d= -f2-)" \
    -e SUPABASE_SERVICE_ROLE_KEY="$(grep '^SUPABASE_SERVICE_ROLE_KEY=' .env | cut -d= -f2-)" \
    -e TELEGRAM_BOT_TOKEN="$(grep '^TELEGRAM_BOT_TOKEN=' .env | cut -d= -f2-)" \
    -e TELEGRAM_WEBHOOK_SECRET="$(grep '^TELEGRAM_WEBHOOK_SECRET=' .env | cut -d= -f2-)" \
    -e PUBLIC_URL="$(grep '^PUBLIC_URL=' .env | cut -d= -f2-)" \
    -e STRIPE_SECRET_KEY="$(grep '^STRIPE_SECRET_KEY=' .env | cut -d= -f2-)" \
    -e STRIPE_WEBHOOK_SECRET="$(grep '^STRIPE_WEBHOOK_SECRET=' .env | cut -d= -f2-)" \
    -e OPENROUTER_API_KEY="$(grep '^OPENROUTER_API_KEY=' .env | cut -d= -f2-)" \
    server node scripts/setup.mjs
fi
