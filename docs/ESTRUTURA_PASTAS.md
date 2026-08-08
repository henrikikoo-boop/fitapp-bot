# Estrutura de pastas do projeto

## Contexto

Monorepo do produto de coaching fitness: **backend único para os bots de
Telegram e WhatsApp**, um **painel web** para o profissional, **dois apps
móveis** (aluno — Ascenda, e coach — Ascenda Coach), camada de persistência
PostgreSQL/Supabase, bibliotecas compartilhadas (`packages/`), documentação e
scripts operacionais.

## Objetivo

- Facilitar a localização de arquivos e módulos.
- Mostrar a separação entre frontend, backend, banco de dados e operação.
- Servir como referência rápida para manutenção e onboarding.

## Não objetivo

Este documento não detalha regras de negócio, contratos de API, modelo
completo do banco ou procedimentos de implantação. Esses assuntos permanecem
nos documentos específicos da pasta [`docs/`](./).

## Árvore do projeto

```
fitapp/                          ← raiz do monorepo
├── apps/
│   ├── server/                  backend Node.js — bots, API, IA, pagamentos
│   ├── web/                     painel do coach (Next.js)
│   ├── mobile-student/          app Ascenda — aluno (Expo / React Native)
│   └── mobile-coach/            app Ascenda Coach — profissional (Expo)
├── packages/                    bibliotecas compartilhadas
│   ├── contracts/               tipos e contratos entre front e back
│   ├── domain-core/             regras de domínio reutilizáveis
│   ├── mobile-core/             auth, API, offline e componentes dos apps
│   └── sdk/                     SDK para consumir a API
├── db/                          migrations (0001…0025) + seed.sql
├── scripts/                     automação de operação (setup, db-push, doctor)
├── docs/                        documentação (raiz, operacional/, archive/)
├── Caddyfile                    proxy reverso e HTTPS (Caddy)
├── docker-compose.yml           stack (server, web, evolution, postgres-evolution,
│                                redis opcional, caddy)
├── .env.example                 modelo de variáveis de ambiente (sem segredos)
├── .gitignore                   arquivos ignorados
├── README.md                    visão geral, instalação e comandos
└── package.json                 workspace root (scripts de dev/test/build)
```

## Detalhe do backend — `apps/server/src/`

| Módulo | Conteúdo |
|---|---|
| [`ai/`](../apps/server/src/ai/) | Integração OpenRouter, prompts, schemas, avaliação corporal, refeição, segunda opinião, adaptação de plano, dataset de avaliação |
| [`api/`](../apps/server/src/api/) | REST consumido pelo painel e apps (`routes/`, `v1.ts`, `student.ts`, `auth.ts`) |
| [`billing/`](../apps/server/src/billing/) | Stripe, catálogo, planos, cotas, entitlements, metering, ai-gate |
| [`db/`](../apps/server/src/db/) | Cliente de banco (drizzle + supabase client) |
| [`domain/`](../apps/server/src/domain/) | Regras puras: nutrição, guardrails, composição corporal, dobras cutâneas, PDF, PNG |
| [`flows/`](../apps/server/src/flows/) | Roteador e fluxos da conversa dos bots |
| [`jobs/`](../apps/server/src/jobs/) | Scheduler, fila (BullMQ opcional), jobs operacionais e não críticos |
| [`lib/`](../apps/server/src/lib/) | Utilitários: db, erros, http (IPv4), logger |
| [`messaging/`](../apps/server/src/messaging/) | Adapters Telegram e WhatsApp (normalização) |
| [`notifications/`](../apps/server/src/notifications/) | Push e política de notificação |
| [`observability/`](../apps/server/src/observability/) | Métricas |
| [`repos/`](../apps/server/src/repos/) | Persistência por entidade (alunos, planos, mídia, conversas, audit) · `invites.ts` ⛔descontinuado |
| [`whisper/`](../apps/server/src/whisper/) | Transcrição de áudio (OpenRouter `openai/whisper-1`), sem infra local |
| `config.ts` / `server.ts` / `index.ts` / `vault.ts` | Configuração, HTTP + bootstrap e segredos (Supabase Vault, atualmente desligado) |

Arquivos-chave do backend (não-exaustivo):

- `ai/`: `client.ts`, `generate.ts`, `schemas.ts`, `access.ts`, `assessment.ts`, `meal.ts`, `opinion.ts`, `adaptation.ts`, `eval-dataset.ts`, `prompts.ts`
- `api/`: `routes.ts`, `v1.ts`, `student.ts`, `auth.ts`, `health.ts`, `metrics.ts`, `routes/` (agenda, billing, coach-mobile, finance, plans, profile, reports, shared, students)
- `billing/`: `catalog.ts`, `plans.ts`, `entitlements.ts`, `commercial.ts`, `ai-gate.ts`, `metering.ts`, `ai-gate.ts`, `stripe.ts`, `coupons.ts`
- `domain/`: `guardrails.ts`, `nutrition.ts`, `body-composition.ts`, `skinfolds.ts`, `progress.ts`, `format.ts`, `pdf-report.ts`, `png.ts`
- `flows/`: `router.ts`, `anamnesis.ts`
- `messaging/`: `telegram.ts`, `whatsapp.ts`, `types.ts`
- `repos/`: `students.ts`, `plans.ts`, `conversation.ts`, `media.ts`, `tracking.ts`, `ai-audit.ts`, `phase4.ts`, `student-mvp.ts` (⛔ `invites.ts` descontinuado)

## Detalhe dos apps móveis

Cada app (Expo/React Native) tem `app/` (rotas) e `src/` (config). O código
compartilhado entre os dois fica em `packages/mobile-core`:

- `apps/mobile-student/app/` — `(app)`: index, onboarding, workout, nutrition,
  progress, privacy; `(auth)`. (⛔ `invite/[code]` descontinuado — 07/2026)
