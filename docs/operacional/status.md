# Status do projeto — validação de documentação × aplicação real

**Data da validação:** 2026-08-04
**Escopo:** backend (`apps/server`), bots Telegram e WhatsApp (Cloud API Meta + Evolution API), painel web (`apps/web`), apps mobile Ascenda (aluno) e Ascenda Coach, documentação em `docs/` e `README.md`.
**Método:** leitura do código-fonte, execução da suíte de testes, inspeção do deployment real (containers Docker, `.env`, `/health` público, logs de boot) e comparação com os documentos.

---

## 1. Estado real em produção (verificado)

| Item | Real observado | Fonte |
|---|---|---|
| Containers ativos | `server` (healthy), `web`, `caddy`, `redis` | `docker ps` |
| `/health` público (https://app.rafiqueai.com.br/health) | `{"ai":true,"queue":false,"push":false,"offlineSync":true}` | curl |
| **Telegram** | **DESLIGADO** — `features.telegram:false` no log de boot | `docker logs fitapp_server_1` |
| **WhatsApp (Meta)** | **DESLIGADO** — `whatsappOfficial:false` | idem |
| **WhatsApp (Evolution)** | **DESLIGADO** — `evolution:false`; container `evolution` não existe (profile não ativo) | idem + `docker ps` |
| **Stripe** | **DESLIGADO** — `stripe:false` | idem |
| IA (OpenRouter) | Ativa (`ai:true`) | idem |
| Domínio/HTTPS | `app.rafiqueai.com.br` com certificado Let's Encrypt válido | logs do Caddy |

**Causa raiz do estado acima:** o `.env` de produção tem `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY` e `STRIPE_WEBHOOK_SECRET` comentados com o aviso *"The following secrets are now loaded from Supabase Vault"*. Porém `VAULT_ENABLED` não está definido em lugar nenhum (nem `.env`, nem `.env.staging`) e `loadVaultSecrets()` retorna imediatamente sem `VAULT_ENABLED=true` (`apps/server/src/config.ts:21`). Resultado: **o servidor sobe sem token de bot nenhum e o webhook do Telegram nunca é registrado** (`apps/server/src/index.ts:23` é condicional a `features.telegram`).

> ⚠️ Consequência prática: o bot (Telegram **e** WhatsApp) está fora do ar hoje, mesmo com o painel web no ar. Lembretes de check-in e avisos ao coach dependem do canal (`scheduler.ts:289-290`) e também estão inoperantes.

---

## 2. Etapas dos bots — mapeamento da implementação real

### 2.1 Roteiro de conversa (comum aos dois canais) — `apps/server/src/flows/router.ts`

| Etapa | Entrada | Implementação |
|---|---|---|
| Primeira mensagem | qualquer texto | cria aluno auto (`createSelfServeStudent`, router.ts:59) e mostra boas-vindas com termos |
| Aceite de termos | `Aceito` / `accept:terms` | `acceptTerms` (router.ts:115) → inicia anamnese |
| Anamnese (17 passos, condicionais) | `/anamnese` | `flows/anamnesis.ts` com `skipIf` para condições crônicas, medicação e gestação |
| Registro de peso | `/peso` | `measure.weight` → `recordMeasurement` |
| Medidas antropométricas (14 sítios) | `/medidas` | `MEASURE_SEQUENCE` (router.ts:954) |
| Dobras cutâneas Pollock 7 | botão | `SKINFOLD_SEQUENCE` (router.ts:971) com cálculo de % gordura |
| Check-in diário | `/checkin` | sequência dieta→treino→energia→observação (`CHECKIN_SEQUENCE`, router.ts:1210) |
| Consulta dieta/treino | `/dieta` `/treino` | `getActivePlan` + `formatDietPlan/formatWorkoutPlan` |
| Progresso | `/progresso` | 30 dias, streak, variação de peso (`computeProgress`) |
| Resumo IA | `/resumo` | `generateProgressSummary` (requer ≥3 check-ins) |
| Sugestões IA | `ai:diet`/`ai:workout` | guardrails + geração + aceite explícito (`plan:accept`) |
| Perfil | `/perfil` | mostra cadastro e o que falta |
| Planos/assinatura | `/planos` `/assinatura` | checkout Stripe e portal |
| Convite do coach | `/convite CODIGO` | vincula aluno a coach (uso único) |
| **Coach no bot** | `/vincular CODIGO` | conecta chat do profissional (router.ts:55, 262) |
| **Coach: ver alunos** | `/alunos` | quem está sem check-in há 3+ dias (router.ts:322) |
| **Coach: revisão** | `/pendentes` | rascunhos de IA `pending_review` (router.ts:373) |
| Exclusão LGPD | `/apagar` | `delete_student_data` RPC + fotos do bucket (router.ts:671) |
| Lembretes de check-in | agendado | `scheduler.ts` — corrente diária, 19h no fuso do aluno |

### 2.2 Telegram — `apps/server/src/messaging/telegram.ts`

Completo e coberto por testes: webhook `/webhooks/telegram` com `secret_token` (server.ts:180), registro idempotente via `setWebhook`, deduplicação de updates, `answerCallbackQuery`, teclados inline (máx. 8 botões/linha, `callback_data` ≤64 bytes), fallback para texto puro quando o Markdown falha. **Porém inativo em produção** (ver seção 1).

### 2.3 WhatsApp — `apps/server/src/messaging/whatsapp.ts` (dois provedores)

**Cloud API oficial da Meta** (Graph v21.0):
- Janela de 24h: `canSendFreeform` consulta `student_channels.last_inbound_at` (whatsapp.ts:156-167); **fora da janela a mensagem não é enviada — só logada** (whatsapp.ts:126-131). Não há fallback por template aprovado (o `setup.mjs` não cria templates).
- Botões: até 3 → reply buttons; até 10 → lista; acima → texto numerado (whatsapp.ts:77-118).
- Assinatura `X-Hub-Signature-256` com `timingSafeEqual`; handshake `hub.challenge` (whatsapp.ts:267, 394).
- Áudio/imagem/documento via media ID → transcrição Whisper existe no pipeline.

**Evolution API (não documentada nos docs principais):**
- Adapter próprio `createEvolutionAdapter` (whatsapp.ts:189): `POST /message/sendText/{instance}`, cabeçalho `apikey`, sem botões interativos (texto numerado).
- Webhook `/webhooks/evolution` (server.ts:229): autentica por `x-evolution-secret` custom **ou** pelo campo `apikey` do envelope (whatsapp.ts:302-321); filtra `messages.upsert`, `status@broadcast` e grupos.
- **Janela de 24h não se aplica** (`canSendFreeform` sempre true quando configurada) — lembrete chega fora da janela.
- Seleção de provedor: `WHATSAPP_PROVIDER=auto|official|evolution`; `auto` tenta Meta e cai para Evolution em falha (whatsapp.ts:226-258).
- Container opcional no compose: `evolution` (`atendai/evolution-api:v2.2.3`, profile `evolution`, docker-compose.yml:49-63) — **não ativo**.
- Validada apenas com mocks; nunca com instância real (`docs/refactor.md:674-680, 871-873`).

### 2.4 Lembretes e jobs — `apps/server/src/jobs/`

Fila em PostgreSQL (`queue.ts`), BullMQ/Redis **opt-in** (`BULLMQ_ENABLED=false` — o redis que roda no VPS está ocioso). Lembrete de check-in: corrente diária no fuso do aluno, não envia para quem já fez check-in, rearma sempre (scheduler.ts:245-271).

---

## 3. Apps mobile

### 3.1 Ascenda Coach (`apps/mobile-coach`) — implementado

Home com fila de decisões (C1), lista de alunos com busca e risco, perfil resumido do aluno + geração de dieta/treino por IA, inbox de conversas Telegram/WhatsApp com resposta, fila de revisão de IA (aprovar/rejeitar/publicar), preferências de notificação e "modo aula". Tudo via `/v1/coach/*` (`routes/coach-mobile.ts`).
**Não portado:** convites, agenda, finanças, relatórios, editor de planos, templates (confirmado em `docs/sprints-8-9.md:60`).

### 3.2 Ascenda Aluno (`apps/mobile-student`) — implementado

Home "Hoje", onboarding/anamnese (17 perguntas + 5 consentimentos), treino do dia com outbox offline, plano alimentar com ações, check-in semanal + medidas + gráfico de peso + fotos (ver/excluir), privacidade (consentimentos, exportação, exclusão) e resgate de convite.
**Não implementado (backend pronto):** upload de fotos de progresso (`POST /v1/student/progress-photos/upload` existe; sem image picker no app), chat com o coach, compra de planos, push.

### 3.3 Publicação

**NÃO publicados.** `docs/RELEASE_READINESS.md` (auditado em 2026-08-04): "Decisão atual: **não publicado**" — sem credenciais EAS, contas de loja ou binários assinados. `eas.json` usa project ID placeholder `00000000-...`.

---

## 4. Discrepâncias documentação × aplicação (erros e desvios)

### 4.1 Críticas (bloqueiam o produto)

| # | Doc diz | Real | Referência |
|---|---|---|---|
| C1 | ESCOPO.md marca Etapas 1–6 como concluídas; README diz que o Telegram "entra no ar hoje" | **Bots e Stripe desligados em produção** (`telegram:false`, `whatsapp:false`, `stripe:false` no boot) | `docker logs fitapp_server_1`; `config.ts:145-155` |
| C2 | ESCOPO.md: "os segredos agora vêm do Vault" (implícito nos comentários do `.env`) | `VAULT_ENABLED` ausente → `loadVaultSecrets()` nunca roda; segredos não carregam | `config.ts:21`, `.env` |
| C3 | ESCOPO.md: WhatsApp "API oficial da Meta, aguardando aprovação" | O código tem **Evolution API** completa (adapter, webhook, container) que **nenhum doc principal** (README/ESCOPO/SETUP) menciona; e **nenhum dos dois provedores** está configurado | `whatsapp.ts:189-345`, `docker-compose.yml:49`, `SETUP.md:190` |
| C4 | README.md: "Os aplicativos publicados são Ascenda…" | Apps **não publicados** (sem EAS/lojas) | `RELEASE_READINESS.md` (2026-08-04) |
| C5 | ESCOPO.md: "134 testes"; README: "117 (134 com DB)" | **182 testes** (180 pass, 2 skipped — sem `TEST_DATABASE_URL`) | `npm test` |
| C6 | Git: "Initial commit" + 4 commits | **50+ arquivos untracked**: apps mobile inteiros, `packages/`, migrations `0014-0021`, docs novos — risco de perda | `git status` |

### 4.2 Funcionais (o app real diverge da documentação)

| # | Discrepância | Detalhe | Referência |
|---|---|---|---|
| F1 | Anamnese: doc diz 16 perguntas; bot diz "~15" | São **17 passos** no servidor e 17 no app | `flows/anamnesis.ts` (17 `id:`), `onboarding.tsx` |
| F2 | App do aluno ignora as condicionais da anamnese | O bot pula `chronic_conditions`/`medications`/`is_pregnant_or_breastfeeding` conforme respostas anteriores; o app pergunta tudo para todos (ex.: gestação para homens) e não oferece `goal: performance` / `activity_level: athlete` | `flows/anamnesis.ts:196-265` vs `mobile-student/app/(app)/onboarding.tsx:10-29` |
| F3 | Preços: ESCOPO "Básico R$ 29,90 · IA R$ 49,90 · Coach" | Catálogo comercial real: Aluno Starter R$ 19,90; Aluno Full R$ 29,90; Profissional Starter R$ 49,90; Growth R$ 119,90; TOP R$ 189,90. **Dois sistemas de preço**: `/planos` do bot lê a tabela `products` (legado), o painel usa `billing/catalog.ts` | `billing/catalog.ts:11-16`, `billing/plans.ts:19` |
| F4 | Painel: inbox sem responder | Backend e SDK têm `POST /v1/coach/conversations/:id/messages`, mas a página `/inbox` é só leitura | `apps/web/app/inbox/page.tsx` |
| F5 | Painel: dashboard duplica "Alunos ativos" | Card repetido nas duas grids | `apps/web/app/page.tsx:49,56` |
| F6 | Painel: `/assinatura` sem acesso | Página estática; nenhum botão abre o portal Stripe; `POST /billing/coupon/preview` existe e não é usado; trial **hardcoded** `professional_top` | `apps/web/app/assinatura/page.tsx`, `CommercialBillingPanel.tsx:34` |
| F7 | Painel: preferências de notificação sem UI | Backend/SDK prontos (`GET/PATCH /v1/coach/notification-preferences`), nenhuma tela | `routes/coach-mobile.ts` |
| F8 | App aluno: fotos sem upload | Backend `POST /v1/student/progress-photos/upload` pronto; app só lista/exclui | `apps/server/src/api/student.ts`, `mobile-student/app/(app)/progress.tsx:52` |
| F9 | Push: docs de sprints-12-13 preveem dispositivos/push | `PUSH_ENABLED=false`; apps sem `expo-notifications`; rotas `/v1/devices` existem mas nada registra token | `config.ts:89`, `notifications/devices.ts` |
| F10 | Painel: editor de planos | É **editor JSON em textarea** (escolha documentada), não o editor visual de `docs/app.md` (B4/B5); rotas `(coach)/`, `/planos/treino/[id]`, `/chat`, `(rede)/dashboard` de app.md **não existem** | `apps/web/components/PlanEditor.tsx:40-47`, `docs/app.md:803-810` |
| F11 | Bot ainda se chama "Cadia" | `PRODUCT_DISPLAY_NAME='Cadia'`, boas-vindas "Sou o assistente da Cadia", lembrete "A Cadia passa para lembrar" — enquanto BRANDING.md determina **Ascenda** como nome visível | `flows/router.ts:33,705`, `jobs/scheduler.ts:264`, `docs/BRANDING.md` |
| F12 | Revisão no painel perde estado ao recarregar | "Aprovado" fica em memória (`approvedIds`) — recarregar exige re-aprovar | `apps/web/app/revisao/page.tsx:21` |
| F13 | Fila de convites | `GET /invites` e `GET/POST /v1/invites/:code[/redeem]` existem; painel só gera convite, não lista nem gerencia | `routes/invites.ts:26` |

### 4.3 Riscos operacionais

| # | Item | Observação |
|---|---|---|
| R1 | `check_vault.js` contém service role key em texto no servidor | Arquivo está no repo dir (ignorado pelo git) — rotacionar a chave (ver `docs/SEGURANCA.md`) |
| R2 | Redis rodando sem uso | Profile `queue` ativo no VPS, mas `BULLMQ_ENABLED=false` → fila legacy em PostgreSQL é a efetiva |
| R3 | WhatsApp fora da janela de 24h | Meta: mensagens descartadas com log (sem template fallback); Evolution: entrega normal — comportamento **diverge por provedor** e não está documentado |
| R4 | Testes de integração PostgreSQL | 2 skips reais sem `TEST_DATABASE_URL` — billing/RLS não validados contra banco descartável |
| R5 | Evolution nunca validada com instância real | Apenas mocks (`docs/refactor.md:871-873`) |
| R6 | `Caddyfile` com indentação mista | Funciona, mas propenso a erro em edições futuras |

---

## 5. Conclusão

- **Código:** backend, painel web e apps mobile estão implementados em nível de MVP e a suíte passa (180/182).
- **Documentação:** `ESCOPO.md`/`README.md` estão **desatualizados** (estado ✅ não reflete o deployment) e **omitem a Evolution API**, que é o provedor WhatsApp com mais chance de entrar no ar antes da aprovação da Meta.
- **Produção:** a única integração ativa é a IA. Telegram, WhatsApp (Meta e Evolution) e Stripe estão sem credenciais efetivas — o `.env` aponta para um Vault que nunca foi habilitado (`VAULT_ENABLED`).
- **Apps mobile:** funcionais em bundle, mas não publicados; upload de fotos, push e chat do aluno são as lacunas mais visíveis.

### Ações recomendadas (em ordem)

1. Decidir o caminho dos segredos: habilitar `VAULT_ENABLED=true` (carregando os tokens no Vault do Supabase) **ou** voltar a colocar `TELEGRAM_BOT_TOKEN`/`STRIPE_*` no `.env` — e reiniciar o servidor.
2. Configurar o Telegram primeiro (credencial real + `node scripts/setup.mjs` para registrar o webhook).
3. Documentar a Evolution API no `README.md`/`SETUP.md`/`ESCOPO.md` (vars, janela de 24h inexistente, perfil `--profile evolution`).
4. Atualizar contagem de testes e preços nos docs; alinhar o catálogo do bot `/planos` com `billing/catalog.ts`.
5. Commit dos arquivos untracked (apps mobile, migrations 0014-21, docs novos).
6. Decidir a migração do nome visível dos bots ("Cadia" → "Ascenda").
