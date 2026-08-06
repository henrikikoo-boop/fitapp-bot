# Estrutura de pastas do projeto

## Contexto

Este documento apresenta a organização atual do repositório do Cadia: um
backend único para os bots de Telegram e WhatsApp, uma aplicação web para o
coach, a camada de persistência PostgreSQL/Supabase, a documentação e os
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

- [`fitapp/`](../)
  - [`.env.example`](../.env.example) — modelo de variáveis de ambiente.
  - [`.gitignore`](../.gitignore) — arquivos ignorados pelo Git.
  - [`Caddyfile`](../Caddyfile) — configuração do proxy reverso.
  - [`docker-compose.yml`](../docker-compose.yml) — serviços padrão do Docker Compose.
  - [`docker-compose.tunnel.yml`](../docker-compose.tunnel.yml) — composição para execução com túnel.
  - [`package.json`](../package.json) — configuração do workspace e comandos raiz.
  - [`package-lock.json`](../package-lock.json) — versões travadas das dependências.
  - [`README.md`](../README.md) — visão geral, instalação rápida e comandos principais.

  - [`apps/`](../apps/)
    - [`server/`](../apps/server/)
      - [`Dockerfile`](../apps/server/Dockerfile) — imagem do backend.
      - [`package.json`](../apps/server/package.json) — dependências e scripts do backend.
      - [`tsconfig.json`](../apps/server/tsconfig.json) — configuração do TypeScript do backend.
      - [`src/`](../apps/server/src/)
        - [`config.ts`](../apps/server/src/config.ts) — carregamento e validação de configuração.
        - [`index.ts`](../apps/server/src/index.ts) — ponto de entrada do processo.
        - [`server.ts`](../apps/server/src/server.ts) — criação e configuração do servidor HTTP.
        - [`vault.ts`](../apps/server/src/vault.ts) — acesso a segredos e credenciais protegidas.

        - [`ai/`](../apps/server/src/ai/)
          - [`client.ts`](../apps/server/src/ai/client.ts) — cliente de integração com o provedor de IA.
          - [`client-updated.ts`](../apps/server/src/ai/client-updated.ts) — implementação atualizada do cliente de IA.
          - [`generate.ts`](../apps/server/src/ai/generate.ts) — geração de conteúdo assistida por IA.
          - [`openrouter-config.ts`](../apps/server/src/ai/openrouter-config.ts) — configuração do OpenRouter.
          - [`openrouter-config.test.ts`](../apps/server/src/ai/openrouter-config.test.ts) — testes da configuração do OpenRouter.
          - [`operation-id.ts`](../apps/server/src/ai/operation-id.ts) — identificação e idempotência de operações de IA.
          - [`operation-id.test.ts`](../apps/server/src/ai/operation-id.test.ts) — testes de identificação de operações.
          - [`prompts.ts`](../apps/server/src/ai/prompts.ts) — prompts utilizados pelas operações de IA.

        - [`api/`](../apps/server/src/api/)
          - [`auth.ts`](../apps/server/src/api/auth.ts) — autenticação e contexto de usuário da API.
          - [`routes.ts`](../apps/server/src/api/routes.ts) — definição das rotas HTTP do backend.

        - [`billing/`](../apps/server/src/billing/)
          - [`ai-gate.ts`](../apps/server/src/billing/ai-gate.ts) — controle de acesso da IA conforme o plano.
          - [`billing.test.ts`](../apps/server/src/billing/billing.test.ts) — testes do domínio de cobrança.
          - [`catalog.ts`](../apps/server/src/billing/catalog.ts) — catálogo de produtos e planos comerciais.
          - [`commercial.ts`](../apps/server/src/billing/commercial.ts) — regras comerciais.
          - [`coupon-repository.ts`](../apps/server/src/billing/coupon-repository.ts) — persistência de cupons.
          - [`coupons.ts`](../apps/server/src/billing/coupons.ts) — regras de cupons.
          - [`entitlements.ts`](../apps/server/src/billing/entitlements.ts) — direitos e funcionalidades disponíveis por plano.
          - [`metering.ts`](../apps/server/src/billing/metering.ts) — medição de uso e consumo de quota.
          - [`migration.integration.test.ts`](../apps/server/src/billing/migration.integration.test.ts) — testes de integração das migrações de cobrança.
          - [`migration.test.ts`](../apps/server/src/billing/migration.test.ts) — testes das regras de migração.
          - [`plans.ts`](../apps/server/src/billing/plans.ts) — definição de planos e limites.
          - [`stripe.ts`](../apps/server/src/billing/stripe.ts) — integração com Stripe.
          - [`stripe-contract.test.ts`](../apps/server/src/billing/stripe-contract.test.ts) — testes do contrato com Stripe.
          - [`webhook.test.ts`](../apps/server/src/billing/webhook.test.ts) — testes de webhooks de cobrança.

        - [`db/`](../apps/server/src/db/)
          - [`schema.test.ts`](../apps/server/src/db/schema.test.ts) — testes relacionados ao esquema do banco.

        - [`domain/`](../apps/server/src/domain/)
          - [`body-composition.ts`](../apps/server/src/domain/body-composition.ts) — cálculo de composição corporal.
          - [`body-composition.test.ts`](../apps/server/src/domain/body-composition.test.ts) — testes de composição corporal.
          - [`format.ts`](../apps/server/src/domain/format.ts) — formatação de dados de domínio.
          - [`format.test.ts`](../apps/server/src/domain/format.test.ts) — testes de formatação.
          - [`guardrails.ts`](../apps/server/src/domain/guardrails.ts) — regras de segurança e bloqueios de negócio.
          - [`guardrails.test.ts`](../apps/server/src/domain/guardrails.test.ts) — testes dos guardrails.
          - [`nutrition.ts`](../apps/server/src/domain/nutrition.ts) — cálculos e regras de nutrição.
          - [`nutrition.test.ts`](../apps/server/src/domain/nutrition.test.ts) — testes de nutrição.
          - [`progress.ts`](../apps/server/src/domain/progress.ts) — cálculo e consolidação de progresso.
          - [`skinfolds.ts`](../apps/server/src/domain/skinfolds.ts) — cálculos de dobras cutâneas.
          - [`skinfolds.test.ts`](../apps/server/src/domain/skinfolds.test.ts) — testes de dobras cutâneas.

        - [`flows/`](../apps/server/src/flows/)
          - [`anamnesis.ts`](../apps/server/src/flows/anamnesis.ts) — fluxo conversacional de anamnese.
          - [`anamnesis.test.ts`](../apps/server/src/flows/anamnesis.test.ts) — testes do fluxo de anamnese.
          - [`router.ts`](../apps/server/src/flows/router.ts) — roteamento dos fluxos de conversa.

        - [`jobs/`](../apps/server/src/jobs/)
          - [`scheduler.ts`](../apps/server/src/jobs/scheduler.ts) — agendamento e execução de tarefas recorrentes.
          - [`scheduler.test.ts`](../apps/server/src/jobs/scheduler.test.ts) — testes do agendador.

        - [`lib/`](../apps/server/src/lib/)
          - [`db.ts`](../apps/server/src/lib/db.ts) — conexão e utilitários de banco.
          - [`errors.ts`](../apps/server/src/lib/errors.ts) — erros padronizados da aplicação.
          - [`http.ts`](../apps/server/src/lib/http.ts) — utilitários para respostas e comunicação HTTP.
          - [`logger.ts`](../apps/server/src/lib/logger.ts) — configuração de logs.

        - [`messaging/`](../apps/server/src/messaging/)
          - [`telegram.ts`](../apps/server/src/messaging/telegram.ts) — adapter do Telegram.
          - [`telegram.integration.test.ts`](../apps/server/src/messaging/telegram.integration.test.ts) — testes de integração do Telegram.
          - [`whatsapp.ts`](../apps/server/src/messaging/whatsapp.ts) — adapter do WhatsApp.
          - [`whatsapp.test.ts`](../apps/server/src/messaging/whatsapp.test.ts) — testes do WhatsApp.
          - [`types.ts`](../apps/server/src/messaging/types.ts) — tipos normalizados de mensagens.

        - [`repos/`](../apps/server/src/repos/)
          - [`conversation.ts`](../apps/server/src/repos/conversation.ts) — persistência de conversas e mensagens.
          - [`invites.ts`](../apps/server/src/repos/invites.ts) — persistência de convites.
          - [`invites.test.ts`](../apps/server/src/repos/invites.test.ts) — testes de convites.
          - [`media.ts`](../apps/server/src/repos/media.ts) — persistência e referências de mídia.
          - [`plans.ts`](../apps/server/src/repos/plans.ts) — persistência de planos de treino e dieta.
          - [`students.ts`](../apps/server/src/repos/students.ts) — persistência de alunos.
          - [`tracking.ts`](../apps/server/src/repos/tracking.ts) — persistência de check-ins e acompanhamento.
          - [`tracking.test.ts`](../apps/server/src/repos/tracking.test.ts) — testes de acompanhamento.

        - [`whisper/`](../apps/server/src/whisper/)
          - [`adapter.ts`](../apps/server/src/whisper/adapter.ts) — adapter para transcrição de áudio.
          - [`contract.test.ts`](../apps/server/src/whisper/contract.test.ts) — testes do contrato de transcrição.

    - [`web/`](../apps/web/)
      - [`Dockerfile`](../apps/web/Dockerfile) — imagem da aplicação web.
      - [`next.config.mjs`](../apps/web/next.config.mjs) — configuração do Next.js.
      - [`package.json`](../apps/web/package.json) — dependências e scripts do frontend.
      - [`tsconfig.json`](../apps/web/tsconfig.json) — configuração do TypeScript do frontend.
      - [`app/`](../apps/web/app/)
        - [`globals.css`](../apps/web/app/globals.css) — estilos globais.
        - [`layout.tsx`](../apps/web/app/layout.tsx) — layout raiz da aplicação.
        - [`page.tsx`](../apps/web/app/page.tsx) — página inicial.
        - [`agenda/`](../apps/web/app/agenda/)
          - [`page.tsx`](../apps/web/app/agenda/page.tsx) — agenda.
        - [`alunos/`](../apps/web/app/alunos/)
          - [`page.tsx`](../apps/web/app/alunos/page.tsx) — lista de alunos.
          - [`[id]/`](../apps/web/app/alunos/[id]/)
            - [`page.tsx`](../apps/web/app/alunos/[id]/page.tsx) — detalhe de um aluno.
        - [`assinatura/`](../apps/web/app/assinatura/)
          - [`page.tsx`](../apps/web/app/assinatura/page.tsx) — gerenciamento de assinatura.
          - [`cancelado/`](../apps/web/app/assinatura/cancelado/)
            - [`page.tsx`](../apps/web/app/assinatura/cancelado/page.tsx) — retorno de assinatura cancelada.
          - [`sucesso/`](../apps/web/app/assinatura/sucesso/)
            - [`page.tsx`](../apps/web/app/assinatura/sucesso/page.tsx) — retorno de assinatura concluída.
        - [`financeiro/`](../apps/web/app/financeiro/)
          - [`page.tsx`](../apps/web/app/financeiro/page.tsx) — área financeira.
        - [`login/`](../apps/web/app/login/)
          - [`page.tsx`](../apps/web/app/login/page.tsx) — autenticação do coach.
        - [`relatorios/`](../apps/web/app/relatorios/)
          - [`page.tsx`](../apps/web/app/relatorios/page.tsx) — relatórios.
        - [`revisao/`](../apps/web/app/revisao/)
          - [`page.tsx`](../apps/web/app/revisao/page.tsx) — revisão de rascunhos e conteúdos.
      - [`components/`](../apps/web/components/)
        - [`CommercialBillingPanel.tsx`](../apps/web/components/CommercialBillingPanel.tsx) — painel comercial e de cobrança.
        - [`PlanEditor.tsx`](../apps/web/components/PlanEditor.tsx) — editor de planos.
        - [`ProgressReport.tsx`](../apps/web/components/ProgressReport.tsx) — relatório de progresso.
        - [`Shell.tsx`](../apps/web/components/Shell.tsx) — estrutura visual compartilhada do painel.
        - [`WeightChart.tsx`](../apps/web/components/WeightChart.tsx) — gráfico de peso.
      - [`lib/`](../apps/web/lib/)
        - [`api.ts`](../apps/web/lib/api.ts) — cliente da API do backend.
        - [`supabase.ts`](../apps/web/lib/supabase.ts) — cliente Supabase do frontend.
      - [`public/`](../apps/web/public/)
        - [`.gitkeep`](../apps/web/public/.gitkeep) — mantém a pasta no Git.

  - [`db/`](../db/)
    - [`seed.sql`](../db/seed.sql) — dados iniciais para desenvolvimento ou configuração.
    - [`migrations/`](../db/migrations/)
      - [`0001_init.sql`](../db/migrations/0001_init.sql) — esquema inicial.
      - [`0002_rls.sql`](../db/migrations/0002_rls.sql) — políticas de segurança por linha.
      - [`0003_invites.sql`](../db/migrations/0003_invites.sql) — convites e vínculos.
      - [`0004_billing_foundation.sql`](../db/migrations/0004_billing_foundation.sql) — fundação da cobrança.
      - [`0005_review_hardening.sql`](../db/migrations/0005_review_hardening.sql) — endurecimento da revisão.
      - [`0006_billing_provider_and_stripe_hardening.sql`](../db/migrations/0006_billing_provider_and_stripe_hardening.sql) — provedor de cobrança e Stripe.
      - [`0007_billing_contract_and_privileges.sql`](../db/migrations/0007_billing_contract_and_privileges.sql) — contratos e privilégios de cobrança.
      - [`0008_body_measurements_and_skinfolds.sql`](../db/migrations/0008_body_measurements_and_skinfolds.sql) — medidas corporais e dobras cutâneas.
      - [`0009_bilateral_calf_measurements.sql`](../db/migrations/0009_bilateral_calf_measurements.sql) — medidas bilaterais de panturrilha.
      - [`0010_billing_catalog_bridge.sql`](../db/migrations/0010_billing_catalog_bridge.sql) — ligação com o catálogo de cobrança.
      - [`0011_billing_trigger_search_path.sql`](../db/migrations/0011_billing_trigger_search_path.sql) — ajuste de segurança em trigger de cobrança.
      - [`0012_billing_plpgsql_conflict_policy.sql`](../db/migrations/0012_billing_plpgsql_conflict_policy.sql) — política de conflito em PL/pgSQL.
      - [`0013_billing_owner_reservation_scope.sql`](../db/migrations/0013_billing_owner_reservation_scope.sql) — escopo de reservas do proprietário.
      - [`0014_commercial_evolution.sql`](../db/migrations/0014_commercial_evolution.sql) — evolução comercial.
      - [`0015_plan_templates.sql`](../db/migrations/0015_plan_templates.sql) — modelos de planos.

  - [`docs/`](../docs/)
    - [`comandos-aluno.md`](./comandos-aluno.md) — comandos dos bots para o aluno.
    - [`comandos-coach.md`](./comandos-coach.md) — comandos dos bots para o coach/profissional.
    - [`ENTREGA.md`](./archive/ENTREGA.md) — registro de entrega (arquivado).
    - [`ESCOPO.md`](./ESCOPO.md) — escopo do produto.
    - [`ESTRUTURA_PASTAS.md`](./ESTRUTURA_PASTAS.md) — este documento.
    - [`PLANO_COMPLETO.md`](./archive/PLANO_COMPLETO.md) — plano completo (arquivado).
    - [`PLANO_EVOLUCAO_CADIA.md`](./archive/PLANO_EVOLUCAO_CADIA.md) — plano de evolução do Cadia (arquivado).
    - [`PLANO_IMPLEMENTACAO.md`](./archive/PLANO_IMPLEMENTACAO.md) — plano de implementação (arquivado).
    - [`review.md`](./archive/review.md) — revisão técnica (arquivado).
    - [`SEGURANCA.md`](./SEGURANCA.md) — segurança e privacidade.
    - [`SETUP.md`](./SETUP.md) — instalação, configuração e publicação.
    - [`supabase/`](./supabase/)
    - [`operacional/`](./operacional/) — planos e status atuais (ex.: `PLANO_ACAO.md`, `status.md`).

  - [`scripts/`](../scripts/)
    - [`_shared.mjs`](../scripts/_shared.mjs) — utilitários compartilhados pelos scripts.
    - [`create-coach.mjs`](../scripts/create-coach.mjs) — criação de um coach.
    - [`db-push.mjs`](../scripts/db-push.mjs) — aplicação das migrações no banco.
    - [`doctor.mjs`](../scripts/doctor.mjs) — diagnóstico das integrações.
    - [`setup.mjs`](../scripts/setup.mjs) — configuração inicial idempotente.