- `apps/mobile-coach/app/` — `(app)`: index, students, inbox, conversation,
  review, more; `(auth)`. (⛔ `invite` descontinuado — 07/2026)
- `packages/mobile-core/src/` — `auth/` (sessão + SecureStore), `api/`
  (client + hooks), `offline/outbox.ts`, `query/provider.tsx`,
  `deep-links.ts`, `components.tsx`, `theme.ts`, `config.ts`.

## Detalhe do painel — `apps/web/`

- `app/` — páginas: `(root)`, `login`, `alunos/`, `assinatura/`
  (`sucesso`, `cancelado`), `agenda`, `financeiro`, `inbox`, `revisao`,
  `relatorios`, `globals.css`, `layout.tsx`.
- `components/` — `Shell.tsx`, `PlanEditor.tsx`, `WeightChart.tsx`,
  `ProgressReport.tsx`, `CommercialBillingPanel.tsx`.
- `lib/` — `api.ts`, `supabase.ts`.
- `public/` — estáticos.

## Banco de dados — `db/`

- [`migrations/`](../db/migrations/) — `0001_init.sql` … `0025_second_opinions.sql`.
- [`seed.sql`](../db/seed.sql) — dados iniciais.
- Migrações novas são adicionadas sempre como um arquivo novo (nunca editar
  migrações já aplicadas); `0004+` cobrem o contrato de billing/cotas/planos.

## Documentação — `docs/`

- Raiz: visão do produto e guias ativos (`app.md`, `ESCOPO.md`,
  `design-system.md`, `newfeatures.md`, `SETUP.md`, `SEGURANCA.md`,
  `comandos-*.md`, `ui-refactor-*.md`, `refactor.md`, `BRANDING.md`,
  `ESTRUTURA_*` e este documento).
- `operacional/` — planos e status atuais (`PLANO_ACAO.md`, `PLANO_SPRINTS.md`).
  - `PLANO_ACAO_BOT_2026-08.md` — índice geral do plano do bot 2026-08.
  - `PLANO_ACAO_BOT_2026-08/` — conteúdo segmentado do plano:
    `fases/` (uma por fase), `apendices/` (A–D), `design-system-mini-app.md`
    (Apêndice E) e `wireframes/` (index + `mini-app/`, `indicador.md`, `admin/`).
  - `EXECUCAO_BOT_2026-08.md` — mestre de execução (ondas, matriz de
    subagentes e portões).
  - `EXECUCAO_BOT_2026-08/` — etapas por área e subagentes (`AREA-0` … `AREA-5`).
- `archive/` — histórico e evidências de entrega (não apagar).

## Scripts de operação — `scripts/`

- `setup.mjs` — configuração inicial idempotente.
- `db-push.mjs` — aplica migrações.
- `create-coach.mjs` — criação de contas.
- `doctor.mjs` — diagnóstico das integrações.
- `_shared.mjs` — utilitários comuns.

## Regra de ouro

O código de regra de negócio **não sabe de qual canal a mensagem veio**: os
adapters (`messaging/`) normalizam Telegram/WhatsApp e o `flows/` roteia. Por
isso suportar uma segunda plataforma é só criar outro adapter. Os apps móveis
consomem a mesma API (`api/`) que o painel.

## Responsabilidade por área

| Área | Responsabilidade principal |
|---|---|
| `apps/server/` | Backend, API, bots, integrações, regras de negócio, cobrança e tarefas agendadas. |
| `apps/server/src/domain/` | Regras puras e cálculos independentes de canal. |
| `apps/server/src/messaging/` | Adapters dos canais externos e normalização de mensagens. |
| `apps/server/src/repos/` | Acesso persistente aos dados. |
| `apps/server/src/api/` | Interface HTTP consumida por painel e apps. |
| `apps/web/` | Painel web do coach (Next.js App Router). |
| `apps/mobile-student/` | App do aluno (Expo). |
| `apps/mobile-coach/` | App do coach (Expo). |
| `packages/` | Bibliotecas compartilhadas entre as apps. |
| `db/` | Banco, seed e histórico versionado de migrações. |
| `docs/` | Documentação funcional, técnica, operacional e de segurança. |
| `scripts/` | Automação de setup, migrações, diagnóstico e operação. |

## Fluxo estrutural resumido

```text
Telegram / WhatsApp / App móveis
        │
        ▼
apps/server/src/messaging/      ← normaliza canal
        │
        ▼
apps/server/src/flows/  ──► apps/server/src/ai/   (IA, audit)
        │
        ├──────────────► apps/server/src/domain/  (regras puras)
        │                         │
        │                         └──► apps/server/src/repos/ ---► db/
        │
        └────► apps/server/src/api/ ◄──── apps/web/ , apps/mobile-core (SDK)
```

As regras de negócio ficam concentradas no backend; o acesso aos dados passa
pelos repositórios. O painel e os apps móveis consomem a API. Para flutter/
novos canais, basta um adapter novo em `messaging/`.

## Convenções de manutenção

1. Novas páginas do painel ficam em `apps/web/app/`; componentes em `apps/web/components/`.
2. Telas dos apps ficam em `apps/mobile-*/app/`; código compartilhado entre os
   dois apps vai para `packages/mobile-core/`.
3. Regras de negócio reutilizáveis ficam em `apps/server/src/domain/`.
4. Integrações externas ficam em `apps/server/src/messaging/` ou no módulo de
   integração correspondente.
5. Consultas e gravações persistentes ficam em `apps/server/src/repos/`.
6. Alterações no banco: nova migração em `db/migrations/`, sem editar as aplicadas.
7. Testes unitários e de contrato ficam próximos ao módulo, com sufixo `.test.ts`.