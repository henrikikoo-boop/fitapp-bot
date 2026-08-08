# Admin — Feature flags

> Telas 3.16, 3.16.1 e 3.16.2. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.16 Feature flags

## 3.16.1 Lista de flags

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Feature flags                                             [+ Nova feature flag]   │
│ Controle de lançamentos, experimentos e fallbacks                                 │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar flag                          [Ambiente ▾] [Status ▾] [Responsável ▾]   │
├──────────────────────────┬────────────┬────────────┬──────────────┬─────────────────┤
│ FLAG                     │ PRODUÇÃO   │ PÚBLICO    │ RESPONSÁVEL  │ ATUALIZADA      │
├──────────────────────────┼────────────┼────────────┼──────────────┼─────────────────┤
│ coach_streaming          │ ● 25%      │ Telegram   │ Produto      │ Hoje, 14:42     │
│ miniapp_meal_photo_v2    │ ● 100%     │ Todos      │ Produto      │ Hoje, 11:18     │
│ smart_shopping_list      │ ○ 0%       │ Interno    │ Nutrição     │ Ontem, 18:24    │
│ coach_provider_fallback  │ ● 100%     │ Todos      │ Plataforma   │ Ontem, 15:12    │
│ pollock_7_mobile         │ ● 50%      │ Android    │ Mobile       │ 06/08, 10:42    │
│ affiliate_tier_v2       │ ○ 0%       │ Afiliados  │ Growth       │ 05/08, 16:18    │
└──────────────────────────┴────────────┴────────────┴──────────────┴─────────────────┘
```

## 3.16.2 Configuração de rollout

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Feature flags     coach_streaming                            ● Ativa em produção│
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ CONFIGURAÇÃO                             │ IMPACTO                                 │
│                                           │                                        │
│ Nome          Streaming do Coach          │ Alunos elegíveis         4.284         │
│ Chave         coach_streaming             │ Alunos expostos          1.071         │
│ Responsável   Time de Produto             │ Conversas hoje           8.482         │
│ Descrição     Exibe a resposta enquanto   │ Erros relacionados          14         │
│               o Coach escreve.            │ Avaliação média            4,7/5       │
│                                           │                                        │
│ AMBIENTES                                 │ [Abrir relatório do rollout]            │
│ Desenvolvimento        ● 100%             │                                        │
│ Homologação            ● 100%             │                                        │
│ Produção               ● 25%              │                                        │
├────────────────────────────────────────────────────────────────────────────────────┤
│ REGRAS DE SEGMENTAÇÃO                                                              │
│                                                                                    │
│ 1. Canal é Telegram                                                                │
│ 2. Versão do Mini App é igual ou superior a 2.18                                   │
│ 3. Aluno não pertence ao grupo de exclusão `streaming-control`                     │
│                                                                                    │
│ Distribuição                                                                       │
│ [████████░░░░░░░░░░░░░░░░░░░░░░░░] 25%                                           │
│                                                                                    │
│ [Pausar rollout] [Alterar percentual] [Desativar em produção]                      │
├────────────────────────────────────────────────────────────────────────────────────┤
│ HISTÓRICO                                                                           │
│ Hoje 14:42 · 10% → 25% · alterado por Mariana Costa                                │
│ 07/08 09:18 · 5% → 10% · alterado por Rafael Lima                                  │
│ 06/08 16:32 · ativada em 5% · alterado por Mariana Costa                           │
└────────────────────────────────────────────────────────────────────────────────────┘
```
