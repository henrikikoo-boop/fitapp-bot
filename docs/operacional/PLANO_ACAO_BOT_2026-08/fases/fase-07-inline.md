# Fase 7 — Inline queries (Telegram, opcional alta)
> Apêndice C — resumo para o dono do produto: [../apendices/apendice-c-inline.md](../apendices/apendice-c-inline.md).


**Como funciona:** depende de BotFather (`/setinline`), `allowed_updates
+= 'inline_query'`, handler `answerInlineQuery` no `/webhooks/telegram`
(server.ts:263-291).

| Item | Detalhe |
|---|---|
| Fonte de dados | catálogo de exercícios (`repos/exercises.ts`) e TBCA (`repos/food-composition.ts`) |
| Comandos inline | `@cadia_ai agachamento`, `@cadia_ai arroz` → prévia de texto (nome, kcal, grupos) |
| Limites | 25 resultados por busca; cache de 60s; rate-limit por usuário (abuso se > 20 queries/min) |
| Rastreio | `chosen_inline_result` (opcional, rastreio de conversão) |
| Segurança | só texto de catálogo público — nunca dados do aluno ou URLs assinadas |

**Esforço:** S–M (1–2 dias). Risco mínimo: nenhum caminho do webhook
principal é afetado.