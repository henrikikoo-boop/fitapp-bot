# Fase 9 — Unificação do catálogo `/planos` (Fase 2.8)


Ponto de contato com o `/codigo` (mesma sessão de checkout). Trocar o
consumidor de `products` (tabela legada) por `billing_plans` (`catalog.ts`) em:

- `billing/plans.ts` `listStudentProducts` / `buildCheckoutLink`
- `billing/stripe.ts` `createCheckoutSession`

**Esforço:** M (depende da unificação do catálogo) — ver `docs/operacional/PLANO_ACAO.md` Fase 2.8.