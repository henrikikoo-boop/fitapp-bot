# Admin — Notificações

> Telas 3.14, 3.14.1 e 3.14.2. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.14 Notificações

## 3.14.1 Operação das mensagens

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Notificações                               [+ Criar campanha] [Templates]          │
│ [Resumo] [Transacionais] [Campanhas] [Agendadas] [Falhas]                         │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ ENVIADAS 24H   │ ENTREGUES      │ INTERAÇÕES     │ FALHARAM       │ CANCELADAS     │
│ 82.184         │ 79.842 · 97,1% │ 31.284 · 38,1% │ 1.142 · 1,4%   │ 1.200 · 1,5%   │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ ENTREGA POR CANAL                       │ MENSAGENS POR TIPO                      │
│                                         │                                          │
│ Telegram               98,4%            │ Refeições                   28.482      │
│ WhatsApp               96,1%            │ Água                        18.214      │
│ Push dos apps          97,8%            │ Treinos                     14.824      │
│ E-mail                 94,2%            │ Peso e medidas               8.420      │
│                                         │ Engajamento                  7.842      │
│                                         │ Pagamentos                   4.402      │
├────────────────────────────────────────────────────────────────────────────────────┤
│ ALERTAS                                                                             │
│ 🟠 824 mensagens Telegram aguardando processamento             [Ver fila]          │
│ 🟠 Taxa de leitura do lembrete de água caiu 8,2 pp              [Analisar]          │
│ 🔴 184 números WhatsApp inválidos                               [Revisar]           │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.14.2 Criar campanha

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Campanhas     Nova campanha                                      [Salvar]       │
├───────────────────────────────┬────────────────────────────────────────────────────┤
│ CONFIGURAÇÃO                  │ PRÉVIA — TELEGRAM                                  │
│                               │                                                    │
│ Nome interno                  │ ┌────────────────────────────────────────────────┐ │
│ [Retomada de check-in_____]   │ │ Cadia                                          │ │
│                               │ │                                                │ │
│ Objetivo                      │ │ Oi, Lucas! Faz 7 dias que você não registra    │ │
│ [Reengajamento ▾]             │ │ seu progresso. Que tal começar pelo peso de    │ │
│                               │ │ hoje? Leva menos de um minuto.                 │ │
│ Público                       │ │                                                │ │
│ [Alunos sem check-in 7d ▾]    │ │ [Registrar meu peso]                          │ │
│                               │ │ [Falar com a Cadia]                            │ │
│ Canais                        │ └────────────────────────────────────────────────┘ │
│ [✓] Telegram                  │                                                    │
│ [✓] WhatsApp                  │ PÚBLICO ESTIMADO                                  │
│ [ ] E-mail                    │ 1.284 alunos                                      │
│                               │                                                    │
│ Mensagem                      │ Respeitando horário e fuso                        │
│ [Oi, {{primeiro_nome}}!... ]  │ 1.142 recebem hoje                               │
│                               │ 142 recebem amanhã                                │
│ Botão principal               │                                                    │
│ [Registrar meu peso_______]   │                                                    │
│ Ação [Abrir registro de peso] │                                                    │
│                               │                                                    │
│ Envio                         │                                                    │
│ ● Melhor horário do aluno     │                                                    │
│ ○ Data e horário específicos  │                                                    │
├───────────────────────────────┴────────────────────────────────────────────────────┤
│ [Cancelar]                      [Enviar teste] [Revisar e programar campanha]      │
└────────────────────────────────────────────────────────────────────────────────────┘
```
