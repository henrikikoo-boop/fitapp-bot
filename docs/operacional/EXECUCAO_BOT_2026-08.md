# Execução — Plano de Ação do Bot 2026-08 (etapas por área)

**Data:** 07/08/2026 (desdobramento do `PLANO_ACAO_BOT_2026-08.md`).
**Objetivo:** transformar o plano de produto em **passos executáveis por
área**, com corte em etapas menores, aceites verificáveis e **divisão de
trabalho multi-agente** (quais partes podem rodar em paralelo — e com quais
fronteiras de arquivos).

Este documento é o **mestre de coordenação**. O detalhe de cada área está
em `docs/operacional/EXECUCAO_BOT_2026-08/` (um arquivo por área).

---

## Como funciona

- Cada **Área** = um bloco de trabalho com início/fim verificável.
- Cada área tem **etapas** (`A1.1`, `A1.2` …) com: *o quê*, *arquivos*,
  *verificação* e *aceite*.
- As áreas que **permitem subagentes em paralelo** trazem o campo
  `Subagentes:` — quem roda em paralelo, **quais arquivos cada um é dono** e
  **quais estão proibidos de tocar** (fronteiras anti-conflito). Agente sem
  fronteira declarada **não** deve existir.
- Cada `GATE` é um ponto de parada obrigatório: typecheck + testes verdes +
  commit antes de liberar a próxima onda.

## Fluxo de versão (a partir de 08/08/2026)

- **Toda entrega vai por PR** — sem commits diretos na `main`. A `main` local
  é espelho do remoto e só avança por merge de PR aprovado.
- Fluxo por área/etapa: branch `feat/<area>-<objeto>` a partir da `main`
  atual → typecheck + testes + build verdes → push → PR contra `main` →
  merge por squash (1 commit por etapa).
