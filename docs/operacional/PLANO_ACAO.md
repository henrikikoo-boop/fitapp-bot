# Plano de Ação — Resolver os problemas do `status.md`

**Data:** 2026-08-04 (status das fases revisado em **06/08/2026**). **Objetivo:** produto no ar (bots + Stripe), WhatsApp via Evolution API, apps via Expo Go e correção das discrepâncias de `status.md`.

## Status das fases (06/08/2026)

| Fase | Status | Observação |
|---|---|---|
| 0 — Credenciais | ✔️ **Concluída** | Bots, Stripe, OpenRouter e Evolution válidos e ativos (`/health` verificado) |
| 1 — No ar | ✔️ **Concluída** | `telegram:true, whatsapp:true, ai:true, stripe:true` (boot 06/08) |
| 2 — Stripe | ✔️ **Concluída** *(exceto 2.8)* | Preços sincronizados pelo `setup.mjs`; **2.8 catálogo único pendente** |
| 3 — Evolution | ✔️ **Concluída** | `evolution:true`; item 11 (documentação) feito em 06/08 no `SETUP.md` |
| 4 — Apps mobile | 🔶 **Parcial** | `.env` criados; `scripts/create-student.mjs` nunca criado; testes via Expo Go pendentes |
| 5 — Correções/docs | 🔶 **Parcial** | 5.1–5.2 concluídos em 06/08 (docs e git); 5.5 branding e 5.3 técnicos pendentes |
| 6 — Segurança | 🔶 **Parcial** | 6.2 segredos movidos p/ `~/secrets-backup/`; 6.1 **rotação ainda pendente**; 6.3 Vault descartado; 6.4 túnel removido |

Verificação de credenciais (feita em 04/08, read-only):

| Recurso | Estado verificado | Consequência |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` (backups `.env.working`/`.env.vault-backup`) | **INVÁLIDO** — `getMe` → 401 Unauthorized | Token revogado; **é preciso gerar um novo no @BotFather** |
| `STRIPE_SECRET_KEY` (backup) | **LIVE e EXPiRADA** — "Expired API Key provided" | Não funciona; **gerar nova chave no painel Stripe** (idealmente `sk_test_` para testes) |
| `OPENROUTER_API_KEY` (`.env` atual) | Válida (produção com `ai:true`) | OK, não mexer |
| `SUPABASE_SECRET_KEY` (`.env`) | Válida (servidor sobe e lê o banco) | OK |
| Vault do Supabase | `vault.secrets` pode ter dados, mas **a função RPC `public.get_secret` não existe** | O caminho Vault nunca funcionou; ver Fase 6 |

> ⚠️ Premissa: o dono das contas precisa providenciar **token novo do Telegram** e **chave nova da Stripe** (se houver, usar chave de *teste*). Sem isso, as Fases 1–2 não terminam.

---

## Fase 0 — Obter credenciais válidas (bloqueadora das fases 1 e 2)

1. Telegram: abrir @BotFather → `/newbot` (ou `/token` no bot existente) → novo `TELEGRAM_BOT_TOKEN`; gerar `TELEGRAM_WEBHOOK_SECRET` novo: `openssl rand -hex 32`.
2. Stripe: painel → Developers → API Keys → gerar chave. **Para homologação usar `sk_test_...`**; a chave live existente está expirada e cobranças live não podem ser testadas com cartões de teste.
3. Se o `STRIPE_WEBHOOK_SECRET` (whsec_) antigo não validar (ver Fase 2.3), apagar o endpoint de webhook no painel e recriar via `setup.mjs` — o segredo só aparece na criação.
4. Anotar as novas credenciais numa pasta com permissão restrita (`chmod 700`), fora do git.

**Aceite:** `node scripts/doctor.mjs` não acusa mais Telegram/Stripe como `fail` por credencial.

---

## Fase 1 — Voltar o serviço ao ar (bots + Stripe)

**Causa raiz conhecida:** `.env` com segredos comentados ("loaded from Supabase Vault") + `VAULT_ENABLED` ausente + RPC `get_secret` inexistente → servidor sobe com `telegram:false, stripe:false`.

1. **Restaurar segredos no `.env`** (caminho rápido; Vault fica para a Fase 6):
   - Adicionar: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (novos, Fase 0), `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (novos), `OPENROUTER_API_KEY` (copiar do `.env` atual, que funciona).
   - Manter `VAULT_ENABLED=false`.
   - Confirmar `PUBLIC_URL=https://app.rafiqueai.com.br` (já está) — o Caddy já roteia `/webhooks/*` para o servidor.
