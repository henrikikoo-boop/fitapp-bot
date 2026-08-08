# Admin — Assinaturas

> Telas 3.6 e 3.6.1. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.6 Assinaturas

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Assinaturas                                [+ Criar assinatura] [Exportar]         │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ ATIVAS         │ EM TRIAL       │ INADIMPLENTES │ CANCELADAS 30D │ MRR            │
│ 4.671          │ 142            │ 82             │ 176            │ R$ 318.420     │
│ ↑ 6,8%         │ 38 vencem hoje │ R$ 6.214       │ ↓ 4,2%         │ ↑ 11,4%        │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar assinatura ou cliente                                                   │
│ [Status ▾] [Plano ▾] [Período ▾] [Origem ▾] [Afiliado ▾] [Mais filtros]          │
├───────────────┬─────────────┬────────────┬──────────────┬──────────────┬────────────┤
│ CLIENTE       │ PLANO       │ STATUS     │ VALOR        │ RENOVAÇÃO    │ ORIGEM     │
├───────────────┼─────────────┼────────────┼──────────────┼──────────────┼────────────┤
│ Lucas Almeida │ Evolução    │ ● Ativa    │ R$ 79,90/mês │ 14/08/2026   │ Orgânico   │
│ Ana Martins   │ Essencial   │ 🟠 Trial   │ R$ 49,90/mês │ 11/08/2026   │ MARINAFIT  │
│ Bruno Santos  │ Essencial   │ 🔴 Falhou  │ R$ 49,90/mês │ 07/08/2026   │ Orgânico   │
│ Júlia Costa   │ Evolução    │ ○ Cancelada│ R$ 79,90/mês │ —            │ INFLU20    │
│ Pedro Souza   │ Anual       │ ● Ativa    │ R$ 699,00/ano│ 08/01/2027   │ Gift       │
├───────────────┴─────────────┴────────────┴──────────────┴──────────────┴────────────┤
│ 1–50 de 5.071                                               [‹] 1 2 3 ... 102 [›] │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.6.1 Detalhe da assinatura

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Assinaturas     SUB-29482 · Lucas Almeida                    ● Ativa            │
│                                                               [Gerenciar ▾]       │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ ASSINATURA                               │ PAGAMENTO                              │
│                                           │                                        │
│ Plano                 Evolução mensal     │ Método          Visa final 4821        │
│ Valor                 R$ 79,90            │ Última cobrança 14/07/2026             │
│ Início                14/03/2026          │ Próxima         14/08/2026             │
│ Próxima renovação     14/08/2026          │ Status          Pago                   │
│ Origem                Afiliado MARINAFIT  │ Stripe ID       sub_8x...2p    [Copiar]│
│ Comissão              10% recorrente      │                                        │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ HISTÓRICO                                                                           │
│ 14/07/2026  Renovação aprovada          R$ 79,90                       ● Pago       │
│ 14/06/2026  Renovação aprovada          R$ 79,90                       ● Pago       │
│ 14/05/2026  Falha inicial + recuperação R$ 79,90                       ● Pago       │
│ 14/04/2026  Renovação aprovada          R$ 79,90                       ● Pago       │
├────────────────────────────────────────────────────────────────────────────────────┤
│ [Alterar plano] [Aplicar desconto] [Pausar] [Cancelar assinatura]                  │
└────────────────────────────────────────────────────────────────────────────────────┘
```
