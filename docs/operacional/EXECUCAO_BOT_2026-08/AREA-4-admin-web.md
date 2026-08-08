# Área 4 — Admin web (plataforma)

> Cobre: [Fase 11](../PLANO_ACAO_BOT_2026-08/fases/fase-11-admin-web.md)
> (11.1–11.2), wireframes [Admin (3.x)](../PLANO_ACAO_BOT_2026-08/wireframes/admin/),
> auditoria de rotas (Fase A5).
> Coordenação: [EXECUCAO_BOT_2026-08.md](../EXECUCAO_BOT_2026-08.md).

**Objetivo:** `apps/web` vira o painel **exclusivo de Admin da plataforma**
(nada de coach): afiliados, comissões, payouts, cupons/gifts, relatórios e
monitoramento — sobre a Admin API existente (`/internal/admin` + `admin_users`).

## Etapas

### P4.1 — Base do Admin (shell + auth) — subagente `ag-admin-base`
- Manter login Supabase atual; página `/` passa a ser o **dashboard** da
  plataforma (wireframes 3.1–3.2: visão geral de alunos, receita, afiliados).
- `apps/web/lib/api.ts`: cliente para a Admin API (`/internal/admin`) com o
  token opaco injetado **server-side** (route handlers/proxy) — o token nunca
  chega ao browser.
- **Aceite:** dashboard lê da Admin API; nenhum token em `NEXT_PUBLIC_*`.

### P4.2 — Remoção definitiva dos resíduos (Fase A5 — mesmo agente)
- Apagar páginas mapeadas na Área 0 (P0.3): `agenda`, `alunos`, `inbox`,
  `revisao`, `relatorios` (coach), `financeiro` (resíduo) — **mantém**
  `assinatura/*` (retorno de checkout do aluno) e `login`.
- `components/Shell.tsx` atualizado para o menu do Admin (sem link de coach).
- **Aceite:** `npm run build --workspace apps/web` limpo; roteamento sem
  páginas mortas; nenhum `/v1`/`/api` de coach chamado a partir da web.

### P4.3 — Cupons e gifts da plataforma (wireframes 3.7)
- Tela para criar/revogar códigos `audience=platform` (gift/testers), ver
  resgates (`billing_promo_uses`) e conversão de testers em pagantes.
- **Aceite:** criar código → usar `/codigo` no bot → aparecer no painel.

### P4.4 — Monitoramento e relatórios (wireframes 3.3–3.6, 3.10, 3.19–3.20)
- Fila/jobs (BullMQ + `scheduled_jobs`), assinaturas, financeiro da
  plataforma, relatórios simples; pendências/estados globais (contagens sem
  PII). O que ainda não tiver dado (ex.: métricas de streaming da Área 1)
  entra como estado vazio, não como tela bloqueada.
- **Aceite:** cada seção com contador real de produção ou placeholder
  declarado; sem segredo no client.

### P4.5 — Afiliados (11.1 — **após Área 3**)
- `afiliados`: lista de criadores (código, status, ativos, comissão do mês),
  aprovar perfil, suspender, habilitar 1º mês grátis (`free_until`).
- `comissoes`: mês a mês (`billing_commission_events`), assinaturas que
  geraram, cancelamentos.
- `payouts`: fila de solicitações (mín. R$ 50), confirmar Pix, histórico.
- **Aceite:** os fluxos dos wireframes 3.8/3.9 funcionam ponta a ponta com os
  dados da Área 3; nenhum cálculo de comissão no cliente.

## Subagentes (paralelismo da área)

| Subagente | Etapas | Dono dos arquivos | Não pode tocar |
|---|---|---|---|
| `ag-admin-base` | P4.1–P4.2 | `apps/web/app/**` (excl. páginas de área abaixo), `lib/api.ts`, `components/Shell.tsx` | `apps/server/src/**`, `apps/mini-app/**` |
| `ag-admin-plataforma` | P4.3–P4.4 | `apps/web/app/cupons*`, `apps/web/app/relatorios*`, `apps/web/app/monitoramento*` (novas) | `app/afiliados*`, `app/payouts*` |
| `ag-admin-afiliados` | P4.5 | `apps/web/app/afiliados*`, `apps/web/app/comissoes*`, `apps/web/app/payouts*` | `apps/server/src/**` |

**Ordem:** P4.1/P4.2 primeiro (base). Depois P4.3/P4.4 (`ag-admin-plataforma`)
e P4.5 (`ag-admin-afiliados`) em paralelo — arquivos distintos. P4.5 só tem
dados reais quando a Área 3 fechar (B4–B6); se o prazo apertar, P4.5 pode
começar com stubs declarados e trocar a fonte depois.

## Aceite final da Área

- `apps/web` só expõe Admin (auditável: nenhuma rota coach).
- Afiliados/comissões/payouts/cupons funcionais com dados da Área 3;
  autenticação e tokens seguros (nada de token no client).
- `npm run build --workspace apps/web` + `typecheck` verdes; wireframes 3.x cobertos.