2. **Validar local:** `node scripts/doctor.mjs`.
3. **Subir:** `docker compose up -d --build server` → aguardar healthy → conferir log: `docker logs fitapp_server_1 | grep "servidor no ar"` deve mostrar `telegram:true, stripe:true, ai:true`.
4. **Telegram:**
   - Log de boot deve conter "webhook do Telegram registrado" (registro automático, `index.ts:23`).
   - Conferir: `curl "https://api.telegram.org/bot<TOKEN>/getWebhookInfo"` → `url = https://app.rafiqueai.com.br/webhooks/telegram`.
   - **Teste real:** mandar `/start` no chat do bot → termos → anamnese → peso → check-in → `/planos` (checkout Stripe aparece quando Fase 2 pronta).
5. **Stripe:** rodar `node scripts/setup.mjs` (idempotente) para reconciliar bucket, produtos/preços, endpoint de webhook e menu do Telegram (ver Fase 2).
6. **Aceite:** `/health` com `ai:true, telegram:true, stripe:true`; bot responde no Telegram; `/financeiro` no painel sem erro.

**Rollback:** `git stash` dos arquivos não versionados não se aplica ao `.env`; manter cópia do `.env` atual em `~/.env.prod-2026-08-04.bak` antes de editar.

---

## Fase 2 — Stripe: criação de planos via API e teste com credenciais reais

A "documentação de criação de planos via API" é o `scripts/setup.mjs` (seção 3): ele cria/confere **produtos e preços na Stripe pela API** (`stripe.prices.create` com `lookup_key`) e o **endpoint de webhook**, alimentado pelas tabelas `products` (bot `/planos`) e `billing_plans` (catálogo comercial do painel).

1. **Classificar a chave:** se `sk_test_` → pode testar checkout de verdade com cartão 4242...; se `sk_live_` → **não** criar checkout real; testar apenas webhooks sintéticos (item 4).
2. **Criar produtos/preços via API:** com `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` no `.env`, rodar `node scripts/setup.mjs`.
   - Esperado (2 grupos):
     - Legados (`products` da `db/seed.sql`): `student_basic` R$ 29,90 · `student_ai` R$ 49,90 · `coach_starter` R$ 97,00 · `coach_pro` R$ 197,00 — usados pelo `/planos` do bot.
     - Catálogo (`billing/catalog.ts`): Aluno Starter 19,90 · Aluno Full 29,90 · Prof. Starter 49,90 · Growth 119,90 · TOP 189,90 — com `lookup_key = cadia_<code>`.
3. **Webhook:** `setup.mjs` cria `https://app.rafiqueai.com.br/webhooks/stripe` com os 9 eventos. Se o `whsec_` do backup não validar, apagar o endpoint no painel e rodar de novo (ele imprime o novo `whsec_`).
4. **Teste de webhook E2E (sem CLI, sem cobrança):** pequeno script Node que:
   - monta payload de `checkout.session.completed` (com `customer` e `subscription`), `invoice.payment_failed` e `customer.subscription.deleted`;
   - assina com HMAC-SHA256 usando o `whsec_` (mesmo formato de `constructWebhookEvent`, `billing/stripe.ts`);
   - POSTa em `https://app.rafiqueai.com.br/webhooks/stripe` e verifica 200 + efeito no banco (subscription/entitlement) + idempotência (reenvio não duplica).
