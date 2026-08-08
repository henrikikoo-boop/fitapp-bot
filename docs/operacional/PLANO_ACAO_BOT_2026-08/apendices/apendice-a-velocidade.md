# Apêndice A — Análise de velocidade de resposta (detalhes técnicos)
> Base técnica da [Fase 8 (velocidade)](../fases/fase-08-velocidade.md) e da [Fase 4 (streaming)](../fases/fase-04-streaming.md).


Referência cruzada com a Etapa 1 de UX_TRACKING (status parcial):

1. **Leitura de estado duplicada.** A cada mensagem: `handleMessage` chama
   `getState` e o envio chama `dismissStaleMenu` → `getLastMenuMessageId` —
   **duas queries na mesma linha** de `conversation_states`. Fix: 1 query que
   devolve estado `{step, draft, lastMenuMessageId}`.
2. **2 writes por mensagem** (`touchChannel` students.ts:89 +
   `touchStudentSeen` students.ts:94). Coalescer com `Date.now()`
   (em memória: último touch por studentId, min 60s).
3. **Orçamento IA consulta DB a cada chamada** (client.ts:329) — cache
   TTL de 30s no processo (valor agregado diário/mensal).
4. **Media do Telegram: 3–4 RTTs seriais antes da IA** (media.ts → download/
   Storage → URL assinada → IA). Novo caminho: base64 direto ao OpenRouter
   (+ upload em paralelo só para auditoria/consentimento).
5. **Timeout de IA=60s + retry 1** (client.ts:188) — resposta ao aluno pode
   chegar a ~2min. Fix: 20–30s por finalidade, first-token timeout (~8s), e
   reserva de cota liberada no abort.
6. **Envio de múltiplas respostas em série** (`for (const reply...)`
   server.ts:218-230) — paralelo com `Promise.all` (Telegram preserva ordem).
7. **Streaming IA (complemento da Fase 4)**: primeira impressão de resposta
   em < 3s mesmo sem streaming — status "digitando" via `sendChatAction`
   já existe; editar para resultado final não (pendência da Etapa 1).