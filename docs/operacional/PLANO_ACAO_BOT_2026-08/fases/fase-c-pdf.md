# Fase C — PDF de treino e dieta (opcional — recuado após a Fase 12)
> Apêndice B — riscos de canibalização: [../apendices/apendice-b-pdf.md](../apendices/apendice-b-pdf.md).
> Rebaixado para opcional em 07/08/2026 — reavaliar depois da [12.5](fase-12-mini-app.md).


> Atualização 07/08/2026: o PDF é rebaixado para **opcional**. A página
> "Plano" da Mini App (Fase 12.5) cobre a visualização do dia; a exportação
> em PDF entra só se ainda fizer sentido depois, mantendo as travas de
> retenção e a análise do Apêndice B.

| Tarefa | Critério de aceite |
|---|---|
| C1. Renderers `dietPdf` / `workoutPdf` reaproveitando o pipeline de `domain/report-html.ts` + `lib/pdf-from-html.ts` | PDF coerente com o plano ativo daquele dia |
| C2. **Snapshot + marca**: cabeçalho "Gerado em {data} pela Cadia", nota "documento é um retrato estático do plano — mudanças feitas no chat não aparecem aqui", e versão do plano | Nenhum PDF "finge" ser atual |
| C3. Quota: 1 PDF de cada tipo/mês plano (reaproveita `billing/photo-soft-cap.ts` ou `ai-gate` pattern) | 2º pedido no mês mostra "próxima geração disponível em dia X" |
| C4. Entrada no menu: `📋 Plano → [🥗 Dieta PDF] [🏋️ Treino PDF]` | Fluxo inteiro via botão, sem digitar nada além de `/dieta`/`/treino` |
| C5. Fora de escopo (NÃO fazer agora): receitas completas, imagens de exercício no PDF (licenciamento), multiidioma | — |

**Esforço:** M (2–3 dias). Depois de C, a quota do PDF reaproveita o padrão
de `billing/photo-soft-cap.ts`.