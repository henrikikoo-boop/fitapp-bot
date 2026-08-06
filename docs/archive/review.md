# Revisão de planos, cobranças e limitações

**Data da revisão:** 02/08/2026  
**Escopo:** código TypeScript, migrações SQL, scripts de configuração e documentação existente. Também foi consultado o Supabase online.

**Atualização desta entrega:** a evolução comercial foi implementada no repositório em [`0014_commercial_evolution.sql`](../db/migrations/0014_commercial_evolution.sql:1), no módulo [`commercial.ts`](../apps/server/src/billing/commercial.ts:1), nas rotas autenticadas e no painel web. A aplicação no Supabase, a configuração dos preços na conta Stripe e o rollout dos containers ainda dependem da execução operacional descrita ao final deste documento.

> **Atualização pós-ativação:** as conclusões de divergência abaixo registram o
> estado antes da ativação. Depois da revisão, as migrações 0004–0007 e as
> pontes 0010–0013 foram aplicadas no Supabase, o catálogo Stripe foi alinhado
> e as RPCs de quota foram validadas com smoke tests transacionais.

## Resumo executivo

Há duas camadas de billing coexistindo:

1. Um fluxo legado de `products`, `subscriptions`, checkout e portal Stripe, presente no banco online e usado pelo `/planos`.
2. Um novo catálogo de seis planos, entitlements, quotas, cupons e RPCs transacionais, implementado no código e nas migrações, mas ainda não aplicado no banco online.

No Supabase, `schema_migrations` contém `0001_init.sql`, `0002_rls.sql`, `0003_invites.sql`, `0008_body_measurements_and_skinfolds.sql` e `0009_bilateral_calf_measurements.sql`. As migrações de billing [`0004_billing_foundation.sql`](../db/migrations/0004_billing_foundation.sql:1), [`0005_review_hardening.sql`](../db/migrations/0005_review_hardening.sql:1), [`0006_billing_provider_and_stripe_hardening.sql`](../db/migrations/0006_billing_provider_and_stripe_hardening.sql:1) e [`0007_billing_contract_and_privileges.sql`](../db/migrations/0007_billing_contract_and_privileges.sql:1) não estão aplicadas.

As tabelas `billing_*` e a RPC `billing_authorize_usage_v2` não existem online. O código novo que chama essa RPC para reservar consumo de IA/Whisper não está operacional contra o banco atual, mesmo que o catálogo TypeScript esteja correto.

## O que existe no código

### Catálogo implementado

O catálogo está em [`PLAN_CATALOG`](../apps/server/src/billing/catalog.ts:10) e define preços em centavos de BRL, público, capacidades, quotas e elegibilidade de trial.

| Plano | Preço no catálogo | Público | Capacidades principais | Quotas mensais |
|---|---:|---|---|---|
| Aluno Starter | R$ 19,90 | aluno | interações | 20 interações |
| Aluno Full | R$ 29,90 | aluno | IA, Whisper, conteúdo profissional e preço de vínculo | 30 min Whisper, 8 dietas, 8 treinos, 100 interações |
| Aluno PRO | gratuito | aluno convidado | conteúdo profissional publicado | sem IA, sem Whisper |
| Profissional Starter | R$ 49,90 | profissional | IA e conteúdo publicado | 100 dietas, 100 treinos, 10 gerações por aluno ativo |
| Profissional Growth | R$ 119,90 | profissional | IA, Whisper e conteúdo publicado | 600 min Whisper, 250 dietas, 250 treinos, 20 gerações por aluno ativo |
| Profissional TOP | R$ 189,90 | profissional | IA, Whisper e conteúdo publicado | 1.200 min Whisper, 500 dietas, 500 treinos, 50 gerações por aluno ativo |

Os valores são confirmados por [`PLAN_CATALOG`](../apps/server/src/billing/catalog.ts:10) e pelos testes em [`billing.test.ts`](../apps/server/src/billing/billing.test.ts:105).

### Trial

O código define trial de sete dias para Aluno Full e Profissional TOP. Os orçamentos separados estão em [`TRIAL_BUDGETS`](../apps/server/src/billing/catalog.ts:18):

