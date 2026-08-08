# Fase 8 — Velocidade de resposta (Apêndice A formalizado)
> Apêndice A — os 6 pontos com detalhe técnico: [../apendices/apendice-a-velocidade.md](../apendices/apendice-a-velocidade.md).


Executa os 6 pontos do Apêndice A, nesta ordem (rápido → estrutural):

| # | Item | Esforço |
|---|---|---|
| 8.1 | Unificar leitura de `conversation_states` por mensagem (getState + getLastMenuMessageId numa query só) | S |
| 8.2 | Coalescer `touchChannel`/`touchStudentSeen` (escrever no máx. 1×/min por aluno) | S |
| 8.3 | Cache em processo (TTL 30s) de `isWithinDailyBudget` / `isWithinStudentMonthlyBudget` | S |
| 8.4 | Media: base64 direto ao OpenRouter + upload ao Storage em paralelo | M |
| 8.5 | Timeout por finalidade (20–30s chat/coach; 60s foto/avaliação) + first-token timeout | S |
| 8.6 | Enviar `replies` em paralelo (sem dependência de ordem) | S |

**Observabilidade:** as metrics já existem (`webhook_e2e_latency_ms`,
`inbound_messages_in_flight`) — adicionar bucket de p50/p90 no painel.