## Responsabilidade por área

| Área | Responsabilidade principal |
|---|---|
| [`apps/server/`](../apps/server/) | Backend, API, bots, integrações, regras de negócio, cobrança e tarefas agendadas. |
| [`apps/server/src/domain/`](../apps/server/src/domain/) | Regras puras e cálculos que não dependem do canal de comunicação. |
| [`apps/server/src/messaging/`](../apps/server/src/messaging/) | Adapters dos canais externos e normalização de mensagens. |
| [`apps/server/src/repos/`](../apps/server/src/repos/) | Acesso persistente aos dados da aplicação. |
| [`apps/server/src/api/`](../apps/server/src/api/) | Interface HTTP consumida pelo painel web. |
| [`apps/web/`](../apps/web/) | Painel web do coach, usando o App Router do Next.js. |
| [`db/`](../db/) | Banco de dados, dados iniciais e histórico versionado de migrações. |
| [`docs/`](../docs/) | Documentação funcional, técnica, operacional e de segurança. |
| [`scripts/`](../scripts/) | Automação de setup, migrações, diagnóstico e operação. |

## Fluxo estrutural resumido

```text
Telegram / WhatsApp
        │
        ▼
apps/server/src/messaging/
        │ mensagens normalizadas
        ▼
apps/server/src/flows/ ──► apps/server/src/domain/
        │                         │
        │                         ├──► apps/server/src/ai/
        │                         └──► apps/server/src/repos/
        │                                      │
        │                                      ▼
        │                                  db/
        │
        └──► apps/server/src/api/ ◄── apps/web/
```

As regras de negócio ficam concentradas no backend e o acesso aos dados passa
pelos repositórios. O painel web consome a API, enquanto os adapters de
mensageria permitem que os fluxos sejam reutilizados entre Telegram e
WhatsApp.

## Convenções de manutenção

1. Novas páginas do painel devem ficar em [`apps/web/app/`](../apps/web/app/).
2. Componentes visuais compartilhados devem ficar em [`apps/web/components/`](../apps/web/components/).
3. Regras de negócio reutilizáveis devem ficar em [`apps/server/src/domain/`](../apps/server/src/domain/).
4. Integrações com canais externos devem ficar em [`apps/server/src/messaging/`](../apps/server/src/messaging/) ou no módulo de integração correspondente.
5. Consultas e gravações persistentes devem ficar em [`apps/server/src/repos/`](../apps/server/src/repos/).
6. Alterações no banco devem ser adicionadas como uma nova migração em [`db/migrations/`](../db/migrations/), sem editar migrações já aplicadas.
7. Testes unitários e de contrato permanecem próximos ao módulo que validam, usando o sufixo `.test.ts`.
