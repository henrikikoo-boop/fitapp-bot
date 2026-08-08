# Fase B — `/codigo` (códigos promocionais + influenciadores)
> Apêndice D — o que o código de um influenciador faz: [../apendices/apendice-d-codigo-influencer.md](../apendices/apendice-d-codigo-influencer.md).
> Pré-requisito de arquitetura: [Fase 9 (catálogo único)](fase-09-catalogo.md).


O sistema de cupons existente (`billing/coupons.ts`,
`billing/coupon-repository.ts`, RPC `billing_redeem_coupon`) é **exclusivo do
profissional** (`previewProfessionalCheckout`, `commercial.ts`). O `/codigo`
é o equivalente **para o aluno**, com mais tipos de benefício.

### B1. Modelo de dados (`billing_promo_codes`)

| Campo | Descrição |
|---|---|
| `code` | Normalizado (UPPER, 4–80 chars), único |
| `kind` | `discount_percent` · `discount_fixed_cents` · `trial_days` (7/21d) · `bonus_months` · `gift_months` (gift/testers) |
| `value` | valor por kind (%, R$ fixo, dias, meses) |
| `apply_to_plan_key` | opcional — gift/testers **travam o plano** (ex.: plano Top); influencer não trava preço |
| `audience` | `platform` (gift/testers da própria plataforma) · `influencer` — `platform` **nunca gera comissão** |
| `starts_at` / `expires_at` / `active` | janela de validade |
| `max_redemptions` / `max_per_student` | limites |
| `influencer_id` | opcional — código de influencer/micro-influencer |
| `rev_share_percent` | comissão incidente sobre pagamentos feitos (micro-influencer) |

**Reaproveita o padrão de `coupons.ts`**: `normalizeCode`, validação de janela,
`billing_redeem_promo_code` (RPC com lock de linha + idempotência) — mesmo
contrato do `billing_redeem_coupon` (coupon-repository.ts).

### B2. Checkout integrado (Stripe)

- `billing/promo-codes.ts`: `validatePromoCode`, `redeemPromoCode`,
  `previewPromoAmount`.
- `billing/stripe.ts` `createCheckoutSession` ganha `promoCode?`:
  - `discount_*` → Stripe `discounts: [{ promo_code }]` (ou cupom temporário
    criado no ato — como já é feito em `commercial.ts:111`).
  - `trial_days` → `subscription_data.trial_period_days`.
  - `bonus_months` → nova assinatura com `trial_period_days: 30×N` OU
    ciclo faturado em 12+2 (definir com o dono do produto na B6).
  - `free_period` → `subscription_data.trial_period_days` + campo
    `entitled_until` respeitado em `billing_authorize_usage_v2`/entitlements.
- `checkout.session.completed` → gravar `billing_promo_uses`
  (code_id, student_id, session_id) via RPC idempotente.
- `flows/account.ts`: `startCheckout` aceita código no `subscription_data.metadata` para o webhook confirmar; `/planos` mostra "tem um código? /codigo".

### B3. Bot: `/codigo`

- Rota no `router.ts`: `lower === '/codigo' || '/promo'` → wizard de 1 passo
  ("Me manda o código") ou `codigo:{code}` direto no callback.
- Resposta ao aluno: "Código válido! Segue o link com o desconto aplicado" +
  botão `Assinar com o código` (`buy:{code}:{promo}`) e `Ver produtos`.
- Em `showProducts`/`startCheckout`: campo opcional de código exibido
  (`/codigo` como atalho dinâmico em `helpText`).
- Anti-abuso: 1 resgate por student por código (`max_per_student`), logs de
  validação para monitoramento (impacto do painel `/finance/ai-costs`).
- Códigos da plataforma (gift/testers) usam a mesma rota; `audience=platform`
  nunca gera comissão nem crédito de afiliado.

### B4. Influencers — afiliado recorrente (regras fechadas 07/08/2026)

**Contrato do programa:**

| Regra | Detalhe |
|---|---|
| Código do criador | único por influenciador (`CREATOR_xxx`) — é o "gift" dele para o público; atribuição no **1º resgate** do aluno |
| Benefício do aluno | `trial_days` estendido (ex.: 21 dias) — **nunca desconto** no preço; não-stack (1 código por assinatura) |
| 1º mês grátis do criador | na aprovação no admin: `free_until = now + 30 dias` (precisa usar e postar conteúdo); não gera comissão de ninguém |
| Comissão | **15% da 1ª fatura paga** + **10% de cada mês seguinte enquanto a assinatura do indicado estiver ativa e paga**; cessa em cancelamento/refund/chargeback |
| Crédito de acesso | +1 mês de uso grátis para o criador por indicação que atingiu a **1ª fatura paga** (trial NÃO conta); acumula |
| Plano Top | 6+ indicados com fatura paga **no mês vigente** → plano mais caro liberado para o criador; reavaliado mensalmente; perde com aviso de 7 dias |
| Payout | dinheiro com mínimo **R$ 50/mês** (acumulável), Pix pelo portal; crédito de meses é separado do dinheiro |

**Cálculo mensal** (job mensal, baseado em `billing_invoices` pagas — como o
`recordInvoice` do `stripe.ts`): gera `billing_commission_events`
(influencer_id, month, invoice_id, pct, amount_cents, status) e
`billing_affiliate_credits` (dias de uso). Tabela base:
`billing_influencers` (id, owner_student_id, email, code_key, status,
`free_until`, pix_key, top_plan_until).
**Saldo/painel:** visível no admin (`api/routes/finance.ts`) e no portal
do indicador (Fase 11).

**Dependências:** Fase A (limpeza) e a Fase 2.8 do PLANO_ACAO (unificação do
catálogo — `/planos` usa `products`, o painel usa `billing_plans`/`catalog`).
Ideal criar o checkout novo direto em cima do catálogo unificado.

**Esforço:** G (6–8 dias) — maior fase do plano. Revisão 07/08/2026: a
estimativa anterior (4–6 dias) parecia apertada frente à superfície real
(5 tipos de benefício no Stripe, job de comissão mensal, anti-abuso,
integração com o catálogo unificado) — sozinha comparável ao tamanho da
Fase 11 (Admin).