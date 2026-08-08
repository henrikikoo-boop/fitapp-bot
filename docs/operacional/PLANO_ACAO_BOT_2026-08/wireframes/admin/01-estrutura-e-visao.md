# Admin — Estrutura e visão geral

> Telas 3.1–3.2. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.1 Estrutura geral

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ CADIA ADMIN                          🔍 Buscar aluno, pagamento ou evento    🔔  ◉ │
├──────────────────┬─────────────────────────────────────────────────────────────────┤
│ VISÃO GERAL      │                                                                 │
│ Operação         │                    ÁREA DE CONTEÚDO                              │
│ Alunos           │                                                                 │
│ Assinaturas      │                                                                 │
│ Financeiro       │                                                                 │
│ Afiliados        │                                                                 │
│ Cupons e gifts   │                                                                 │
│ Relatórios       │                                                                 │
│──────────────────│                                                                 │
│ PRODUTO          │                                                                 │
│ Dietas           │                                                                 │
│ Treinos          │                                                                 │
│ Coach IA         │                                                                 │
│ Notificações     │                                                                 │
│──────────────────│                                                                 │
│ SISTEMA          │                                                                 │
│ Serviços         │                                                                 │
│ Filas e jobs     │                                                                 │
│ Eventos e logs   │                                                                 │
│ Feature flags    │                                                                 │
│ Auditoria        │                                                                 │
│ Configurações    │                                                                 │
├──────────────────┴─────────────────────────────────────────────────────────────────┤
│ Produção ● saudável · versão 2.18.4 · atualizado há 18 segundos                    │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.2 Visão geral operacional

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Visão geral                                      08 ago 2026 ▾   [Exportar]        │
│ Situação da plataforma e do negócio                                                 │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ ALUNOS ATIVOS  │ MRR            │ ASSINATURAS    │ CHURN          │ RECEITA HOJE   │
│ 4.284          │ R$ 318.420     │ 4.671          │ 3,8%           │ R$ 14.820      │
│ ↑ 8,2%         │ ↑ 11,4%        │ 142 em trial   │ ↓ 0,4 pp       │ ↑ 9,1%         │
├────────────────┴────────────────┴────────────────┴────────────────┴────────────────┤
│ SAÚDE DA PLATAFORMA                                    [Abrir monitoramento]       │
│                                                                                    │
│ API principal          ● Operacional       p95 284 ms       99,98%                 │
│ Telegram Bot           ● Operacional       p95 410 ms       99,96%                 │
│ WhatsApp               ● Operacional       p95 522 ms       99,91%                 │
│ Coach IA               🟠 Degradado         p95 8,4 s        98,72%                 │
│ Processamento de fotos ● Operacional       fila: 18         99,82%                 │
│ Pagamentos             ● Operacional       falhas: 0,8%      99,99%                 │
├────────────────────────────────────────────┬───────────────────────────────────────┤
│ ATIVIDADE — ÚLTIMOS 30 DIAS               │ ATENÇÃO NECESSÁRIA                    │
│                                            │                                       │
│ 6k ┤                         ●             │ 🔴 82 pagamentos falharam             │
│ 5k ┤              ●────●─────╯             │ 🟠 Coach IA acima do p95 esperado      │
│ 4k ┤       ●──────╯                        │ 🟠 47 trials vencem nas próximas 24h    │
│ 3k ┤ ●─────╯                              │ 🟡 12 saques aguardam aprovação         │
│    └──────────────────────────            │                                       │
│     Alunos  Check-ins  Treinos  Mensagens │ [Ver central de pendências]            │
├────────────────────────────────────────────┴───────────────────────────────────────┤
│ FUNIL DO ALUNO                                                                    │
│ 18.420 visitantes → 7.284 cadastros → 5.102 anamneses → 4.671 assinaturas         │
│       39,5%                 70,0%                  91,6%                            │
└────────────────────────────────────────────────────────────────────────────────────┘
```