- Aluno Full: 10 minutos Whisper, 2 dietas, 2 treinos e 25 interações;
- Profissional TOP: 100 minutos Whisper, 20 dietas, 20 treinos e 5 gerações por aluno ativo.

O cálculo de elegibilidade, expiração e separação entre quota de trial e quota mensal existe em [`resolveEntitlements()`](../apps/server/src/billing/entitlements.ts:14). Não foi encontrado no checkout atual um fluxo completo para criar trial, impedir abuso por conta/telefone, enviar avisos de 72h/24h ou converter explicitamente o trial para o plano pago.

### Quotas e limitações técnicas

O módulo [`metering.ts`](../apps/server/src/billing/metering.ts:1) implementa:

- ciclo mensal com timezone `America/Sao_Paulo`;
- quota global e quota por aluno ativo;
- limite de aviso em 80% e bloqueio em 100%;
- reserva antes do provedor;
- confirmação após sucesso;
- liberação/expiração em falha;
- chave de idempotência por proprietário, ciclo, quota e operação.

O gate de provedor em [`reserveProviderUsage()`](../apps/server/src/billing/ai-gate.ts:36) faz a chamada à RPC `billing_authorize_usage_v2`. Os fluxos de IA de [`generate.ts`](../apps/server/src/ai/generate.ts:72) usam esse gate.

**Limitação crítica:** essas reservas dependem das funções e tabelas de [`0004_billing_foundation.sql`](../db/migrations/0004_billing_foundation.sql:23) e das correções de [`0005_review_hardening.sql`](../db/migrations/0005_review_hardening.sql:29), [`0006_billing_provider_and_stripe_hardening.sql`](../db/migrations/0006_billing_provider_and_stripe_hardening.sql:55) e [`0007_billing_contract_and_privileges.sql`](../db/migrations/0007_billing_contract_and_privileges.sql:1). Como elas não estão no banco online, a enforcement nova não pode ser considerada validada em produção.

### Entitlements e acesso à IA

[`canUseAi()`](../apps/server/src/billing/plans.ts:99) exige perfil `ai` e, quando Stripe está configurado, uma assinatura ativa. O gate também bloqueia Aluno PRO e capacidades incompatíveis no servidor.

Se Stripe não estiver configurado, [`canUseAi()`](../apps/server/src/billing/plans.ts:99) retorna acesso para qualquer aluno com perfil `ai`. Isso é útil em desenvolvimento, mas não deve ser tratado como política comercial de produção.

## O que existe no banco online

A consulta online encontrou somente os quatro produtos legados abaixo, todos ativos e com `stripe_price_id` preenchido:

| Código legado | Nome | Preço |
|---|---|---:|
| `student_basic` | Assistente Fitness Básico | R$ 29,90 |
| `student_ai` | Assistente com IA | R$ 49,90 |
| `coach_starter` | Coach — até 25 alunos | R$ 97,00 |
| `coach_pro` | Coach Pro — até 100 alunos | R$ 197,00 |

Esses registros vêm de [`seed.sql`](../db/seed.sql:9). O bot lista produtos legados por meio de [`listStudentProducts()`](../apps/server/src/billing/plans.ts:19), filtrando produtos ativos com `grants_profile`; portanto, `/planos` não lista o catálogo novo de seis planos.

## Checkout, portal e eventos Stripe

### Implementado

- Checkout recorrente mensal de aluno em [`createCheckoutSession()`](../apps/server/src/billing/stripe.ts:42);
- vínculo do checkout ao aluno por `client_reference_id` e metadata;
- portal de cobrança em [`createBillingPortalSession()`](../apps/server/src/billing/stripe.ts:78);
- validação de assinatura do webhook por corpo bruto;
- eventos tratados: `checkout.session.completed`, criação/atualização/exclusão de assinatura, `invoice.paid` e `invoice.payment_failed` em [`handleStripeEvent()`](../apps/server/src/billing/stripe.ts:103);
- criação idempotente de produtos/preços e webhook no script [`setup.mjs`](../scripts/setup.mjs:123).

