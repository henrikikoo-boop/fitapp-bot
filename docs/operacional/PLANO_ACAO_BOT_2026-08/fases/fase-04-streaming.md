# Fase 4 — Streaming do Coach IA e macro advisor
> Apêndice A — item 7 complementa o streaming: [../apendices/apendice-a-velocidade.md](../apendices/apendice-a-velocidade.md).


**Objetivo:** primeira resposta visível em < 3s e texto "digitando" ao vivo,
sem aumentar custo de tokens (ver Apêndice C).

1. `ai/client.ts`: novo `chatCompletionStream(messages, opts)` (OpenRouter
   `stream: true` + SSE) — mantém o `requestCompletion` atual como fallback.
2. `lib/stream-text.ts` (novo): quebra o fluxo em **chunks de ~40–80 chars**
   ou **intervalo de 1,5–2s** (Telegram limita edições a ~20/min/chat):
   primeira edição com `editMessageText` na mensagem de status
   ("🧠 Escrevendo..."), seguinte reescrevendo a mesma mensagem.
3. Aplicar em: `flows/strategy.ts` (Coach revisar/propor), `flows/progress.ts`
   (`/resumo`), `flows/macro-advisor.ts` (consulta de macros).
4. **Fallbacks obrigatórios:** (a) canais sem `editMessageText` (WhatsApp) —
   resposta final em mensagem nova; (b) 429 de edição → para de editar, envia
   o texto final; (c) modelo sem SSE → caminho atual `chatCompletion`. Sem um
   dos três, o bot mantém a chamada em vez do streaming.
5. Métricas: `stream_edits_total`, `stream_fallback_total` (sem PII).

**Critério de aceite:** medir no Telegram real: do toque no botão até o
primeiro token visível ≤ 3–4s; reenvio final em < 25 edits; fallback
(WhatsApp) idêntico ao de hoje.

**Esforço:** M (3 dias). Dependência: Fase 5 (feedback) pode combinar com esta.