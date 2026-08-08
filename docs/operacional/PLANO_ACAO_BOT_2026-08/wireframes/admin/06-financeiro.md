# Admin — Financeiro

> Telas 3.7, 3.7.1 e 3.7.2. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.7 Financeiro

## 3.7.1 Dashboard financeiro

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Financeiro                              Agosto de 2026 ▾   [Exportar relatório]    │
│ [Resumo] [Transações] [Inadimplência] [Reembolsos] [Saques] [Conciliação]         │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ RECEITA BRUTA  │ RECEITA LÍQUIDA│ TAXAS          │ REEMBOLSOS     │ COMISSÕES      │
│ R$ 342.840     │ R$ 318.420     │ R$ 12.284      │ R$ 3.482       │ R$ 8.654       │
│ ↑ 11,4%        │ ↑ 10,8%        │ 3,58%          │ 1,02%          │ 2,52%          │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ RECEITA — ÚLTIMOS 12 MESES               │ COMPOSIÇÃO DA RECEITA                  │
│                                           │                                        │
│ 350k ┤                              ●     │ Evolução mensal          54%            │
│ 300k ┤                    ●────●─────╯     │ Essencial mensal         28%            │
│ 250k ┤          ●────●────╯               │ Planos anuais            15%            │
│ 200k ┤ ●────────╯                         │ Gifts e outros             3%            │
│      └──────────────────────────────      │                                        │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ FLUXO FINANCEIRO                                                                   │
│                                                                                    │
│ Pagamentos aprovados              4.582                         R$ 338.420          │
│ Pagamentos recuperados              112                         R$   8.942          │
│ Pagamentos recusados                 82                         R$   6.214          │
│ Reembolsos                            47                         R$   3.482          │
│ Chargebacks                            8                         R$     638          │
├────────────────────────────────────────────────────────────────────────────────────┤
│ PENDÊNCIAS                                                                          │
│ 🔴 8 chargebacks aguardando resposta                  [Revisar]                    │
│ 🟠 12 saques de afiliados aguardando aprovação        [Revisar]                    │
│ 🟠 Divergência de R$ 184,20 na conciliação de 07/08   [Investigar]                │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.7.2 Transações

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Financeiro › Transações                                        [Exportar CSV]      │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar ID, aluno ou documento                                                    │
│ [Período ▾] [Status ▾] [Tipo ▾] [Plano ▾] [Origem ▾] [Valor ▾]                   │
├────────────┬───────────────┬─────────────┬───────────┬─────────────┬────────────────┤
│ DATA       │ CLIENTE       │ TIPO        │ VALOR     │ STATUS      │ IDENTIFICADOR  │
├────────────┼───────────────┼─────────────┼───────────┼─────────────┼────────────────┤
│ 08/08 15:42│ Lucas Almeida │ Renovação   │ R$ 79,90  │ ● Aprovado  │ PAY-98481      │
│ 08/08 15:38│ Ana Martins   │ Assinatura  │ R$ 49,90  │ ● Aprovado  │ PAY-98480      │
│ 08/08 15:31│ Bruno Santos  │ Renovação   │ R$ 49,90  │ 🔴 Recusado │ PAY-98479      │
│ 08/08 15:14│ Júlia Costa   │ Reembolso   │ −R$ 79,90 │ 🟠 Processado│ REF-28412     │
│ 08/08 14:58│ Pedro Souza   │ Gift anual  │ R$ 699,00 │ ● Aprovado  │ PAY-98477      │
├────────────┴───────────────┴─────────────┴───────────┴─────────────┴────────────────┤
│ Total filtrado: R$ 342.840,20                              [‹] 1 2 3 ... 284 [›]    │
└────────────────────────────────────────────────────────────────────────────────────┘
```
