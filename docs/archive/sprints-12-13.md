# Sprints 12–13 — hardening operacional do MVP Ascenda/Ascenda Coach

## Estado e limites

Esta entrega adiciona mecanismos de segurança e operação sem afirmar que existem
credenciais externas, contas de provedor, Redis disponível, publicação em loja ou
alteração em produção. A ausência de um provedor é tratada como indisponibilidade
segura; não há fallback para envio de conteúdo clínico por outro canal.

Não foram executadas alterações de produção nem publicados dados clínicos. A
migration [`0021_operational_hardening.sql`](../db/migrations/0021_operational_hardening.sql)
é aditiva e deve ser aplicada somente em local/staging após backup e validação.

## Jobs, retry e DLQ

- [`createOperationalJobAdapter()`](../apps/server/src/jobs/operational.ts:17) consolida
  IA, publicação, push e digest em um adapter BullMQ opt-in.
- Sem `BULLMQ_ENABLED=true` e `REDIS_URL`, o adapter é no-op e o scheduler PostgreSQL
  continua sendo o caminho legado.
- Jobs transportam apenas IDs, `operationId`, `dedupeKey` e tipo; prompts, respostas,
  planos completos, tokens e dados clínicos não entram no Redis.
- O padrão BullMQ é de 5 tentativas com backoff exponencial. Falhas do transporte
  não tornam uma mutação já persistida inválida. A fila DLQ é separada por
  `fitapp:dlq`; o worker de produção deve copiar falhas terminais para ela.
- O scheduler PostgreSQL usa `idempotency_key`, backoff e `dead_lettered_at`.
  `scheduled_jobs.last_error` armazena somente o nome da classe do erro.

## Dispositivos e push

Rotas autenticadas:

- `POST /v1/student/devices` e `DELETE /v1/student/devices/:deviceId`;
- `POST /v1/devices` e `DELETE /v1/devices/:deviceId` para coach.

Tokens são persistidos somente no servidor, nunca retornados ou logados. O aluno
precisa de `communications_consent_at`; revogar comunicações revoga os dispositivos
ativos. A remoção filtra pelo proprietário autenticado, evitando IDOR.

[`decidePush()`](../apps/server/src/notifications/policy.ts:44) aplica kill switch,
quiet hours, horário comercial, modo aula e limite de frequência. O conteúdo vem de
uma lista fechada em [`safePushContent()`](../apps/server/src/notifications/policy.ts:64)
e não contém nome, sintoma, medida, prompt, diagnóstico ou plano. Sem provider, o
resultado é `provider_unavailable` e há somente métrica; não há envio alternativo.

## Health, IDs, logs e métricas

- `GET /health` é liveness e `GET /ready` é readiness. O readiness informa apenas
  `database: true/false`; nunca expõe URL, nome de provedor ou chave.
- `X-Request-Id`, `X-Correlation-Id` e `X-Release-Id` são devolvidos nas respostas.
  Um correlation ID recebido só é aceito com caracteres limitados e tamanho máximo.
- `/metrics` expõe contadores/histogramas em memória para API, IA, quota, filas,
  retry/DLQ, sync e push. Em múltiplas réplicas é necessário um coletor externo;
  este registry não pretende substituir Prometheus.
- O logger redige authorization/cookies/tokens, bodies, prompts, respostas, PII e
  segredos. Erros de jobs registram classe, não payload. A auditoria de IA no banco
  continua sendo uma superfície controlada separada de logs operacionais e não deve
  ser exportada para agregadores.

## Segurança e billing

- Rotas student usam `requireStudent`; rotas coach usam `requireCoach`.
- A geração de IA confirma papel profissional, vínculo/tenancy, aluno ativo,
  consentimento de compartilhamento, guardrails, entitlement e quota no servidor.
- `billing_authorize_usage_v2` continua sendo a autoridade de quota/entitlement;
  o cliente não pode liberar provider alterando a UI.
- Checkout, webhook, status e uso existentes não foram substituídos. Retries devem
  reutilizar `operationId`/idempotency key. Erros de sessão, papel, consentimento,
  quota e IDOR devem retornar envelope genérico sem confirmação de existência alheia.

## Comandos locais e staging

```bash
npm ci
npm run typecheck
npm test
npm run build

# Local: aplicar migrations somente no banco de desenvolvimento configurado
npm run db:push

# Staging: preencher TEST_DATABASE_URL explicitamente e habilitar testes reais
TEST_DATABASE_URL='postgresql://...' BILLING_REAL_TESTS=1 npm test --workspace apps/server
```

Não executar `db:push` contra produção neste sprint. Redis/BullMQ e push ficam
desligados até existir infraestrutura e aprovação operacional:

```dotenv
BULLMQ_ENABLED=false
PUSH_ENABLED=false
AI_KILL_SWITCH=false
OFFLINE_SYNC_ENABLED=true
```

Variáveis necessárias para habilitar capacidades são `REDIS_URL` +
`BULLMQ_ENABLED=true` para filas e `PUSH_ENABLED=true` mais um adapter de provider
implementado/injetado no worker para push. Nenhuma credencial é criada por este
documento. `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PUBLIC_URL` e `RELEASE_ID`
continuam necessários conforme o ambiente.

## Rollback e incidentes

1. **IA:** definir `AI_KILL_SWITCH=true`; preservar a fila e responder com template
   manual. Não apagar auditoria nem reprocessar prompts sem revisão.
2. **Push:** definir `PUSH_ENABLED=false`; tokens permanecem revogáveis no servidor,
   e o app continua consultável sem push.
3. **Offline sync:** definir `OFFLINE_SYNC_ENABLED=false`; bloquear novas operações
   offline e manter a reconciliação já armazenada.
4. **Redis:** definir `BULLMQ_ENABLED=false`; confirmar que o scheduler PostgreSQL
   está ativo. Não apagar DLQ antes de exportar somente metadados operacionais.
5. **Migration:** em staging, parar workers, fazer backup, reverter apenas os
   objetos da migration 0021 com procedimento SQL revisado. Nunca editar migrations
   anteriores; em produção a reversão deve ser executada por DBA aprovado.

Alertas mínimos: readiness não pronto, aumento de `jobs_retries_total`/
`jobs_dead_lettered_total`, `ai_quota_blocked_total`, falhas de provider push,
latência/5xx da API, sessões expiradas e falhas de billing/webhook. Alertas não
devem incluir payload, token, prompt, resposta ou PII.

## Blockers externos conhecidos

Não foi possível confirmar nesta entrega: credenciais OpenRouter/Stripe/push,
endpoint ou contrato de um provider push, Redis gerenciado, domínio/certificado,
projeto EAS, publicação nas lojas e execução de migration em staging/produção.
Esses itens permanecem pré-requisitos operacionais, não são inventados pelo código.
