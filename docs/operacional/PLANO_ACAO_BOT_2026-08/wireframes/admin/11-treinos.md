# Admin — Treinos

> Telas 3.12, 3.12.1 e 3.12.2. Telas originais `3.x` do plano.

*Parte do [Plano de Ação 2026-08](../../../PLANO_ACAO_BOT_2026-08.md) — índice das telas em [README.md](../README.md).*

---

## 3.12 Treinos

## 3.12.1 Operação dos planos de treino

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Treinos                                  [Catálogo de exercícios] [Templates]      │
│ [Planos] [Gerações] [Revisões] [Exercícios reportados] [Falhas]                   │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ PLANOS ATIVOS  │ GERADOS HOJE   │ PARA REVISÃO   │ DOR REPORTADA  │ FALHAS         │
│ 3.842          │ 198            │ 14             │ 28             │ 4              │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 Buscar aluno ou plano   [Objetivo ▾] [Nível ▾] [Local ▾] [Status ▾]           │
├───────────────┬─────────────────┬──────────┬──────────────┬────────────┬─────────────┤
│ ALUNO         │ DIVISÃO         │ FREQUÊNCIA│ LOCAL       │ ADERÊNCIA  │ STATUS      │
├───────────────┼─────────────────┼──────────┼──────────────┼────────────┼─────────────┤
│ Lucas Almeida │ ABC             │ 4× semana │ Academia    │ 87%        │ ● Ativo     │
│ Ana Martins   │ Superior/Inferior│ 4× semana│ Academia    │ 92%        │ ● Ativo     │
│ João Ribeiro  │ Corpo inteiro   │ 3× semana │ Casa        │ 61%        │ 🟠 Atenção  │
│ Carla Souza   │ —               │ —         │ Academia    │ —          │ ○ Gerando   │
│ Bruno Santos  │ AB              │ 3× semana │ Casa        │ 42%        │ 🔴 Revisão  │
└───────────────┴─────────────────┴──────────┴──────────────┴────────────┴─────────────┘
```

## 3.12.2 Central de dor e dificuldade

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ Treinos › Exercícios reportados                                      [Exportar]   │
├────────────────┬────────────────┬────────────────┬────────────────┬────────────────┤
│ ABERTOS        │ ALTA PRIORIDADE│ EM ANÁLISE     │ AJUSTADOS HOJE │ TEMPO MÉDIO    │
│ 28             │ 6              │ 12             │ 18             │ 2h 14min       │
├────────────────────────────────────────────────────────────────────────────────────┤
│ [Prioridade ▾] [Região corporal ▾] [Exercício ▾] [Status ▾]                      │
├───────────────┬─────────────────┬──────────────────┬──────────────┬─────────────────┤
│ ALUNO         │ EXERCÍCIO       │ RELATO           │ PRIORIDADE   │ AÇÃO            │
├───────────────┼─────────────────┼──────────────────┼──────────────┼─────────────────┤
│ Lucas Almeida │ Supino inclinado│ Dor no ombro     │ 🔴 Alta      │ [Revisar]       │
│ Ana Martins   │ Agachamento     │ Joelho desconfort│ 🟠 Média     │ [Revisar]       │
│ João Ribeiro  │ Remada curvada  │ Técnica difícil  │ 🟡 Normal    │ [Revisar]       │
│ Carla Souza   │ Avanço          │ Sem equipamento  │ 🟡 Normal    │ [Revisar]       │
└───────────────┴─────────────────┴──────────────────┴──────────────┴─────────────────┘
```
