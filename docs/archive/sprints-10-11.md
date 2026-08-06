# Sprints 10–11 — dieta e treino assistidos por IA

## Entrega

O MVP agora trata dieta e treino como geração assistida: a IA monta um rascunho
estruturado, o servidor calcula os alvos nutricionais, e um profissional precisa
aprovar antes da publicação para um aluno vinculado.

### Pipeline seguro

1. Ownership e papel profissional são verificados em [`apps/server/src/ai/access.ts`](../apps/server/src/ai/access.ts).
2. Consentimento, anamnese completa e todos os BLOCK/WARN são avaliados em [`apps/server/src/domain/guardrails.ts`](../apps/server/src/domain/guardrails.ts).
3. Entitlement e quota são reservados antes do provedor através de [`apps/server/src/billing/ai-gate.ts`](../apps/server/src/billing/ai-gate.ts).
4. O retorno do modelo passa pelos contratos Zod em [`packages/contracts/src/index.ts`](../packages/contracts/src/index.ts) e é sanitizado em [`apps/server/src/ai/schemas.ts`](../apps/server/src/ai/schemas.ts).
5. Calorias e macros permanecem nos alvos determinísticos calculados por [`apps/server/src/domain/nutrition.ts`](../apps/server/src/domain/nutrition.ts); os números nutricionais enviados pelo modelo são descartados.
6. A geração fica `pending_review`; publicação automática de conteúdo clínico vinculado não é permitida.
7. Reserva, resultado do provedor e confirmação seguem a operação idempotente existente. A geração também guarda [`operation_id`](../db/migrations/0020_ai_sprints_10_11.sql) para reprocessamentos seguros.

## API

Rotas autenticadas de coach:

- `POST /api/students/:studentId/ai/:kind/generate` e equivalente `/v1`: gera `diet` ou `workout` e retorna um rascunho pendente.
- `PATCH /api/plans/:planId`: edita rascunho. Conteúdo de IA passa novamente pelo schema e recebe diff resumido.
- `POST /api/plans/:planId/approve`: registra aprovação profissional sem publicar.
- `POST /api/plans/:planId/reject`: rejeita e arquiva com auditoria.
- `POST /api/plans/:planId/publish`: publica apenas após aprovação de IA e notifica o aluno.
- `GET /api/review-queue`: fila do painel web.
- `GET /v1/coach/reviews` e `PATCH /v1/coach/reviews/:planId/status`: superfície legada do Ascenda Coach preservada, agora com `review_diff` resumido.

O aluno continua limitado às superfícies de consulta de plano ativo em [`apps/server/src/api/student.ts`](../apps/server/src/api/student.ts). Não existem rotas de aluno para editar, aprovar ou publicar prescrição profissional.

## BLOCK e WARN

BLOCK antes do provedor: menoridade, gestação/lactação, histórico de transtorno
alimentar, condição crônica relevante, medicação contínua, IMC extremo,
consentimento ausente e anamnese incompleta.

WARN: contexto adicional insuficiente, restrição fora do catálogo conhecido,
IMC fora da faixa de referência, volume/frequência suspeitos, linguagem clínica
ou promessa de resultado no treino. Alergias e restrições absolutas invalidam a
saída e não geram plano utilizável.

## Clientes

- O painel Next.js ganhou geração por aluno em [`apps/web/app/alunos/[id]/page.tsx`](../apps/web/app/alunos/[id]/page.tsx), editor seguro em [`apps/web/components/PlanEditor.tsx`](../apps/web/components/PlanEditor.tsx) e fluxo separado de aprovação/publicação em [`apps/web/app/revisao/page.tsx`](../apps/web/app/revisao/page.tsx).
- O Ascenda Coach ganhou geração simplificada e a tela C2 em [`apps/mobile-coach/app/(app)/students/[id].tsx`](../apps/mobile-coach/app/(app)/students/[id].tsx) e [`apps/mobile-coach/app/(app)/review.tsx`](../apps/mobile-coach/app/(app)/review.tsx).
- O Ascenda aluno não recebeu edição nem publicação de prescrição vinculada; nutrição e treino continuam somente leitura do conteúdo ativo, além do registro de aderência/execução já existente.

## Auditoria, configuração e operação

A migração [`db/migrations/0020_ai_sprints_10_11.sql`](../db/migrations/0020_ai_sprints_10_11.sql) adiciona versões de prompt/guardrail, decisão, fallback, operação idempotente, conteúdo original, diff e eventos de revisão. Os eventos não devem conter prompt, resposta bruta ou payload clínico.

Configurações novas em [`apps/server/src/config.ts`](../apps/server/src/config.ts):

- `AI_REQUEST_TIMEOUT_MS` — padrão 60 segundos, máximo 120 segundos.
- `AI_MAX_TOKENS` — padrão 4.000, máximo 12.000.

O cliente OpenRouter só tenta fallback para falhas transitórias (`429`, `5xx`,
rede e timeout). Falha estrutural de contrato não é repetida; a API oferece
fallback humano/template sem criar prescrição clínica automática.

## Testes e blockers externos

Testes unitários de guardrails, schemas, diff e contratos estão em [`apps/server/src/domain/guardrails.test.ts`](../apps/server/src/domain/guardrails.test.ts), [`apps/server/src/ai/schemas.test.ts`](../apps/server/src/ai/schemas.test.ts) e [`packages/contracts/src/index.test.ts`](../packages/contracts/src/index.test.ts). Testes de rotas confirmam a composição sem chamar OpenRouter real em [`apps/server/src/api/routes.test.ts`](../apps/server/src/api/routes.test.ts).

Validações locais registradas:

- `npm run typecheck --workspaces --if-present` — aprovado para server, web, mobile student e mobile coach.
- `npm test --workspaces --if-present` — 176 testes, 174 aprovados, 2 skipped, 0 falhas.
- `npm run build --workspaces --if-present` — aprovado; também foram exportados os bundles Android do Ascenda Coach e Ascenda aluno.
- Não há chave OpenRouter, Supabase ou Redis real necessária para os testes unitários; a migração precisa ser aplicada no ambiente alvo antes do tráfego de produção.

Blockers externos para aceite operacional: aplicar a migração 0020 em cada
ambiente Supabase, validar o entitlement profissional/quota no banco de
produção, configurar `OPENROUTER_API_KEY` somente no servidor e executar uma
revisão clínica humana dos templates/prompts antes do uso com alunos reais.

Não fazem parte destes sprints: foto de refeição, gamificação e HealthKit.