5. **Teste de checkout real (somente `sk_test_`):** criar Checkout Session pela API com o preço do Aluno Full, abrir a URL, pagar com `4242 4242 4242 4242` → validar: liberação automática (`customer.subscription.created/paid`), aparecimento em `/financeiro`, bloqueio ao cancelar (evento `deleted`).
6. **Suíte:** `npm test` (testes de billing/webhook existentes) e re-rodar `doctor.mjs`.
7. **Aceite:** ≥6 preços criados na conta; webhook 200 com eventos processados; assinatura de teste refletida no banco e no painel; `/planos` do bot mostra os preços reais.
8. **Alinhamento (decisão de produto):** o `/planos` do bot usa a tabela `products` (preços antigos) e o painel usa `billing_plans` — **escolher um catálogo único** (recomendado: `billing_plans`) e migrar o bot (`billing/plans.ts:19` `listStudentProducts`) para ele; atualizar `docs/ESCOPO.md` (que cita "Básico R$ 29,90 · IA R$ 49,90").

---

## Fase 3 — WhatsApp via Evolution API

**Contexto:** adapter completo no servidor (`whatsapp.ts:189`), webhook `/webhooks/evolution` (server.ts:229) e serviço no compose (`docker-compose.yml:49`, profile `evolution`) — nunca ativado.

1. **Banco da Evolution (isolado):** adicionar serviço `postgres:16-alpine` no `docker-compose.yml` (profile `evolution`, volume próprio) e `EVOLUTION_DATABASE_URL=postgresql://evolution:senha@postgres-evolution:5432/evolution`. *Não* usar o banco principal do Supabase (a Evolution cria ~20 tabelas e acopla os dois sistemas).
2. **`.env`:** `WHATSAPP_PROVIDER=evolution` · `EVOLUTION_API_URL=http://evolution:8080` · `EVOLUTION_API_KEY=$(openssl rand -hex 24)` · `EVOLUTION_INSTANCE=ascenda` · `EVOLUTION_SERVER_URL=https://app.rafiqueai.com.br` (para links gerados pela Evolution).
3. **Subir:** `docker compose --profile evolution up -d --build` → containers `evolution` e `postgres-evolution` saudáveis.
4. **Criar instância** (de dentro do container, sem expor porta):
   ```bash
   docker exec fitapp-evolution-1 curl -s -X POST http://localhost:8080/instance/create \
     -H "apikey: $EVOLUTION_API_KEY" \
     -H "Content-Type: application/json" \
     -d '{"instanceName":"ascenda","integration":"WHATSAPP-BAILEYS","qrcode":true}'
   ```
5. **Parear QR:** `GET /instance/connect/ascenda` → exibir QR no terminal → escanear com o WhatsApp do número de produção (método WhatsApp Web/Device). Se expirar: `POST /instance/restart/ascenda` e repetir.
6. **Webhook da instância:**
   ```bash
   POST /webhook/set/ascenda -H "apikey: $EVOLUTION_API_KEY" \
     -d '{"webhook":{"url":"https://app.rafiqueai.com.br/webhooks/evolution","events":["MESSAGES_UPSERT"],"enabled":true}}'
   ```
   (Autenticação do servidor aceita o `apikey` do envelope ou `x-evolution-secret` custom — `whatsapp.ts:302`.)
7. **Reiniciar o servidor** → log de boot com `evolution:true`.
8. **Teste real:** mensagem do celular para o bot → fluxo `/start`-like (primeira mensagem cria aluno e mostra termos); resposta com botões (numerados — Evolution não tem botões interativos); **lembrete agendado fora da janela de 24h chega** (janela não se aplica à Evolution — testar via `custom_message` ou aguardando o lembrete das 19h do fuso).
9. **Meta vs Evolution:** manter `WHATSAPP_PROVIDER=evolution` até existirem credenciais Meta; depois mudar para `auto` e validar prioridade + fallback (whatsapp.ts:226).
10. **Aceite:** conversa ida e volta real; `/alunos` do coach pelo WhatsApp; webhook com assinatura inválida → 401 (log).
11. **Documentar:** adicionar seção "WhatsApp via Evolution API" no `README.md` e `SETUP.md` (hoje só `docs/refactor.md` menciona).

---

## Fase 4 — Apps mobile via Expo Go

