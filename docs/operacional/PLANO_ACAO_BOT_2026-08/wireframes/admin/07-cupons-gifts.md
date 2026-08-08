# Admin — Cupons e gifts

> Telas 3.8, 3.8.1–3.8.3. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.8 Cupons e gifts

## 3.8.1 Lista de campanhas

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Cupons e gifts                         [+ Novo cupom] [+ Criar gift]                │
│ [Cupons] [Gifts] [Campanhas] [Resgates]                                            │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ ATIVOS         │ RESGATES 30D   │ RECEITA GERADA│ DESCONTO DADO  │ CONVERSÃO      │
│ 18             │ 842            │ R$ 48.284      │ R$ 8.942       │ 32,4%          │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar código ou campanha             [Status ▾] [Tipo ▾] [Período ▾]          │
├──────────────┬─────────────┬──────────────┬───────────┬───────────┬─────────────────┤
│ CÓDIGO       │ BENEFÍCIO   │ VALIDADE     │ USOS      │ STATUS    │ RECEITA         │
├──────────────┼─────────────┼──────────────┼───────────┼───────────┼─────────────────┤
│ INFLU20      │ 20% · 1 mês │ 31/08/2026   │ 382/500   │ ● Ativo   │ R$ 18.420       │
│ TESTER30     │ 30 dias     │ 15/08/2026   │ 84/100    │ ● Ativo   │ R$ 4.284        │
│ VOLTA15      │ 15% · 3 meses│ 30/09/2026  │ 126/∞     │ ● Ativo   │ R$ 8.942        │
│ GIFT-ANUAL   │ 12 meses    │ sem validade │ 48/100    │ ● Ativo   │ R$ 12.482       │
│ JULHO10      │ 10% · 1 mês │ 31/07/2026   │ 202/500   │ ○ Encerrado│ R$ 9.184      │
└──────────────┴─────────────┴──────────────┴───────────┴───────────┴─────────────────┘
```

## 3.8.2 Criar cupom

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Cupons e gifts     Criar cupom                           [Salvar rascunho]       │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ CONFIGURAÇÃO                             │ PRÉVIA                                  │
│                                           │                                        │
│ Código                                    │ ┌────────────────────────────────────┐ │
│ [ AGOSTO20_________________________ ]      │ │ AGOSTO20                           │ │
│                                           │ │ 20% de desconto                    │ │
│ Tipo de benefício                         │ │ no primeiro mês                    │ │
│ ● Percentual  ○ Valor fixo  ○ Trial       │ │                                    │ │
│                                           │ │ Válido até 31/08/2026              │ │
│ Desconto                    [ 20 ] %       │ └────────────────────────────────────┘ │
│ Duração                                  │                                        │
│ ● Primeira cobrança                      │ RESUMO                                 │
│ ○ Por número de meses                    │ Aplicável a      Todos os planos       │
│ ○ Enquanto a assinatura estiver ativa    │ Limite           500 usos              │
│                                           │ Por usuário      1 uso                 │
│ PLANOS E ELEGIBILIDADE                    │ Receita estimada R$ 24.820             │
│ [✓] Essencial mensal                     │                                        │
│ [✓] Evolução mensal                      │                                        │
│ [ ] Planos anuais                        │                                        │
│                                           │                                        │
│ Validade           [08/08/2026] a [31/08/2026]                                    │
│ Limite total       [ 500 ]                                                        │
│ Limite por usuário [ 1   ]                                                        │
│                                           │                                        │
│ [Cancelar]                                      [Criar e ativar cupom]             │
└───────────────────────────────────────────┴────────────────────────────────────────┘
```

## 3.8.3 Gestão de gifts

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Cupons e gifts › Gifts                                   [+ Gerar lote de gifts]  │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ GERADOS        │ DISPONÍVEIS    │ RESGATADOS     │ EXPIRADOS      │ VALOR TOTAL    │
│ 1.284          │ 412            │ 824            │ 48             │ R$ 82.420      │
├────────────────────────────────────────────────────────────────────────────────────┤
│ [Código ou lote 🔍] [Status ▾] [Benefício ▾] [Campanha ▾] [Exportar]              │
├──────────────────┬──────────────┬──────────────┬────────────┬────────────┬───────────┤
│ CÓDIGO           │ BENEFÍCIO    │ CAMPANHA     │ STATUS     │ RESGATADO  │ AÇÕES     │
├──────────────────┼──────────────┼──────────────┼────────────┼────────────┼───────────┤
│ CADIA-A8K4-P2M9  │ 3 meses      │ Evento SP    │ Disponível │ —          │ ⋮         │
│ CADIA-B7Q2-X9N1  │ 12 meses     │ Influencers  │ Resgatado  │ 04/08/2026 │ ⋮         │
│ CADIA-C4W8-L1R6  │ 30 dias      │ Testers      │ Resgatado  │ 02/08/2026 │ ⋮         │
│ CADIA-D9T3-H7K2  │ 3 meses      │ Evento SP    │ Bloqueado  │ —          │ ⋮         │
└──────────────────┴──────────────┴──────────────┴────────────┴────────────┴───────────┘
```
