# Exegese de rotas web — Área 0 (P0.3)

> Auditoria página a página de `apps/web/app/*` — data: 08/08/2026.
> Objetivo: classificar cada rota como **MANTER / RESÍDUO / MIGRAR** para a
> [Área 4](AREA-4-admin-web.md) iniciar com a lista pronta. Nada foi removido
> nesta etapa (a remoção é da P4.2).

## Fonte da verdade (servidor hoje)

Após a P0.2, `apps/server/src/server.ts` registra **somente**:

| Prefixo | Rotas | Arquivo |
|---|---|---|
| (raiz) | `GET /health`, `GET /ready` | `api/health.ts` |
| (raiz) | `GET /metrics` | `api/metrics.ts` |
| (raiz, gated) | `POST /webhooks/telegram`, `POST /webhooks/stripe` | `server.ts` |
| `/internal/admin` | `overview`, `queues`, `ai-usage`, `users`, `users/:id` | `api/admin/routes.ts` |

Não existem mais prefixos `/api` nem `/v1`. O `apps/web` (dois clientes:
`api()` → `/api/*` e `apiV1` → `/v1/*`) chama apenas rotas **que não existem**
→ todas as páginas de dados retornam 404 hoje. Isso reforça o destino RESÍDUO.

## Tabela por rota

| Rota | Arquivo | Depende de (API) | API existe hoje? | Destino |
|---|---|---|---|---|
| `/` (raiz) | `app/page.tsx` | `GET /v1/students`, `GET /api/finance/summary`, `GET /api/review-queue`, `GET /v1/coach/summary` | Não | **MIGRAR** — vira o dashboard Admin (P4.1), lendo `/internal/admin` |
| `/agenda` | `app/agenda/page.tsx` | `GET/POST /api/agenda`, `DELETE /api/agenda/:id` | Não | **RESÍDUO** (remover na P4.2) |
| `/alunos` | `app/alunos/page.tsx` | `GET /api/students`, `POST /api/invites` | Não | **RESÍDUO** (remover na P4.2) |
| `/alunos/[id]` | `app/alunos/[id]/page.tsx` | `GET/POST /api/students/:id*`, `plan-templates`, `plans/*` | Não | **RESÍDUO** (remover na P4.2) |
| `/assinatura` | `app/assinatura/page.tsx` | nenhuma (estática — retorno portal Stripe) | — | **MANTER** |
| `/assinatura/sucesso` | `app/assinatura/sucesso/page.tsx` | nenhuma (retorno de checkout) | — | **MANTER** |
| `/assinatura/cancelado` | `app/assinatura/cancelado/page.tsx` | nenhuma (checkout abandonado) | — | **MANTER** |
| `/financeiro` | `app/financeiro/page.tsx` | `/api/finance/*`, `/api/billing/*` (incl. `CommercialBillingPanel`) | Não | **RESÍDUO** (remover na P4.2) |
| `/inbox` | `app/inbox/page.tsx` | `GET /v1/coach/inbox` | Não | **RESÍDUO** (remover na P4.2) |
| `/login` | `app/login/page.tsx` | Supabase apenas (`auth.signInWithPassword`) | Sim (terceiro) | **MANTER** (base do admin Supabase, P4.1) |
| `/relatorios` | `app/relatorios/page.tsx` | `GET /api/reports/advanced` | Não | **RESÍDUO** (remover na P4.2) |
| `/revisao` | `app/revisao/page.tsx` | `GET /api/review-queue`, `/api/plans/:id/*` | Não | **RESÍDUO** (remover na P4.2) |

## Navegação / layout

- `app/layout.tsx`: sem links (só metadata + globals.css).
- Menu global `components/Shell.tsx` (linhas 8–16): `/` "Visão geral", `/alunos`,
  `/revisao`, `/inbox`, `/agenda`, `/relatorios`, `/financeiro`.
- `/login` chamado por `Shell.tsx` quando sem sessão (e no logout).
- `CommercialBillingPanel.tsx` (dentro de `/financeiro`) monta
  `${base}/assinatura/sucesso` e `${base}/financeiro` (checkout/onboarding).
- `assinatura/*` mantém: `billing/plans.ts` usa
  `success_url = {WEB_APP_URL}/assinatura/sucesso`,
  `cancel_url = .../assinatura/cancelado` e portal return
  `.../assinatura` (usado por `/assinatura` do bot em `flows/account.ts` — **não confundir com a rota web coach**).
- Apps mobile (`apps/mobile-coach`, `apps/mobile-student`) não referenciam rotas web.

## Observações

1. Todas as páginas que buscam dados estão quebradas (404) — nem uma é
   alcançável em produção; o RESÍDUO é seguro para remover.
2. `login` e `assinatura/*` são as únicas mantidas pela Área 4 (sem
   dependência da API Fastify).
3. A rota `/` não está na lista de remoção da P4.2 — é a base do novo dashboard
   Admin (P4.1): **MIGRAR**.
4. `apps/server/src/api/auth.ts` (JWT antigo coach/aluno) era código morto —
   **removido na P0.2** (verificado: nenhum import; aceite de grep).
5. Fechamento proposto para a P4.2: apagar `agenda`, `alunos/`, `inbox`,
   `revisao`, `relatorios`, `financeiro`; reaproveitar `Shell.tsx` para o menu
   Admin; manter `assinatura/*` e `login`.

## Aceite

- [x] Rotas mapeadas (12 prefixos, 4 retornos Stripe/Supabase mantidos).
- [ ] Área 4 inicia já com esta lista (P4.1 dashboard, P4.2 remoção).