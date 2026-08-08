# Admin — Dietas

> Telas 3.11, 3.11.1 e 3.11.2. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.11 Dietas

## 3.11.1 Operação de planos alimentares

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Dietas                                             [Catálogo TBCA] [Configurações]│
│ [Visão geral] [Gerações] [Revisões] [Falhas] [Templates]                          │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ PLANOS ATIVOS  │ GERADOS HOJE   │ EM PROCESSO    │ PARA REVISÃO   │ FALHAS HOJE    │
│ 4.182          │ 284            │ 42             │ 18             │ 7              │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar aluno ou plano       [Status ▾] [Objetivo ▾] [Restrição ▾] [Período ▾] │
├───────────────┬────────────────┬──────────────┬──────────────┬────────────┬──────────┤
│ ALUNO         │ OBJETIVO       │ ENERGIA      │ RESTRIÇÕES   │ ATUALIZADO │ STATUS   │
├───────────────┼────────────────┼──────────────┼──────────────┼────────────┼──────────┤
│ Lucas Almeida │ Perder gordura │ 2.150 kcal   │ Lactose      │ Hoje 14:42 │ ● Ativo  │
│ Ana Martins   │ Ganhar massa   │ 2.480 kcal   │ Nenhuma      │ Hoje 13:18 │ ● Ativo  │
│ João Ribeiro  │ Reeducação     │ 1.840 kcal   │ Vegetariano  │ Hoje 12:42 │ 🟠 Revisão│
│ Carla Souza   │ —              │ —            │ Glúten       │ Hoje 11:28 │ ○ Gerando│
│ Bruno Santos  │ Perder gordura │ 1.920 kcal   │ Nenhuma      │ Ontem      │ 🔴 Falha │
└───────────────┴────────────────┴──────────────┴──────────────┴────────────┴──────────┘
```

## 3.11.2 Revisão de dieta gerada

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ ← Dietas     Plano de João Ribeiro                         🟠 Revisão necessária  │
│              Meta: 1.840 kcal · vegetariano                 [Publicar plano]       │
├───────────────────────────────────────────┬────────────────────────────────────────┤
│ PLANO GERADO                            │ VALIDAÇÕES                              │
│                                         │                                          │
│ Café da manhã           382 kcal        │ ✓ Energia dentro da meta                │
│ Aveia, banana, leite vegetal            │ ✓ Proteína mínima atingida              │
│                                         │ ✓ Restrição vegetariana respeitada       │
│ Lanche                  214 kcal        │ 🟠 Ferro abaixo da referência diária     │
│ Iogurte e castanhas                    │ 🟠 Alimento repetido em 4 refeições      │
│                                         │ ✓ Nenhum conflito de alergia             │
│ Almoço                  628 kcal        │                                          │
│ Arroz, feijão, tofu e salada            │ MACROS                                   │
│                                         │ Proteína        122/125 g                │
│ Lanche                  188 kcal        │ Carboidrato     218/220 g                │
│ Fruta e pasta de amendoim               │ Gordura          54/55 g                 │
│                                         │ Fibras           31/28 g                 │
│ Jantar                  426 kcal        │                                          │
│ Massa, lentilha e legumes               │ [Ver análise nutricional completa]       │
├───────────────────────────────────────────┴────────────────────────────────────────┤
│ SUGESTÃO AUTOMÁTICA                                                                │
│ Substituir o iogurte do segundo lanche por uma opção enriquecida com ferro.         │
│                                                                                    │
│ [Aplicar sugestão] [Editar manualmente] [Regerar refeição]                         │
├────────────────────────────────────────────────────────────────────────────────────┤
│ [Rejeitar geração] [Solicitar nova geração]                       [Publicar plano] │
└────────────────────────────────────────────────────────────────────────────────────┘
```
