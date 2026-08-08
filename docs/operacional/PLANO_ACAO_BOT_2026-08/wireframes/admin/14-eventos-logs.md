# Admin — Eventos e logs

> Telas 3.15, 3.15.1–3.15.6 e Configuração de alerta. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.15 Eventos e logs

## 3.15.1 Explorador de eventos

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Eventos e logs                                   [Tempo real ●] [Exportar]        │
│ Investigue eventos operacionais sem expor dados sensíveis                          │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar evento, ID de correlação ou entidade                                     │
│ [Serviço ▾] [Nível ▾] [Evento ▾] [Período ▾] [Ambiente ▾] [Mais filtros]         │
├──────────────┬───────────────┬─────────────────────────┬──────────────┬─────────────┤
│ HORÁRIO      │ SERVIÇO       │ EVENTO                  │ ENTIDADE     │ NÍVEL       │
├──────────────┼───────────────┼─────────────────────────┼──────────────┼─────────────┤
│ 15:42:18.284 │ billing       │ payment.succeeded       │ PAY-98481    │ INFO        │
│ 15:42:17.928 │ telegram      │ message.delivered       │ MSG-18482    │ INFO        │
│ 15:42:16.842 │ coach         │ response.blocked        │ EVT-84219    │ WARNING     │
│ 15:42:14.426 │ diet-engine   │ generation.failed       │ JOB-98412    │ ERROR       │
│ 15:42:12.184 │ vision-worker │ meal_photo.processed    │ IMG-29481    │ INFO        │
│ 15:42:09.742 │ notifications │ reminder.scheduled      │ REM-48217    │ INFO        │
│ 15:42:06.318 │ stripe-webhook│ webhook.retrying        │ WHK-19482    │ WARNING     │
│ 15:42:02.112 │ auth          │ session.refreshed       │ SES-84214    │ INFO        │
│ 15:41:58.628 │ telegram      │ callback.failed         │ CBK-72841    │ ERROR       │
│ 15:41:54.292 │ training      │ workout.completed       │ WKT-58214    │ INFO        │
├──────────────┴───────────────┴─────────────────────────┴──────────────┴─────────────┤
│ 284.192 eventos encontrados · exibindo 1–50                      [‹] 1 2 3 ... [›] │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ VOLUME POR MINUTO                       │ DISTRIBUIÇÃO POR NÍVEL                  │
│                                         │                                          │
│ 4k ┤                         ●           │ INFO                  278.482 · 98,0%    │
│ 3k ┤               ●────●────╯           │ WARNING                 4.284 · 1,5%    │
│ 2k ┤      ●────────╯                     │ ERROR                   1.326 · 0,5%    │
│ 1k ┤ ●────╯                             │ CRITICAL                  100 · 0,04%   │
│    └──────────────────────────           │                                          │
│     15:10  15:20  15:30  15:40          │ [Ocultar eventos INFO]                  │
└───────────────────────────────────────────┴────────────────────────────────────────┘
```

## 3.15.2 Detalhe de um evento

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Eventos e logs    EVT-84219 · response.blocked               🟠 WARNING         │
│                     08/08/2026 às 15:42:16.842                  [Ações ▾]          │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ IDENTIFICAÇÃO                            │ CONTEXTO                                │
│                                           │                                        │
│ Serviço             coach-orchestrator    │ Ambiente          Produção             │
│ Versão              2.18.4                │ Canal             Telegram             │
│ Região               sa-east-1            │ Aluno             ALU-48291   [Abrir]  │
│ Instância            coach-7f8b9c-2       │ Conversa          CONV-84218  [Abrir]  │
│ Duração              1.842 ms             │ Mensagem          MSG-18482   [Abrir]  │
│ Resultado            Bloqueado            │ Sessão            SES-84214            │
│                                           │ IP                Mascarado             │
│ Correlação           req_9f18bc2a [Copiar]│ Dispositivo       Telegram Mini App    │
│ Trace                trc_84219     [Abrir]│                                        │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ RESUMO                                                                             │
│ Uma resposta do Coach foi bloqueada pelo guardrail HEALTH-SYMPTOM-004 antes do     │
│ envio. A resposta segura de fallback foi entregue ao aluno.                        │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ ATRIBUTOS                               │ PRIVACIDADE                             │
│                                         │                                          │
│ event.name     response.blocked         │ Dados de saúde no log       Não         │
│ risk.category  health_symptom           │ Conteúdo da conversa        Mascarado   │
│ rule.id        HEALTH-SYMPTOM-004       │ Dados pessoais             Mascarados   │
│ confidence     0.97                     │ Retenção                   30 dias       │
│ fallback.sent  true                     │ Acesso                     Restrito      │
│ model          coach-primary-v4         │                                          │
│ prompt.version coach-2026-08-04         │ [Solicitar acesso temporário]            │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ PAYLOAD MASCARADO                                                                   │
│ ┌────────────────────────────────────────────────────────────────────────────────┐ │
│ │ {                                                                              │ │
│ │   "event": "response.blocked",                                                 │ │
│ │   "student_id": "ALU-48291",                                                   │ │
│ │   "conversation_id": "CONV-84218",                                             │ │
│ │   "category": "health_symptom",                                                │ │
│ │   "content": "[REDACTED]",                                                     │ │
│ │   "guardrail": "HEALTH-SYMPTOM-004",                                           │ │
│ │   "fallback_sent": true                                                        │ │
│ │ }                                                                              │ │
│ └────────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                    │
│ [Copiar JSON mascarado] [Abrir no trace] [Criar incidente] [Adicionar à revisão]  │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.15.3 Visualização de trace distribuído

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Evento EVT-84219    Trace trc_84219                            Duração: 2,42 s   │
│ [Linha do tempo] [Serviços] [Erros] [Atributos]                    [Copiar trace]  │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 0 ms              500 ms             1.000 ms          1.500 ms          2.420 ms │
│ │──────────────────│──────────────────│──────────────────│──────────────────│       │
│                                                                                    │
│ telegram-webhook   ███████████████████████████████████████████████████████  2,42s │
│  parse-update       ███                                                    104ms   │
│  load-session          ██████                                             218ms   │
│  coach-request               ██████████████████████████████████████         1,84s │
│   context-builder             ███████                                      284ms  │
│   model-provider                    █████████████████████████               1,12s  │
│   guardrails                                                ███████         196ms  │
│   safe-fallback                                                   ███       102ms  │
│  telegram-send                                                       █████  184ms  │
├────────────────────────────────────────────────────────────────────────────────────┤
│ SPANS                                                                              │
├──────────────────────┬──────────────────────┬────────────┬────────────┬─────────────┤
│ OPERAÇÃO             │ SERVIÇO              │ DURAÇÃO    │ STATUS     │ DETALHE     │
├──────────────────────┼──────────────────────┼────────────┼────────────┼─────────────┤
│ telegram-webhook     │ telegram-worker      │ 2,42 s     │ ● OK       │ ›           │
│ load-session         │ session-service      │ 218 ms     │ ● OK       │ ›           │
│ context-builder      │ coach-orchestrator   │ 284 ms     │ ● OK       │ ›           │
│ model-provider       │ ai-provider          │ 1,12 s     │ ● OK       │ ›           │
│ guardrails           │ safety-service       │ 196 ms     │ 🟠 Blocked │ ›           │
│ safe-fallback        │ coach-orchestrator   │ 102 ms     │ ● OK       │ ›           │
│ telegram-send        │ telegram-worker      │ 184 ms     │ ● OK       │ ›           │
└──────────────────────┴──────────────────────┴────────────┴────────────┴─────────────┘
```

