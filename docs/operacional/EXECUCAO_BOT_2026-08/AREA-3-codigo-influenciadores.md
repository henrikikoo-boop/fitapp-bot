# Área 3 — `/codigo`, influenciadores e catálogo único

> Cobre: [Fase B](../PLANO_ACAO_BOT_2026-08/fases/fase-b-codigo.md) (B1–B6),
> [Fase 9](../PLANO_ACAO_BOT_2026-08/fases/fase-09-catalogo.md) (catálogo),
> [Apêndice D](../PLANO_ACAO_BOT_2026-08/apendices/apendice-d-codigo-influencer.md).
> Coordenação: [EXECUCAO_BOT_2026-08.md](../EXECUCAO_BOT_2026-08.md).

**Objetivo:** entregar o `/codigo` para o aluno (5 tipos de benefício), o
modelo de influencers com comissões recorrentes (15%/10%), crédito de dias,
plano Top e payout — tudo em cima do **catálogo único** (`billing_plans`).

## Ordem do catálogo

### P3.1 — Catálogo único (Fase 9 — subagente `ag-catalogo`)
- `billing/catalog.ts`: expor os planos do aluno (basic/ai) no mesmo formato
  do catálogo; `billing/plans.ts` (`listStudentProducts`,
  `buildCheckoutLink`) e `billing/stripe.ts` (`createCheckoutSession`) passam
  a ler do catálogo unificado (Fase 2.8 do PLANO_ACAO.md).
- Manter `products` como camada de compatibilidade durante a transição
  (sem quebrar assinaturas ativas).
- **Aceite:** `/planos` mostra o mesmo conjunto pelo catálogo; teste de
  checkout (staging, Stripe test) gera sessão com o plano correto.

## Passo a passo do `/codigo`

### P3.2 — Schema (B1) — **migração série de banco (1 pessoa)**
- `005x_promo_codes_influencers.sql`:
  - `billing_promo_codes` (code UPPER único 4–80, kind
    `discount_percent|discount_fixed_cents|trial_days|bonus_months|
    gift_months`, value, `apply_to_plan_key?`, audience
    `platform|influencer`, janela `starts_at/expires_at/active`,
    `max_redemptions`, `max_per_student`, `influencer_id?`,
    `rev_share_percent?`).
  - `billing_influencers` (id, owner_student_id, email, code_key, status,
    `free_until`, pix_key, `top_plan_until`).
  - `billing_promo_uses` (code_id, student_id, session_id, created_at, UNIQUE
    code+student), `billing_commission_events`, `billing_affiliate_credits`.
  - RPC `billing_redeem_promo_code` com lock de linha + idempotência (mesmo
    contrato do `billing_redeem_coupon`).
- **Aceite:** migração sobe em staging com `db-push` (teste com
  `TEST_DATABASE_URL`); contrato testado por `migration.test.ts` padrão.

### P3.3 — Módulo de validação (B2/B3) — subagente `ag-codigo-server`
- `billing/promo-codes.ts`: `validatePromoCode(code, student)`,
  `redeemPromoCode`, `previewPromoAmount` — reaproveitando o padrão de
  `billing/coupons.ts` (normalize, janela, limites, anti-stack e
  `max_per_student`).
- `billing/stripe.ts`: `createCheckoutSession` com `promoCode?`:
  - `discount_*` → `discounts:[{promo_code}]` ou cupom temporário (padrão do
    `commercial.ts:111`);
  - `trial_days` → `subscription_data.trial_period_days`;
  - `bonus_months` → ciclo faturado (definir a regra com o dono na B6);
  - `free_period` → `trial_period_days` + `entitled_until` respeitado na
    mensagem de autorização.
- Webhook `checkout.session.completed`: gravar `billing_promo_uses` via RPC
  idempotente + metadados (`subscription_data.metadata.promo_code`).
- **Fronteira:** não toca `billing/coupons.ts` (reaproveita) nem `ai-gate`.
- **Aceite:** teste de contrato novo (Stripe test) para cada tipo de
  benefício; `stripe-contract.test.ts` atualizado; `typecheck`+`test` verdes.

