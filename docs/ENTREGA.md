# Documento de entrega — FitApp BR

Deploy na VPS Hostinger (`143.95.222.0`), usuário `deploy`.

## Status (fechado para uso com Telegram)

| Item | Situação |
|---|---|
| Backend + painel | ✅ no ar |
| Banco (migrações + RLS) | ✅ 18 tabelas |
| Bot Telegram | ✅ https://t.me/fitapp_brbot |
| IA (OpenRouter) | ✅ `openai/gpt-4o-mini` |
| Stripe (produtos + webhook) | ✅ produção |
| Túnel HTTPS temporário | ✅ Cloudflare Tunnel |
| Login do coach | ✅ criado |
| WhatsApp | ⏳ aguarda Meta |
| Domínio próprio | ⏳ quando apontar o DNS |

## URLs atuais

- **Painel do coach:** https://synopsis-word-reason-hung.trycloudflare.com/login  
- Health / API: https://newfoundland-des-monitoring-swing.trycloudflare.com/health  
- Bot: https://t.me/fitapp_brbot  

> Os túneis rápidos podem mudar de URL se reiniciarem. Com domínio apontando para o IP, trocamos para `docker-compose.yml` + Caddy (um endereço só e estável).

## Onde ficam os arquivos

```
/home/deploy/fitapp/
/home/deploy/fitapp/.env                 ← todas as chaves (chmod 600)
/home/deploy/fitapp/docker-compose.tunnel.yml
/home/deploy/fitapp/docker-compose.yml   ← modo com domínio
/home/deploy/fitapp/docs/ENTREGA.md
/home/deploy/bin/cloudflared
```

## Como trocar chaves

```bash
ssh -i SUA_CHAVE -p 22022 deploy@143.95.222.0
cd /home/deploy/fitapp
nano .env
docker rm -f fitapp_server_1
docker-compose -f docker-compose.tunnel.yml up -d server
```

## Comandos úteis

```bash
cd /home/deploy/fitapp
docker-compose -f docker-compose.tunnel.yml ps
docker-compose -f docker-compose.tunnel.yml logs -f --tail=100 server
docker-compose -f docker-compose.tunnel.yml exec -T -e NODE_TLS_REJECT_UNAUTHORIZED=0 server node scripts/doctor.mjs
curl http://127.0.0.1:3080/health
```

## Próximos passos do cliente

1. Entrar no painel com o e-mail do coach e a senha temporária (enviada na entrega).
2. Trocar a senha no primeiro acesso.
3. Testar o bot: `/start` em https://t.me/fitapp_brbot
4. Quando tiver domínio → apontar DNS A para `143.95.222.0` e avisar para migrar do túnel para o Caddy.
5. Rotacionar senhas/chaves que circularam no chat (VPS, Supabase, Stripe, OpenRouter, bot).
6. WhatsApp quando a Meta aprovar.
