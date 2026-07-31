#!/usr/bin/env bash
set -euo pipefail
cd /home/deploy/fitapp

TUNNEL="https://newfoundland-des-monitoring-swing.trycloudflare.com"

sed -i "s|^PUBLIC_URL=.*|PUBLIC_URL=${TUNNEL}|" .env
sed -i "s|^NEXT_PUBLIC_API_URL=.*|NEXT_PUBLIC_API_URL=${TUNNEL}|" .env

TOKEN=$(grep '^TELEGRAM_BOT_TOKEN=' .env | cut -d= -f2-)
SECRET=$(grep '^TELEGRAM_WEBHOOK_SECRET=' .env | cut -d= -f2-)
STRIPE=$(grep '^STRIPE_SECRET_KEY=' .env | cut -d= -f2-)

echo "== Telegram webhook =="
curl -sS "https://api.telegram.org/bot${TOKEN}/setWebhook" \
  -d "url=${TUNNEL}/webhooks/telegram" \
  -d "secret_token=${SECRET}" \
  -d "drop_pending_updates=true"
echo

curl -sS "https://api.telegram.org/bot${TOKEN}/setMyCommands" \
  -H "Content-Type: application/json" \
  -d '{"commands":[{"command":"menu","description":"Abrir o menu"},{"command":"checkin","description":"Check-in do dia"},{"command":"peso","description":"Registrar peso"},{"command":"medidas","description":"Registrar medidas"},{"command":"dieta","description":"Ver minha dieta"},{"command":"treino","description":"Ver meu treino"},{"command":"progresso","description":"Meu progresso"},{"command":"anamnese","description":"Refazer anamnese"},{"command":"perfil","description":"Meus dados"},{"command":"planos","description":"Ver e assinar planos"},{"command":"assinatura","description":"Faturas e cancelamento"},{"command":"convite","description":"Codigo de professor"},{"command":"ajuda","description":"Ajuda"},{"command":"apagar","description":"Excluir meus dados"}]}'
echo

echo "== Stripe webhook =="
RESP=$(curl -sS https://api.stripe.com/v1/webhook_endpoints \
  -u "${STRIPE}:" \
  -d "url=${TUNNEL}/webhooks/stripe" \
  -d "enabled_events[]=checkout.session.completed" \
  -d "enabled_events[]=customer.subscription.created" \
  -d "enabled_events[]=customer.subscription.updated" \
  -d "enabled_events[]=customer.subscription.deleted" \
  -d "enabled_events[]=invoice.paid" \
  -d "enabled_events[]=invoice.payment_failed")

WHSEC=$(printf '%s' "$RESP" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d.get("secret",""))')
if [ -z "$WHSEC" ]; then
  echo "Stripe webhook failed: $RESP"
else
  sed -i "s|^STRIPE_WEBHOOK_SECRET=.*|STRIPE_WEBHOOK_SECRET=${WHSEC}|" .env
  echo "Stripe webhook secret saved"
fi

docker-compose -f docker-compose.tunnel.yml up -d server
sleep 6

echo "== Health local =="
curl -sS http://127.0.0.1:3080/health
echo
echo "== Health tunnel =="
curl -sS "${TUNNEL}/health"
echo
echo "== Webhook info =="
curl -sS "https://api.telegram.org/bot${TOKEN}/getWebhookInfo"
echo