### P3.4 — Bot `/codigo` (B3) — subagente `ag-codigo-bot`
- `flows/router.ts`: rota `lower === '/codigo' || '/promo'` → wizard de 1
  passo "Me manda o código" (ou `codigo:{code}` em callback).
- Resposta: "Código válido" + botão `Assinar com o código`
  (`buy:{code}:{promo}`) e `Ver produtos`.
- `flows/account.ts`: `startCheckout` aceita código (metadata),
  `showProducts` mostra atalho "tem um código? /codigo".
- Anti-abuso: `max_per_student` validado server-side; logs de validação.
- **Aceite:** fluxo 100% por botão; código de `audience=platform` nunca gera
  comissão (teste).

### P3.5 — Influencers + comissões (B4) — subagente `ag-commissions`
- `repos/influencers.ts` + `jobs/commissions.ts` (job mensal, padrão do
  scheduler existente): a partir de `billing_invoices` pagas gera
  `billing_commission_events` (15% 1ª fatura, 10% meses seguintes ativos) e
  `billing_affiliate_credits` (+1 dia? +1 mês no 1º mês pago); cessa em
  cancelamento/refund/chargeback.
- Top: `top_plan_until` reavaliado mensalmente (n/6 com fatura paga no mês
  vigente) com aviso de 7 dias antes do rebaixo.
- `free_until` (1º mês grátis do criador) na aprovação no admin.
- **Aceite:** job rodado em teste contra fixtures produz os eventos
  esperados; nenhum cálculo no cliente (só leitura).

### P3.6 — APIs de leitura (painel e Mini App)
- Rotas já existentes de finance estendidas (somente leitura, sem PII
  desnecessário): resumo por influencer, comissões do mês, créditos, saldo
  para payout. Consumida pela Área 4 (Admin) e pela Área 2 (Indicador).
- **Aceite:** RLS: cada leitura = `influencer_id` OU papel admin.

## Subagentes (paralelismo da área)

| Subagente | Etapas | Dono dos arquivos | Não pode tocar |
|---|---|---|---|
| `ag-catalogo` | P3.1 | `billing/catalog.ts`, `billing/plans.ts` (checkout), `billing/stripe.ts` (somente seção catálogo) | `billing/coupons.ts`, `flows/*` |
| *(migração)* | P3.2 (série) | `db/migrations/005x_*.sql` | qualquer code |
| `ag-codigo-server` | P3.3 | `billing/promo-codes.ts`, `billing/stripe.ts` (sessão+webhook), `coupon-repository`-wrapper | `jobs/`, `flows/` |
| `ag-codigo-bot` | P3.4 | `flows/router.ts` (rota `/codigo`), `flows/account.ts` | `billing/*` interno |
| `ag-commissions` | P3.5–P3.6 | `jobs/commissions.ts`, `repos/influencers.ts`, RPCs de leitura | `billing/`, `flows/`, `api/admin` |

**Ordem:** P3.2 (migração) primeiro e sozinha. Durante P3.2, `ag-catalogo`
(P3.1) pode rodar em separado. Depois do schema: `ag-codigo-server`,
`ag-codigo-bot` e `ag-commissions` paralelos (nenhum arquivo compartilhado —
verificar fronteirases antes de iniciar; se `flows/router.ts` tiver código do
ag-codigo-bot, `ag-*esse trabalho`. qualquer outro agente não o toca).

## Aceite final da Área

- `/codigo` com os 5 tipos de benefício validados em Stripe test (desconto,
  fixo, trial, bônus, gift) e sem stacking.
- Influencer: comissão 15%/10%, crédito de mês, Top n/6 e payout com Pix
  mín. R$50, tudo server-side.
- Catálogo único ativo (`/planos` e Admin na mesma fonte); `billing_redeem_coupon` legado intocado.
- `npm run typecheck && npm test --workspace apps/server` verdes; docs
  (`comandos-aluno.md` → `/codigo`) atualizadas.