### Não comprovado ou não implementado

- checkout de planos profissionais do novo catálogo;
- Stripe Connect, Connected Accounts ou split/application fee;
- ledger de preço de tabela, desconto, custo Stripe, comissão, payout, refund e chargeback;
- reconciliação diária Stripe versus banco;
- prorrata de upgrade/downgrade;
- política completa de `past_due`, `unpaid`, grace period e continuidade do Aluno PRO;
- criação e conversão controlada de trials;
- checkout usando os códigos `student_starter`, `student_full`, `student_pro`, `professional_starter`, `professional_growth` e `professional_top`.

O endpoint financeiro em [`routes.ts`](../apps/server/src/api/routes.ts:312) é um relatório sobre `payments` e `subscriptions` legados; ele não expõe usage, quotas, entitlements, margem, comissão ou reconciliação.

## Cupons

Há validação em [`validateCoupon()`](../apps/server/src/billing/coupons.ts:21), com suporte a 5%, 10% e 15%, vigência, limite de uso, proprietário e bloqueio de stacking. O repositório [`redeemCoupon()`](../apps/server/src/billing/coupon-repository.ts:8) espera a RPC `billing_redeem_coupon` para gravação transacional.

O código de cupons não está conectado ao checkout do Stripe, a uma rota de aplicação de cupom ou à interface de compra. Portanto, cupons estão **parcialmente implementados**: regras e contrato existem, operação comercial end-to-end não.

## Comparação com o planejamento

O plano em [`PLANO_EVOLUCAO_CADIA.md`](./PLANO_EVOLUCAO_CADIA.md:336) descreve decisões comerciais mais amplas que o código atual ainda não cobre:

| Item planejado | Situação real |
|---|---|
| Catálogo versionado de seis planos | Catálogo TypeScript existe; banco online ainda usa quatro produtos legados |
| Trial de 7 dias sem cartão | Regras puras existem; criação, antiabuso, avisos e conversão não foram comprovados |
| Quotas sem rollover, reserva e hard limit | Implementado em código/RPCs planejadas; RPCs não estão online |
| Stripe Standard e taxa embutida | Decisão documentada; Connected Accounts, fee e ledger não implementados |
| Cupons auditáveis 5/10/15% | Validação e RPC esperada existem; checkout/UI/reconciliação não estão ligados |
| Agenda Google no TOP | Planejada, sem implementação encontrada |
| Relatórios HTML e exportação segura | Planejados; não há módulo de relatório HTML/exportação no código revisado |
| Limites de profissionais por plano | Existe `seat_limit` legado; quotas do catálogo novo não atualizam esse limite |
| Usage visível no painel | Não implementado; painel mostra financeiro legado e progresso |
| Reconciliação Stripe diária | Não implementada como job operacional |
| WhatsApp controlado e fail-closed | Adapter existe, mas runtime atual não está habilitado e a validação permite sucesso quando o app secret está ausente |
| Workers, fila e DLQ | Scheduler em processo existe; Redis está disponível, mas não há worker/BullMQ/DLQ implementado |

O documento [`PLANO_IMPLEMENTACAO.md`](./PLANO_IMPLEMENTACAO.md:126) também está desatualizado: ainda lista produtos antigos, tabela `usage_tracking` e Whisper como próximos passos, enquanto a base nova de billing está no repositório mas não foi aplicada no Supabase.

## Riscos prioritários

### P0 — divergência de billing em produção

Aplicar e validar as migrações 0004–0007 em ambiente controlado, depois confirmar RPCs, RLS, grants e dados de catálogo antes de habilitar o novo gate de IA/Whisper.

### P0 — duas fontes de verdade de preço

Escolher entre migrar `products` legados para o catálogo novo ou criar uma ponte explícita. Bot e checkout devem consultar a mesma versão de catálogo, com o `stripe_price_id` correspondente.

### P1 — completar fluxo comercial

Implementar ou marcar explicitamente como fora do escopo: trial, cupons no checkout, upgrade/downgrade, prorrata, inadimplência, refund, chargeback, comissão e portal profissional.