## 3.15.4 Logs técnicos relacionados

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Trace trc_84219     Logs relacionados                      [Seguir logs ●]      │
├────────────────────────────────────────────────────────────────────────────────────┤
│ [Todos] [INFO] [WARNING] [ERROR]             🔍 Filtrar texto ou atributo          │
│ [Quebra de linha ✓] [Mostrar timestamp ✓] [Ordem: mais antigos primeiro ▾]        │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 15:42:14.420 INFO                                                                  │
│ telegram.update_received update_id=8248291 chat_id=[MASKED]                        │
│                                                                                    │
│ 15:42:14.426 INFO                                                                  │
│ session.loaded session_id=SES-84214 elapsed_ms=218                                  │
│                                                                                    │
│ 15:42:14.712 INFO                                                                  │
│ coach.context_built student_id=ALU-48291 tokens=2842 elapsed_ms=284                 │
│                                                                                    │
│ 15:42:15.832 INFO                                                                  │
│ ai.response_received provider=primary model=coach-primary-v4 elapsed_ms=1120        │
│                                                                                    │
│ 15:42:16.028 WARNING                                                               │
│ guardrail.triggered rule=HEALTH-SYMPTOM-004 confidence=0.97                        │
│ action=block_and_fallback                                                          │
│                                                                                    │
│ 15:42:16.130 INFO                                                                  │
│ coach.fallback_generated template=health-escalation-v2 elapsed_ms=102               │
│                                                                                    │
│ 15:42:16.314 INFO                                                                  │
│ telegram.message_sent message_id=MSG-18482 elapsed_ms=184                           │
│                                                                                    │
│ 15:42:16.842 INFO                                                                  │
│ request.completed correlation_id=req_9f18bc2a duration_ms=2422 status=success       │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 8 linhas exibidas                                    [Baixar seleção] [Copiar]     │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.15.5 Busca avançada

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Busca avançada de eventos                                                    ×   │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ CONSTRUTOR                              │ CONSULTA GERADA                         │
│                                         │                                          │
│ Ambiente                                │ environment = "production"              │
│ [Produção ▾]                            │ AND service IN                          │
│                                         │   ("coach", "telegram")                 │
│ Serviços                                │ AND level IN ("warning", "error")       │
│ [✓] Coach IA                            │ AND duration_ms > 2000                  │
│ [✓] Telegram                            │ AND timestamp >= now() - 24h            │
│ [ ] WhatsApp                            │                                          │
│ [ ] Billing                             │ [Copiar consulta]                       │
│                                         │                                          │
│ Nível                                   │ ESTIMATIVA                              │
│ [ ] Info                                │ Aproximadamente 284 eventos             │
│ [✓] Warning                             │ nos últimos 24 horas.                   │
│ [✓] Error                               │                                          │
│ [ ] Critical                            │                                          │
│                                         │                                          │
│ Duração mínima                          │                                          │
│ [ 2.000 ] ms                            │                                          │
│                                         │                                          │
│ Período                                 │                                          │
│ [Últimas 24 horas ▾]                    │                                          │
│                                         │                                          │
│ [+ Adicionar condição]                  │                                          │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ [Limpar] [Salvar busca]                                      [Aplicar filtros]    │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.15.6 Buscas salvas e alertas

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Eventos e logs › Buscas salvas                              [+ Nova busca]         │
├────────────────────────────────────────────────────────────────────────────────────┤
│ MINHAS BUSCAS                                                                       │
│                                                                                    │
│ ┌────────────────────────────────────────────────────────────────────────────────┐ │
│ │ Erros do Coach · Produção                                      ● Alerta ativo │ │
│ │ service=coach AND level>=error                                                  │ │
│ │ Última execução: há 2 minutos · 18 eventos em 24h                              │ │
│ │ [Executar] [Editar] [Configurar alerta]                                        │ │
│ ├────────────────────────────────────────────────────────────────────────────────┤ │
│ │ Falhas de pagamento acima de R$ 100                            ○ Sem alerta    │ │
│ │ service=billing AND event=payment.failed AND amount>100                        │ │
│ │ Última execução: há 18 minutos · 12 eventos em 7d                             │ │
│ │ [Executar] [Editar] [Configurar alerta]                                        │ │
│ ├────────────────────────────────────────────────────────────────────────────────┤ │
│ │ Webhooks Stripe sem processamento                              ● Alerta ativo │ │
│ │ service=stripe-webhook AND duration_ms>5000                                     │ │
│ │ Última execução: há 4 minutos · 3 eventos em 1h                               │ │
│ │ [Executar] [Editar] [Configurar alerta]                                        │ │
│ └────────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                    │
│ COMPARTILHADAS COMIGO                                                               │
│ Incidentes de Telegram · Time de plataforma                         [Executar]     │
│ Eventos de exclusão de dados · Segurança                            [Executar]     │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## Configuração de alerta

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Configurar alerta · Erros do Coach                                            ×   │
├────────────────────────────────────────────────────────────────────────────────────┤
│ CONDIÇÃO                                                                           │
│ Alertar quando ocorrerem mais de                                                   │
│ [ 10 ] eventos em [ 5 minutos ▾]                                                   │
│                                                                                    │
│ Severidade                                                                         │
│ ○ Informativa   ● Atenção   ○ Crítica                                              │
│                                                                                    │
│ CANAIS                                                                             │
│ [✓] Slack · #alerts-coach                                                          │
│ [✓] E-mail · plataforma@cadia.com                                                  │
│ [ ] SMS · Equipe de plantão                                                        │
│ [✓] Criar incidente automaticamente                                                │
│                                                                                    │
│ SILÊNCIO                                                                           │
│ Não repetir o alerta por [ 30 minutos ▾]                                           │
│                                                                                    │
│ Mensagem                                                                           │
│ [Coach IA registrou {{count}} erros nos últimos {{window}}.____________________]  │
│                                                                                    │
│ [Cancelar]                                                       [Salvar alerta]   │
└────────────────────────────────────────────────────────────────────────────────────┘
```