**Contexto:** apps em SDK 54 (compatível com o Expo Go das lojas — validar no celular; se o Expo Go atual das lojas já estiver num SDK mais novo, baixar o Expo Go 54 de `expo.dev/go` ou atualizar o projeto).

1. **Envs para o bundle dev** (criar `apps/mobile-student/.env` e `apps/mobile-coach/.env`):
   ```bash
   EXPO_PUBLIC_API_URL=https://app.rafiqueai.com.br
   EXPO_PUBLIC_SUPABASE_URL=<mesma do .env>
   EXPO_PUBLIC_SUPABASE_ANON_KEY=<sb_pub_... do .env>   # runtime aceita ANON ou PUBLISHABLE
   ```
   > Os fallbacks em `src/runtime.ts` (`localhost:3000`, `mobile-build-placeholder`) quebrariam no celular — as envs acima são obrigatórias.
2. **Usuários de teste:**
   - Coach: `node scripts/create-coach.mjs "Nome" email@dominio "Nutricionista" "CRN..."` (cria auth user + vínculo; imprime senha temporária).
   - Aluno: **não existe script** — criar `scripts/create-student.mjs` seguindo o padrão do `create-coach.mjs` (`auth.admin.createUser` + `students.auth_user_id`), ou criar aluno pelo bot e vincular o `auth_user_id` via SQL.
3. **Rodar:** `cd apps/mobile-student && npx expo start` (usar `--tunnel` se o celular não estiver na mesma rede do VPS) → QR no Expo Go. Repetir para `apps/mobile-coach`.
4. **Roteiro de teste (aluno):** login → onboarding 17 passos + consentimentos → Treino do dia (iniciar/séries/concluir) → Nutrição (ações) → Progresso (check-in semanal, medidas, fotos) → Privacidade (consentimentos, exportação, exclusão). Testar 1 fluxo offline (avião) → drain da outbox ao reconectar.
5. **Roteiro de teste (coach):** login → Home (fila de decisões) → Alunos → Inbox + **responder conversa** → Revisão de IA (aprovar/publicar/rejeitar) → Preferências de notificação.
6. **Registrar bugs encontrados** — pontos conhecidos que vão aparecer:
   - Anamnese do app sem condicionais (pergunta gestação a qualquer sexo) — Fase 5.5;
   - Fotos de progresso sem upload (backend pronto, sem picker);
   - Sem push (`PUSH_ENABLED=false`).
7. **Aceite:** fluxos principais OK nos dois apps via Expo Go; lista de bugs documentada.

---

## Fase 5 — Correções do código e da documentação (do `status.md`)

Prioridade por impacto:

1. **Docs desatualizados:** ✔️ feito em 06/08 — `README.md` e `docs/ESCOPO.md` atualizados (testes 229/54, preços do catálogo, Evolution ativa, apps não publicados até EAS). `docs/archive/ENTREGA.md:13` ("Stripe ✅ produção") é registro histórico.
2. **Versionamento:** commitar (com `.env` ignorado) apps mobile, `packages/`, migrations `0014–0021`, docs novos — hoje tudo untracked.
3. **Web:** remover card duplicado "Alunos ativos" (`apps/web/app/page.tsx:49,56`); habilitar resposta no Inbox (backend já tem `POST /v1/coach/conversations/:id/messages`); persistir aprovação na Revisão (`revisao/page.tsx:21`, hoje em memória); tirar o hardcode `professional_top` do trial (`CommercialBillingPanel.tsx:34`).
4. **App aluno:** replicar `skipIf` do servidor no onboarding (`onboarding.tsx:10-29`) e cobrir `goal: performance` / `activity_level: athlete`.
5. **Branding do bot:** decidir e executar "Cadia" → "Ascenda" (`flows/router.ts:33,705`, `jobs/scheduler.ts:264`, produto Stripe "Cadia" no `setup.mjs`).
6. **Cosmético:** normalizar indentação do `Caddyfile`.

---

## Fase 6 — Segurança e higiene

