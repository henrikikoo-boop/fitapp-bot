# Área 1 — Velocidade, streaming e feedback

> Cobre: [Fase 8](../PLANO_ACAO_BOT_2026-08/fases/fase-08-velocidade.md)
> (8.1–8.6), [Fase 4](../PLANO_ACAO_BOT_2026-08/fases/fase-04-streaming.md),
> [Fase 5](../PLANO_ACAO_BOT_2026-08/fases/fase-05-feedback.md),
> [Apêndice A](../PLANO_ACAO_BOT_2026-08/apendices/apendice-a-velocidade.md).
> Coordenação: [EXECUCAO_BOT_2026-08.md](../EXECUCAO_BOT_2026-08.md).

**Objetivo:** primeira resposta visível em < 3–4s (1º token) sem aumentar o
custo de tokens; e coleta de feedback pós-envio sem poluir o chat.

## Etapas (ordem rápida → estrutural)

### P1.1 — 8.1 Leitura de estado única (fundação de tudo)
- `repos/conversation.ts`: nova função `getStateBundle(chatId)` devolvendo
  `{step, draft, lastMenuMessageId}` numa única query (vira o que a
  `handleMessage` usa) e `dismissStaleMenu` deixa de reler o banco.
- **Arquivos:** `repos/conversation.ts`, `flows/router.ts` (só o ponto de
  entrada), `server.ts`.
- **Verificação:** testes de wizard existentes (`flows/anamnesis.test.ts`,
  `repos/tracking.test.ts`) seguem verdes; medir 1 mensagem em teste.
- **Aceite:** 1 SELECT por mensagem (contável em banco de teste) e nenhuma
  regressão no wizard.

### P1.2 — 8.2 + 8.6 (coalescer toques + envio em paralelo)
- `repos/students.ts`: map em memória `touchAt.set(studentId, now)` com TTL de
  60s — `touchChannel`/`touchStudentSeen` só escrevem de fato se passou o TTL.
- `server.ts` (loop de replies): `await Promise.all(replies.map(send))` —
  ordem preservada (Telegram entrega na ordem de envio), sem esperar série.
- **Aceite:** no máximo 1 `UPDATE students … last_seen` por aluno/min
  (observável no log em nível debug); teste de coalescência.

### P1.3 — 8.3 Cache de orçamento IA (30s)
- `billing/ai-gate.ts`: cache `Map<studentKey, {value, at}>` para
  `isWithinDailyBudget`/`isWithinStudentMonthlyBudget`; TTL 30s; invalidação
  por período virado; nunca cacheia estado de reserva (libera sempre).
- **Aceite:** 2 mensagens seguidas → 1 consulta a `billing_usage_periods`;
  `billing.test.ts` seguem com os mesmos números.

### P1.4 — 8.5 Timeouts por finalidade + P1.6 streaming (mesmo arquivo `ai/client.ts`)
- Executado em **uma única passagem do `ag-streaming`** (dono de `ai/client.ts`):
  1. `timeoutMs` e `firstTokenTimeoutMs` por finalidade (chat/coach 20–30s;
     foto/avaliação 60s; first-token ~8s), abort via `AbortController` e
     liberação da reserva em `withProviderReservation` quando aborta.
  2. `chatCompletionStream(messages, opts)` com `stream: true` (SSE),
     mantendo `requestCompletion` como fallback.
  3. Novo `lib/stream-text.ts`: buffering de ~40–80 chars ou 1,5–2s; primeira
     escrita com status "🧠 Escrevendo…" via `editMessageText` (já existe no
     adapter); nunca > ~20 edits/min.
  4. Aplicar em `flows/strategy.ts` (Coach), `flows/progress.ts` (`/resumo`)
     e `flows/macro-advisor.ts`.
  5. **Fallbacks obrigatórios:** WhatsApp (sem `editMessageText`) → mensagem
     final nova; 429 → para de editar e envia final; modelo sem SSE → caminho
     atual. Nenhum dos três → sem streaming.
  6. Métricas: `stream_edits_total`, `stream_fallback_total` (sem PII).
- **Aceite:** no Telegram real, do toque ao 1º texto visível ≤ 3–4s; < 25
  edits por reenvio; teste de abort libera a cota; WhatsApp idêntico ao de hoje.

### P1.5 — 8.4 Media: base64 direto ao OpenRouter + upload em paralelo
- `repos/media.ts`: novo caminho file → bytes → base64 → OpenRouter
  (elimina os 3–4 RTTs seriais de storage/URL assinada); upload ao Storage em
  paralelo, só para auditoria/consentimento.
- **Arquivos:** `repos/media.ts`, `whisper/adapter.ts`. **Fronteira:** não
  toca `ai/client.ts` (a leitura/upload é feita nos wrappers de média).
- **Aceite:** 1 toque de foto → IA recebe o payload em ~1 RTT; cair no storage
  atrasado não bloqueia a geração; limites antigos (20MB) preservados.

### P1.7 — Feedback pós-envio (Fase 5)
- Migração `005x_bot_feedback.sql` (colunas: `id, student_id, channel,
  external_id, kind, response_key, rating ('up'|'down'), comment?, created_at`).
- Callbacks `feedback:up` / `feedback:down` no roteador; botões **apenas** na
  resposta final de: Coach (revisar/propor), `/resumo`, análise de refeição,
  avaliação por foto, relatório PDF. Nunca em step de wizard nem em resposta
  que já carrega botão de ação.
- Painel: contagem simples, sem PII, na rota admin (`api/admin/audit` ou nova
  contagem no `/finance`).
- **Aceite:** `feedback:up` registra na tabela; resposta de checkin não ganha
  botão extra.

**Observabilidade (em todas as etapas desta área):** histograma de
`webhook_e2e_latency_ms` com buckets p50/p90 exposto no dashboard.

## Subagentes (paralelismo da área)

| Subagente | Dono dos arquivos | Não pode tocar |
|---|---|---|
| `ag-velocidade-core` | P1.1, P1.2, P1.3 (`repos/conversation.ts`, `repos/students.ts`, `billing/ai-gate.ts`, `server.ts`) | `messaging/telegram.ts`, `ai/client.ts` |
| `ag-midia` | P1.5 (`repos/media.ts`, `whisper/adapter.ts`) | `ai/client.ts` inteiro |
| `ag-streaming` | P1.4 + P1.6 (`ai/client.ts`, `lib/stream-text.ts`) | `repos/`, `messaging/` |

> Ordem na ONDA 1: `ag-velocidade-core` (P1.1–P1.3) primeiro porque é a base;
> `ag-midia` (P1.5) em paralelo (nenhum arquivo em comum); `ag-streaming`
> pode começar junto com `ag-midia` (não compartilham arquivos) — deve
> terminarme sem tocar em `repos/` nem `messaging/`.
> `ag-feat-inline` (Área 5) só entra na ONDA 4, quando `messaging/` e
> `server.ts` já estiverem livres.

## Aceite final da Área

- Do toque no botão até o 1º token visível ≤ 3–4s no Telegram real.
- Fallbacks de streaming comprovados (WhatsApp/429/modelo sem SSE).
- `feedback` coletado sem PII no painel; botões nunca duplicados.
- `npm run typecheck && npm test --workspace apps/server && npm run build` verdes.