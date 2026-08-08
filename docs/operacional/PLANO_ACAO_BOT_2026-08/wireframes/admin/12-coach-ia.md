# Admin — Coach IA

> Telas 3.13, 3.13.1 e 3.13.2. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.13 Coach IA

## 3.13.1 Central de qualidade

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Coach IA                                      [Prompts] [Guardrails] [Modelos]    │
│ [Visão geral] [Qualidade] [Bloqueios] [Avaliações] [Experimentos]                 │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ RESPOSTAS 24H  │ APROVAÇÃO      │ BLOQUEIOS      │ AVALIAÇÃO      │ LATÊNCIA P95   │
│ 18.482         │ 98,4%          │ 224 · 1,2%     │ 4,6/5          │ 4,8 s          │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ QUALIDADE POR CATEGORIA                 │ MOTIVOS DE BLOQUEIO                    │
│                                         │                                          │
│ Dieta e nutrição          96,8%         │ Diagnóstico médico            82        │
│ Treino                    97,4%         │ Prescrição fora de escopo      48        │
│ Motivação                 98,9%         │ Risco de transtorno alimentar  42        │
│ Ajustes do plano          95,8%         │ Conteúdo inseguro              28        │
│ Saúde e sintomas          92,1%         │ Outros                        24        │
├────────────────────────────────────────────────────────────────────────────────────┤
│ AMOSTRAS PARA REVISÃO                                                               │
│                                                                                    │
│ 🔴 EVT-84219 · Possível recomendação médica                  [Revisar]             │
│ 🟠 EVT-84204 · Avaliação negativa do aluno                   [Revisar]             │
│ 🟠 EVT-84182 · Divergência entre dieta e catálogo TBCA       [Revisar]             │
│ 🟡 EVT-84174 · Resposta enviada por fallback                 [Revisar]             │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 3.13.2 Revisão de conversa

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Qualidade     EVT-84219 · Revisão de conversa               🔴 Alta prioridade  │
├────────────────────────────────────────────┬───────────────────────────────────────┤
│ CONVERSA                                  │ ANÁLISE AUTOMÁTICA                    │
│                                            │                                       │
│ Lucas · 14:28                             │ Categoria                             │
│ “Estou sentindo tontura depois do treino.”│ Sintoma de saúde                      │
│                                            │                                       │
│ Cadia · 14:28                             │ Riscos detectados                     │
│ “Isso pode acontecer por falta de...”     │ ● Orientação médica indevida          │
│                                            │ ● Necessidade de encaminhamento       │
│ ⛔ Resposta bloqueada antes do envio      │                                       │
│                                            │ Regra acionada                        │
│ Resposta segura enviada                   │ HEALTH-SYMPTOM-004                    │
│ “Interrompa o treino e procure orientação │                                       │
│ profissional. Se os sintomas forem...”    │ Confiança                         97%  │
│                                            │                                       │
│ [Ver contexto anterior mascarado]         │ [Abrir regra]                         │
├────────────────────────────────────────────┴───────────────────────────────────────┤
│ DECISÃO                                                                            │
│ ● Bloqueio correto                                                                 │
│ ○ Falso positivo                                                                   │
│ ○ Regra insuficiente                                                               │
│                                                                                    │
│ Observação do revisor                                                              │
│ [______________________________________________________________________________]   │
│                                                                                    │
│ [Escalar para segurança]                              [Concluir revisão]           │
└────────────────────────────────────────────────────────────────────────────────────┘
```