- Gate verde é **condição para abrir PR**, não só para commitar.
- PRs grandes são divididos por onda (ex.: Área 0 já entregue na PR #1).

---

## Verificação padrão (toda etapa, sem exceção)

```bash
cd /home/deploy/fitapp
npm run typecheck                                  # tsc --noEmit (server + web)
npm test --workspace apps/server                   # ~285 testes (node:test)
npm run build                                      # se a etapa tocar docker/build
```

---

## Mapa de áreas → fases do plano

| Área | Cobre (arquivos do plano) | Esforço estimado | Multi-agente |
|---|---|---|---|
| [A-0 Descomissionamento e base](EXECUCAO_BOT_2026-08/AREA-0-descomissionamento.md) | Fase A (A1–A5), política de migração (A3), doc/setup | 1–2 dias | Sim (2–3 agentes, baixo risco) |
| [A-1 Velocidade + streaming + feedback](EXECUCAO_BOT_2026-08/AREA-1-velocidade-streaming.md) | Fases 8 (8.1–8.6), 4 (streaming), 5 (feedback), Apêndices A/C | 5–6 dias | Sim (2 agentes, fronteira em `ai/client.ts` e `messaging/`) |
| [A-2 Mini App Telegram](EXECUCAO_BOT_2026-08/AREA-2-mini-app.md) | Fase 12 (12.1–12.10), Apêndice E, Design System, wireframes 1.x/2.x | 12–14 dias | **Sim — o maior campo de agentes em paralelo** |
| [A-3 /codigo + influenciadores + catálogo](EXECUCAO_BOT_2026-08/AREA-3-codigo-influenciadores.md) | Fases B (B1–B6), 9 (catálogo), 11 (parte), Apêndice D | 8–10 dias | Sim (4–5 agentes, portões de contrato) |
| [A-4 Admin web](EXECUCAO_BOT_2026-08/AREA-4-admin-web.md) | Fase 11 (11.1–11.2), wireframes 3.x, Fase A5 | 4–6 dias | Sim (após base de auth) — depende de A-3 em 1 recurso |
| [A-5 Features leves](EXECUCAO_BOT_2026-08/AREA-5-features-leves.md) | Fases 6 (anamnese opt-out), 7 (inline), 10 (compras), C (PDF) | 4–6 dias | Sim (4 agentes quase independentes) |

---

## Ondas de execução (sequência com portões)

```
ONDAS            SEMANA             ÁREAS EM PARALELO                          PORTÃO (G)
──────────────────────────────────────────────────────────────────────────────────────────────
G0                1          A-0 (descomissionamento)  ──►  base estável,       G0 = typecheck+test+build
                             [sem paralelismo: destrutivo]
G1              1–2          A-1.1–A-1.3 (fases rápidas 8.1/8.2/8.3/8.6)   +  A-5 (anamnese opt-out)  +
                             A-2.1 (shell+auth Mini App)
G2              2–3          A-1.4–A-1.6 (mídia/timeouts)  +  A-2.2 (projeto API Mini) + A-3 B1 (schema)
G3              3–5          A-1.7 (streaming)  +  A-2.3–A-2.7 (telas do 1º corte) + A-3/B2+B3 (código) + A-4.1
G4              5–7          A-5 (inline/compras/PDF) + A-3/B4–B6 (commissions/payout) + A-2.8 (2º corte telas)
G5              7–8          A-4 afiliados (real) + A-3/C (catálogo final) + A-2.9 (Indicador na Mini App)
──────────────────────────────────────────────────────────────────────────────────────────────
```

Ondas preservam a [ordem de execução sugerida do plano](PLANO_ACAO_BOT_2026-08.md#ordem-de-execução-sugerida):
limpeza+velocidade → primeiro corte Mini App → `/codigo` → streaming → features → indicador.

---

## Matriz de agentes em paralelo (quem toca o quê)

| Agente | Área | **Dono dos arquivos** | **NÃO pode tocar (fronteira)** |
|---|---|---|---|
| `ag-limpeza-server` | A-0 | `apps/server/src/billing/commercial.ts`, `api/routes.ts`, `api/v1.ts`, `api/routes/coach-mobile.ts`, `db/seed.sql` | `messaging/`, `flows/`, `jobs/`, migrações fora da sua própria |
| `ag-limpeza-sdk` | A-0 | `packages/contracts/src/index.ts` (blocos invite), `packages/sdk/src/index.ts`, `packages/mobile-core` | nada de `apps/server/src` que não seja dele |
| `ag-velocidade-core` | A-1 | `flows/router.ts` (apenas avanços de 8.x), `repos/conversation.ts`, `repos/students.ts` (touch), `billing/ai-gate.ts` (cache), `server.ts` replies | `messaging/telegram.ts`, `ai/client.ts` |
| `ag-midia` | A-1 | `repos/media.ts`, `whisper/adapter.ts` | `ai/client.ts` (parallelizado com `ag-velocidade-core` — ver fronteira do 8.4) |
| `ag-streaming` | A-1 | `ai/client.ts` (somente +`chatCompletionStream`), `lib/stream-text.ts` | `repos/`, `messaging/` (usa adapters existentes) — roda **após** A-1.1–A-1.3 |
| `ag-mini-shell` | A-2 | `apps/mini-app/**` (novo), `apps/server/src/api/mini/**` (novo) | Não muda `flows/*` nem `messaging/*` (só lê) |
| `ag-mini-treino` | A-2 | `apps/mini-app/src/pages/treino*`, testes próprios | `apps/mini-app/src/pages/{medidas,anamnese,plano,hoje}*` |
| `ag-mini-medidas` | A-2 | `apps/mini-app/src/pages/medidas*` | idem (isolamento por página) |
| `ag-mini-anamnese` | A-2 | `apps/mini-app/src/pages/anamnese*` | idem |
| `ag-mini-plano` | A-2 | `apps/mini-app/src/pages/plano*` | idem |
| `ag-catalogo` | A-3 | `billing/catalog.ts`, `billing/plans.ts`, `billing/stripe.ts` (somente `createCheckoutSession`) | `messaging/`, `flows/` |
| `ag-codigo-server` | A-3 | `billing/promo-codes.ts`(novo), `coupon-repository.ts`, RPCs wrapper | `jobs/` novos (job mensal é do `ag-commissions`) |
| `ag-codigo-bot` | A-3 | `flows/account.ts`, `flows/router.ts` (rota `/codigo`), `flows/help.ts` | `billing/` interno |
| `ag-commissions` | A-3 | `jobs/commissions.ts`(novo), RPCs de commission/credits/payout | `flows/`, `api/admin/routes.ts` |
| `ag-admin-base` | A-4 | `apps/web/app/**` (retira resíduo da A5), `apps/web/lib/api.ts`, `apps/web/components/Shell.tsx` | `apps/mini-app/**` |
| `ag-admin-afiliados` | A-4 | `apps/web/app/afiliados/**`, `apps/web/app/payouts/**` | `apps/server/src` |
| `ag-feat-inline` | A-5 | `messaging/telegram.ts` (somente `answerInlineQuery`), `server.ts` `allowed_updates`, `repos/exercises.ts`+`food-composition.ts` (leitura), `flows/router.ts` (só inline hands) | resto do `messaging/` |
| `ag-feat-compras` | A-5 | `domain/shopping-list.ts`(novo), `flows/account.ts`/menu (rota `/compras`) | `billing/`, `domain/` de outras features |
| `ag-feat-anamnese-opt` | A-5 | `flows/onboarding.ts` (botão), migração `student.anamnese_opt_out_at`, `domain/guardrails.ts` (apenas assert de mensagem) | `flows/anamnesis.ts` |
| `ag-pdf` | A-5 | `lib/pdf-from-html.ts`(render novo), `flows/account.ts` (menu PDF), quota (`billing/photo-soft-cap.ts` padrão) | `doman/report-html.ts` (publicar — não alterar) |

**Regra de coexistência (crítica):**
1. **Uma pessoa/agente por arquivo por vez.** Não existem dois agentes com o
   mesmo arquivo na lista de "dono".
2. `messaging/types.ts` é **zona serializada**: qualquer mudança (ex. adicionar
   `web_app` no teclado para a Mini App) é feita pelo agente dono da feature e
   **commit imediato** antes de outro agente trabalhar.
3. Um agente **nunca espera** que o outro tenha escrito — cada um começa com
   `git pull`/rebuild e termina com `typecheck + test` do **workspace inteiro**.
4. Migrações de banco: **serializadas** (uma "pessoa de migração" por onda):
   nenhum agente cria migração sem declarar o nome na área (evita conflito de
   numeracao; usar `00xx_nome.sql` reservado no README da área).
5. Commit por agente, mensagem `feat(area):` (ver `git log --oneline`
   existente) — o repo é `main` direto; é **mandatório** `npm run typecheck &&
   npm test` do workspace inteiro antes de qualquer push.
6. **Sem `.env` novos no git**: configs entram em `.env.example` e `config.ts`
   com `zod` default.

---

## Critérios globais de aceite (vale para todas as áreas)

- `npm run typecheck`, `npm test --workspace apps/server`, `npm run build` — limpos na etapa que tocar cada surface.
- Nenhuma tabela dropada além do que o plano decide explicitamente (decisões 1 e 8; política de migrações do A-0).
- Só dados não sensíveis em métricas (`stream_edits_total`, `shopping_list_*`, …).
- Migrações versionadas; `docs/comandos-*.md` e `README.md` atualizados junto de cada feature nova.
- Ninguém toca em `billing_redeem_coupon` (contrato vivo do legado) sem `stripe-contract.test.ts` atualizado.

---

## Como usar este mestre

1. **Começa pelo A-0** — é de onde saem as decisões de banco (migrações
   0026–0028 pendentes) e a remoção do código coach morto.
2. Cada área tem seu **aceite final**; ao fechar, atualizar a tabela neste
   cabeçalho e o `docs/operacional/PLANO_ACAO_BOT_2026-08.md` (campo Status).
3. Multiagente: obedecer a **matriz de agentes** — o grau de paralelismo
   seguro é o único fator de ganho real; violar dono de arquivo = retrabalho.
4. Se algo divergir do `PLANO_ACAO_BOT_2026-08.md`, **atualize o plano** — o
   plano é a fonte de verdade das decisões.

---

## Detalhamento por área (links)

- [Área A-0 — Descomissionamento e base de produção](EXECUCAO_BOT_2026-08/AREA-0-descomissionamento.md)
- [Área A-1 — Velocidade, streaming e feedback](EXECUCAO_BOT_2026-08/AREA-1-velocidade-streaming.md)
- [Área A-2 — Mini App Telegram](EXECUCAO_BOT_2026-08/AREA-2-mini-app.md)
- [Área A-3 — /codigo, influenciadores e catálogo](EXECUCAO_BOT_2026-08/AREA-3-codigo-influenciadores.md)
- [Área A-4 — Admin web](EXECUCAO_BOT_2026-08/AREA-4-admin-web.md)
- [Área A-5 — Features leves](EXECUCAO_BOT_2026-08/AREA-5-features-leves.md)