### P1 — enforcement e observabilidade

Adicionar usage/entitlement no painel, alertas de 80%, bloqueio acionável, reconciliação e métricas por plano. Executar os testes de integração reais com `TEST_DATABASE_URL` e `BILLING_REAL_TESTS=1`; atualmente eles são explicitamente pulados sem essas variáveis.

### P1 — segurança operacional

Rotacionar credenciais que já circularam no histórico local e manter os artefatos de configuração local fora do Git. Não liberar produção com segredos expostos ou WhatsApp fail-open.

## Critério de prontidão para billing

- [ ] Migrações 0004–0007 aplicadas no Supabase e registradas;
- [ ] Catálogo de planos e produtos Stripe reconciliado;
- [ ] RPCs de reserva, confirmação, liberação, expiração e Stripe verificadas;
- [ ] RLS e privilégios testados com `authenticated`, `anon` e `service_role`;
- [ ] `/planos` usa os códigos do catálogo ativo;
- [ ] Checkout, webhook, cancelamento e falha de pagamento testados em sandbox;
- [ ] Trial, quota, cupom e idempotência cobertos por testes reais;
- [ ] Usage, saldo, reset e upgrade visíveis no painel;
- [ ] Ledger, reconciliação, refund, chargeback e comissão definidos;
- [ ] Agenda e relatórios marcados como implementados ou removidos da oferta;
- [ ] Secrets, MFA, webhook e runbook de rollback revisados.

**Conclusão atual:** a fundação de planos, entitlements, quotas, proteção de provedores, catálogo de produtos e preços Stripe está online. Esta entrega adiciona no código a primeira versão operacional do checkout profissional com Stripe Connect Express, onboarding de recebimento, ledger imutável, trials de profissional TOP com expiração, cupons no checkout, agenda MVP e relatório avançado. A migração 0014 e a configuração dos Prices/Connected Accounts ainda precisam ser aplicadas e validadas no ambiente de produção; portanto não se deve anunciar esses fluxos como ativos até concluir o runbook abaixo.

## Entrega comercial implementada no repositório

- [`createProfessionalCheckoutSession()`](../apps/server/src/billing/commercial.ts:104) usa preços do catálogo `billing_plans`, cupom validado no servidor, `application_fee_percent` e `transfer_data.destination` do Connect.
- [`createConnectOnboarding()`](../apps/server/src/billing/commercial.ts:158) cria/retoma uma conta Express e gera o link de onboarding; o checkout falha fechado enquanto `charges_enabled` e `payouts_enabled` não estiverem ativos.
- A migração adiciona `billing_orders`, `billing_ledger_entries`, transições de trial, agenda e snapshots de relatórios, com RLS sem políticas públicas e ledger sem update/delete.
- Eventos Stripe de invoice paga, refund e dispute alimentam o ledger por chaves idempotentes; o cupom só é consumido depois de `checkout.session.completed`.
- O painel expõe Plano profissional, Agenda, Ledger comercial e Relatórios avançados; a API mantém ownership explícito por coach.

## Runbook para colocar em produção

1. Fazer backup e rodar `npm run db:push` com `DATABASE_URL` apontando para o banco de produção; confirmar `0014_commercial_evolution.sql` em `schema_migrations`.
2. Rodar `node scripts/setup.mjs` com Stripe e Supabase configurados. O script cria/alinha Prices dos seis planos pagos e atualiza o webhook com refunds e disputes.
3. Definir `STRIPE_CONNECT_APPLICATION_FEE_PERCENT`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PUBLIC_URL`, `WEB_APP_URL` e os `NEXT_PUBLIC_*` no ambiente de produção. Nunca colocar `STRIPE_SECRET_KEY` no bundle web.
4. Executar `npm run typecheck --workspaces --if-present`, `npm run build --workspaces --if-present` e os testes; depois publicar com `docker compose up -d --build`.
5. Validar em modo de teste: onboarding Connect, trial único/expiração, checkout com cupom, invoice paga, refund e dispute; confirmar ledger, entitlement e reconciliação antes de trocar chaves para live.
