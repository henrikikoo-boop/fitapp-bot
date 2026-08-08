# Área 5 — Features leves (anamnese, inline, compras, PDF)

> Cobre: [Fase 6](../PLANO_ACAO_BOT_2026-08/fases/fase-06-anamnese.md)
> (anamnese opt-out), [Fase 7](../PLANO_ACAO_BOT_2026-08/fases/fase-07-inline.md),
> [Fase 10](../PLANO_ACAO_BOT_2026-08/fases/fase-10-compras.md),
> [Fase C](../PLANO_ACAO_BOT_2026-08/fases/fase-c-pdf.md) (PDF opcional).
> Coordenação: [EXECUCAO_BOT_2026-08.md](../EXECUCAO_BOT_2026-08.md).

**Objetivo:** 4 features pequenas e independentes (S–M) que podem rodar em
paralelo **depois** dos portões G1/G2 (todas tocam `flows/` ou `messaging/`
que convergem com outros agentes — respeitar a matriz).

## Etapas

### P5.1 — Anamnese "Agora não" (Fase 6) — subagente `ag-feat-anamnese`
1. Botão "Agora não, obrigado" na primeira tela (`flows/onboarding.ts`,
   `startAnamnesis`).
2. Coluna nova `students.anamnese_opt_out_at` (nullable) — migração própria.
3. Mensagem de retorno educativa (texto do plano, Fase 6 item 3) + atalho
   `/anamnese` para retomar a qualquer momento.
4. `evaluateAiEligibility` (`domain/guardrails.ts`) **não muda** — apenas a
   mensagem deixa o motivo claro.
- **Aceite:** opt-out registra e dá o aviso; `/anamnese` reabre o fluxo; IA
  continua bloqueada sem anamnese (comportamento atual).

### P5.2 — Inline queries (Fase 7) — subagente `ag-feat-inline` (ONDA 4, após Área 1)
- BotFather `/setinline` (passo manual no runbook, com o dono do bot).
- `messaging/telegram.ts`: implementa `answerInlineQuery` (novo método) +
  `allowed_updates` ganha `inline_query` em `server.ts` (webhook).
- Fontes: `repos/exercises.ts` (exercícios) e `repos/food-composition.ts`
  (TBCA) — `@cadia_ai agachamento`, `@cadia_ai arroz` → prévia de texto.
- Limites: 25 resultados; cache 60s; rate-limit (>20 queries/min → bloqueia
  usuário); `chosen_inline_result` opcional (conversão).
- **Segurança:** só catálogo público — nunca dados do aluno.
- **Aceite:** query inline real responde prévias; nenhum dado do aluno
  vaza; tests do adapter novos.

### P5.3 — Lista de compras (Fase 10) — subagente `ag-feat-compras`
- `domain/shopping-list.ts` (novo, puro e testado):
  - agregador: normaliza item (lowercase, sem acento) e soma por unidade
    ("arroz 80 g" + "arroz 100 g" = "arroz 180 g"; 1 un. ≠ 50 g não se mistura);
  - classificação por setor (TBCA + fallback por palavra-chave: hortifrúti,
    carnes/ovos, laticínios, grãos/cereais, padaria, temperos, bebidas,
    congelados, outros) — 100% coberto.
- Multiplicador 1/3/7 dias; saída em blocos por setor (≤4 msgs; 4096 chars).
- Entrada: `/compras` + `📋 Plano → 🛒 Lista de compras` (rota nova no
  router), fluxo todo por botão (período → gerar).
- Travas: cabeçalho "Gerada em {data} • Plano v{versão} • {período} dia(s)";
  aviso de retrato estático; quota 1×/dia (padrão `billing/photo-soft-cap.ts`).
- Sem dieta ativa: mensagem educativa + botão "Criar minha dieta".
- Métricas: `shopping_list_generated_total`, `shopping_list_quota_hit_total`.
- **Aceite:** agregação correta com unidades mistas (testes de domínio);
  classificador 100% (fallback); sem chamada de IA (custo 0).

### P5.4 — PDF de treino/dieta (Fase C — opcional; roda com o dono) — subagente `ag-pdf`
- C1: renderers `dietPdf`/`workoutPdf` reusando `domain/report-html.ts`
  (publicar — não alterar) + `lib/pdf-from-html.ts`.
- C2: snapshot + marca ("Gerado em {data} pela Cadia", nota de retrato
  estático, versão do plano) — nenhum PDF "finge" ser atual.
- C3: quota 1 tipo/mês (padrão `billing/photo-soft-cap.ts`) — 2º pedido
  mostra "próxima geração em dia X".
- C4: entrada no menu `📋 Plano → [🥗 Dieta PDF] [🏋️ Treino PDF]`.
- **Aceite:** PDF coerente com o plano ativo daquele dia; cabeçalho presente;
  quota respeitada.

## Subagentes (paralelismo da área)

| Subagente | Dono dos arquivos | Não pode tocar |
|---|---|---|
| `ag-feat-anamnese` | `flows/onboarding.ts`, migração `students.anamnese_opt_out_at` | `flows/anamnesis.ts`, `domain/guardrails.ts` (só lê) |
| `ag-feat-inline` | `messaging/telegram.ts` (só `answerInlineQuery`), `server.ts` (allowed_updates), `repos/exercises.ts`+`food-composition.ts` (leitura), rota inline do router | resto de `messaging/` |
| `ag-feat-compras` | `domain/shopping-list.ts` (novo), rota `/compras` + botão no menu | `domain/` dos outros, `apps/mini-app/**` |
| `ag-pdf` | `lib/pdf-*.ts` (novo renderer), botão de menu | `domain/report-html.ts` (só chama) |

**Regras:** `flows/router.ts` é disputado entre `ag-feat-inline`,
`ag-feat-compras` e `ag-pdf` (rotas novas) → **serializar as 3 rotas**: cada
um.commita o bloco de rota antes de liberar o arquivo. Todos começam somente
após G1 (server.ts/flows/router estáveis) — inline ainda espera G4 (Área 1
liberar `messaging/` e `server.ts`).

## Aceite final da Área

- Anamnese opt-out ativo (botão + aviso); inline respondendo catálogo seguro;
  compras com agregação certa, custo zero; PDF opcional com marca e quota.