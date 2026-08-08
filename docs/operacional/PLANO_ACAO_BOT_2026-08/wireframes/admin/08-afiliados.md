# Admin — Afiliados

> Telas 3.9, 3.9.1–3.9.4. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.9 Afiliados

## 3.9.1 Dashboard administrativo

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Afiliados                                  [+ Convidar afiliado] [Configurações]  │
│ [Resumo] [Afiliados] [Conversões] [Comissões] [Saques] [Materiais]                │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ ATIVOS         │ ASSINANTES     │ RECEITA GERADA│ COMISSÕES      │ CONVERSÃO      │
│ 284            │ 1.842          │ R$ 142.820     │ R$ 18.482      │ 8,7%           │
│ ↑ 18           │ ↑ 124          │ ↑ 14,2%        │ ↑ 12,8%        │ ↑ 0,6 pp       │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ RECEITA POR AFILIADOS                    │ TOP AFILIADOS                          │
│                                           │                                        │
│ 160k ┤                              ●     │ 1. Marina Fit      R$ 18.420           │
│ 120k ┤                  ●────●───────╯     │ 2. Projeto Shape   R$ 14.892           │
│  80k ┤       ●────●─────╯                 │ 3. João Personal   R$ 11.284           │
│  40k ┤ ●─────╯                           │ 4. Time da Carol   R$ 9.842            │
│      └──────────────────────────────      │ 5. Vida em Foco    R$ 8.420            │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ FUNIL DE AFILIADOS                                                                 │
│ 22.482 cliques → 7.284 cadastros → 3.102 trials → 1.842 assinantes                │
│       32,4%                 42,6%                 59,4%                             │
├────────────────────────────────────────────────────────────────────────────────────┤
│ PENDÊNCIAS                                                                          │
│ 🟠 12 saques aguardando aprovação                R$ 8.284,20       [Revisar]       │
│ 🟠 8 cadastros aguardando validação               —                [Revisar]       │
│ 🔴 3 afiliados com atividade suspeita             —                [Investigar]    │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.9.2 Lista de afiliados

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Afiliados › Todos                                                  [Exportar]      │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar nome, código ou documento                                                │
│ [Status ▾] [Faixa ▾] [Período ▾] [Risco ▾] [Ordenar por receita ▾]               │
├─────────────────┬───────────┬────────────┬────────────┬──────────────┬───────────────┤
│ AFILIADO        │ INDICADOS │ ATIVOS     │ RECEITA    │ COMISSÃO    │ STATUS        │
├─────────────────┼───────────┼────────────┼────────────┼──────────────┼───────────────┤
│ Marina Fit      │ 42        │ 31         │ R$ 6.482   │ R$ 598,40   │ ● Ativo       │
│ Projeto Shape   │ 184       │ 126        │ R$ 14.892  │ R$ 1.428,20 │ ● Ativo       │
│ João Personal   │ 142       │ 98         │ R$ 11.284  │ R$ 1.092,80 │ ● Ativo       │
│ Vida em Foco    │ 94        │ 62         │ R$ 8.420   │ R$ 824,60   │ 🟠 Revisão     │
│ Fit com Ana     │ 28        │ 14         │ R$ 1.842   │ R$ 184,20   │ ○ Pausado      │
└─────────────────┴───────────┴────────────┴────────────┴──────────────┴───────────────┘
```

## 3.9.3 Aprovação de saques

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Afiliados › Saques                                   [Aprovar selecionados]       │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ PENDENTES      │ EM ANÁLISE     │ APROVADOS HOJE│ PAGOS NO MÊS   │ VALOR PENDENTE │
│ 12             │ 3              │ 8              │ 142            │ R$ 8.284,20    │
├────────────────────────────────────────────────────────────────────────────────────┤
│ [□] Selecionar todos     [Status ▾] [Risco ▾] [Período ▾]                        │
├────┬─────────────────┬────────────┬──────────────┬──────────────┬──────────┬─────────┤
│    │ AFILIADO        │ VALOR      │ SOLICITAÇÃO  │ RECEBIMENTO  │ RISCO    │ AÇÕES  │
├────┼─────────────────┼────────────┼──────────────┼──────────────┼──────────┼─────────┤
│ □  │ Marina Fit      │ R$ 1.000,00│ 08/08 09:14  │ PIX          │ Baixo    │ Revisar │
│ □  │ Projeto Shape   │ R$ 2.842,20│ 08/08 08:42  │ Conta        │ Baixo    │ Revisar │
│ □  │ Vida em Foco    │ R$ 824,60  │ 07/08 22:18  │ PIX          │ 🟠 Médio │ Revisar │
│ □  │ Fit com Ana     │ R$ 184,20  │ 07/08 19:22  │ PIX          │ Baixo    │ Revisar │
├────┴─────────────────┴────────────┴──────────────┴──────────────┴──────────┴─────────┤
│ Valor selecionado: R$ 0,00                                                         │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.9.4 Revisão de saque

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Saques     SAQ-2026-0842 · Marina Fit                       🟠 Em análise        │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ SOLICITAÇÃO                              │ TITULAR                                │
│                                           │                                        │
│ Valor solicitado      R$ 1.000,00         │ Marina de Souza                       │
│ Saldo anterior        R$ 1.284,60         │ CPF •••.428.•••-10                    │
│ Saldo posterior       R$   284,60         │ Cadastro validado em 12/03/2026       │
│ Método                PIX                 │ Status KYC        ● Verificado          │
│ Chave                 ma••••@email.com    │ Risco             Baixo                │
│ Solicitado em         08/08/2026 09:14    │                                        │
├────────────────────────────────────────────────────────────────────────────────────┤
│ ORIGEM DO SALDO                                                                    │
│ 84 comissões aprovadas                    R$ 1.042,40                               │
│ 12 renovações                            R$   143,88                               │
│ 4 ajustes                                R$    98,32                               │
│ Estornos pendentes                       R$     0,00                               │
├────────────────────────────────────────────────────────────────────────────────────┤
│ VERIFICAÇÕES                                                                        │
│ ✓ Documento e titularidade conferidos                                               │
│ ✓ Prazo de garantia encerrado                                                       │
│ ✓ Nenhum chargeback relacionado                                                    │
│ ✓ Chave PIX pertence ao titular                                                    │
│                                                                                    │
│ Observação interna                                                                  │
│ [______________________________________________________________________________]   │
│                                                                                    │
│ [Rejeitar] [Solicitar documentação]                         [Aprovar saque]         │
└────────────────────────────────────────────────────────────────────────────────────┘
```
