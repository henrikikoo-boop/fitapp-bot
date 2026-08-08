# Admin — Filas e jobs

> Telas 3.4 e 3.4.1. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.4 Filas e jobs

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Filas e jobs                                 [Pausar processamento] [+ Novo job]  │
│ Acompanhe processamentos assíncronos, falhas e tentativas                          │
├────────────────────────┬───────────┬───────────┬───────────┬───────────┬────────────┤
│ FILA                   │ PENDENTES │ EM CURSO  │ CONCLUÍDOS│ FALHARAM  │ LATÊNCIA   │
├────────────────────────┼───────────┼───────────┼───────────┼───────────┼────────────┤
│ Fotos de refeições     │ 18        │ 6         │ 12.482    │ 24        │ 3,8 s      │
│ Fotos corporais        │ 7         │ 2         │ 4.182     │ 9         │ 7,2 s      │
│ Geração de dieta       │ 42        │ 12        │ 8.492     │ 18        │ 11,4 s     │
│ Geração de treino      │ 15        │ 4         │ 6.284     │ 7         │ 8,6 s      │
│ Notificações           │ 1.284     │ 48        │ 82.184    │ 106       │ 48 s       │
│ Resumo semanal         │ 382       │ 16        │ 18.428    │ 32        │ 1 min 12 s │
│ Webhooks Stripe        │ 3         │ 1         │ 28.942    │ 4         │ 320 ms     │
│ Exclusão de dados      │ 2         │ 0         │ 184       │ 0         │ 4 min      │
├────────────────────────┴───────────┴───────────┴───────────┴───────────┴────────────┤
│ VOLUME PROCESSADO — ÚLTIMAS 24 HORAS                                               │
│                                                                                    │
│ 8k ┤                                      ●                                        │
│ 6k ┤                     ●────●────────────╯                                        │
│ 4k ┤       ●────●────────╯                                                         │
│ 2k ┤ ●─────╯                                                                       │
│    └────────────────────────────────────────────────────────────────────           │
│     00h      04h      08h      12h      16h      20h      agora                    │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ JOBS COM FALHA                           │ DEAD LETTER QUEUE                       │
│                                           │                                        │
│ 🔴 JOB-98412 · Geração de dieta          │ 37 itens aguardando ação               │
│ Timeout após 3 tentativas                 │                                        │
│ Aluno: ALU-48291 · há 4 min               │ Fotos de refeição              18      │
│ [Inspecionar] [Tentar novamente]          │ Geração de dieta               11      │
│                                           │ Notificações                    6      │
│ 🟠 JOB-98408 · Notificação Telegram      │ Webhooks Stripe                 2      │
│ Chat não encontrado · há 8 min            │                                        │
│ [Inspecionar] [Descartar]                 │ [Abrir dead letter queue]              │
│                                           │ [Reprocessar itens seguros]            │
│ 🟠 JOB-98392 · Foto de refeição          │                                        │
│ Formato não reconhecido · há 14 min        │                                        │
│ [Inspecionar] [Descartar]                 │                                        │
└───────────────────────────────────────────┴────────────────────────────────────────┘
```

## 3.4.1 Detalhe de um job

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Filas e jobs     JOB-98412 · Geração de dieta             🔴 Falhou             │
│                                                              [Reprocessar job]     │
├────────────────────────────────────────────────────────────────────────────────────┤
│ RESUMO                                                                             │
│ Fila                    diet-generation                                             │
│ Criado em               08/08/2026 às 15:42:18                                     │
│ Última tentativa        08/08/2026 às 15:44:06                                     │
│ Tentativas              3 de 3                                                      │
│ Duração total           1 min 48 s                                                  │
│ Aluno                   Lucas Almeida · ALU-48291                         [Abrir ↗]  │
│ Correlação              req_9f18bc2a                                      [Copiar] │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ LINHA DO TEMPO                           │ DADOS DO JOB                            │
│                                           │                                        │
│ 15:42:18  ● Job criado                   │ Tipo             diet_generation        │
│ 15:42:19  ● Validação concluída          │ Versão           v3.18                  │
│ 15:42:21  ● Catálogo TBCA carregado      │ Idioma           pt-BR                  │
│ 15:42:28  ● Contexto do aluno montado    │ Meta             perda_de_gordura       │
│ 15:43:02  🟠 Provedor sem resposta       │ Calorias         2.150 kcal             │
│ 15:43:14  ● Tentativa 2 iniciada         │ Restrições       lactose                │
│ 15:43:48  🟠 Timeout                     │ Refeições        5                      │
│ 15:44:06  🔴 Tentativa final falhou      │                                        │
│                                           │ [Visualizar payload mascarado]          │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ ERRO                                                                               │
│ ┌────────────────────────────────────────────────────────────────────────────────┐ │
│ │ ProviderTimeoutError: no response received within 30.000 ms                   │ │
│ │ provider=primary_ai · model=diet-v3 · attempt=3                               │ │
│ └────────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                    │
│ AÇÕES                                                                              │
│ [Reprocessar com provedor principal] [Usar fallback] [Marcar como resolvido]       │
└────────────────────────────────────────────────────────────────────────────────────┘
```