1. **Rotacionar** (por ordem de urgência): token do Telegram (já inválido → gerar novo), chave Stripe live (expirada → nova; usar test para homologação), chave OpenRouter, service role do Supabase — seguindo `docs/SEGURANCA.md`.
2. **Remover segredos em texto do servidor:** `scripts/secrets_vault_setup.sql`, `fix_vault_secrets.sql`, `fix_vault.sql`, `create_secrets.sql`, `check_vault.js`, `.env.backup-*`, `.env.working`, `.env.vault-backup` contêm valores reais em claro → mover para pasta `700` fora do repo (ou apagar).
3. **Decidir o Vault de verdade:** se mantiver a ideia, criar a função `public.get_secret(secret_name)` (RPC que lê `vault.decrypted_secrets`) + corrigir nomes dos segredos + `VAULT_ENABLED=true` + teste de boot; senão, manter `.env` e remover a referência enganosa dos comentários do `.env`.
4. **`docker-compose.tunnel.yml` e cloudflared:** remover túneis temporários se não forem mais usados (o domínio está ativo).

---

## Cronograma sugerido

| Dia | Fases |
|---|---|
| 1 | 0 (obter credenciais) + 1 (no ar) |
| 1–2 | 2 (Stripe) + 3 (Evolution) |
| 2–3 | 4 (Expo Go) |
| 3–5 | 5 (correções) — contínuo |
| Paralelo | 6 (segurança) |

## Critérios globais de aceite

- `/health` → `ai:true, telegram:true, evolution:true, stripe:true`. ✅ verificado em 06/08
- Bot responde em Telegram **e** WhatsApp (Evolution) com fluxos completos. ✅ ativo
- `doctor.mjs` sem `fail`.
- Assinatura de teste Stripe refletida no banco/painel (modo test).
- Apps aluno e coach navegáveis via Expo Go nos roteiros das Fases 4.4/4.5.
- `README.md`/`ESCOPO.md` refletindo a realidade; git commitado. ✅ concluído em 06/08

---

## Pendências abertas consolidadas (06/08/2026)

Fonte: `status.md` (04/08, arquivado) + fases acima. Tudo que resta para operar comercialmente:

> **⚠️ Desde 07/08/2026 há um plano transversal para o bot:**
> [`PLANO_ACAO_BOT_2026-08.md`](PLANO_ACAO_BOT_2026-08.md) — remove o
> modelo aluno × coach (`/convite`), cria `/codigo` (promo/influencers),
> streaming do Coach IA, feedback pós-envio, PDFs de plano, inline queries
> e o checklist de velocidade de resposta.

| # | Pendência | Onde |
|---|---|---|
| P1 | **Catálogo único**: bot `/planos` usa `products`; painel usa `billing_plans` — escolher um (recommendado `billing_plans`) e migrar `billing/plans.ts` | Fase 2.8 / PLANO_ACAO_BOT_2026-08 Fase 9 |
| P2 | **Rotação de credenciais** trocadas em texto aberto (token Telegram, Stripe, OpenRouter, service role) + MFA | Fase 6.1 / `docs/SEGURANCA.md` |
| P3 | **Branding**: `Cadia` → `Ascenda` no bot (`router.ts`, `scheduler.ts`) e produto Stripe | Fase 5.5 |
| P4 | **Picker de foto de progresso** no app aluno (backend pronto, sem upload no app) | Plano mobile |
| P5 | **Push** desligado (`PUSH_ENABLED=false`) — decisão consciente até publicar apps | docs/operacional |
| P6 | **`/codigo`** (códigos promocionais, trial, influencers) — substitui o antigo sistema de convites, modelo aluno×professor encerrado | PLANO_ACAO_BOT_2026-08 Fase B |
| P7 | **Anamnese do app** sem condicionais (pergunta gestação a qualquer sexo) + hardcode `professional_top` no trial | Fase 5.4/5.3 |
| P8 | **Testes dos apps** via Expo Go (precisa de `scripts/create-student.mjs`) | Fase 4 |
| P9 | **Calibrar cotas/custos IA** com dados reais do beta | `PLANO_SPRINTS.md` (Sprint 7) |
