# Refatoração de UI — Ascenda (aluno, mobile)

**Status:** proposta de execução. Aplica os tokens de
[`design-system.md`](design-system.md) ao app `apps/mobile-student`.

**Foco do produto:** registro rápido. O aluno abre o app para marcar uma série,
registrar uma refeição ou ver se está no caminho certo — não para ler. Toda
decisão de UI aqui se resolve perguntando "isso reduz o número de toques até o
registro ser salvo?".

## 1. Estado atual (auditoria)

- Mesma stack base do Coach: Expo ~54, Expo Router ~6, RN 0.81.5, React 19.1.
  Zero lib de UI, zero lib de gráfico.
- 11 rotas: onboarding, Hoje, Treino, Nutrição, Evolução (`progress.tsx`),
  Privacidade. Cobre exatamente o escopo do MVP descrito
  em [`docs/archive/mobile-mvp.md`](archive/mobile-mvp.md).
  (⛔ "login/convite" foi descontinuado — fim do modelo aluno × professor,
  07/2026.)
- **Sem tab bar** — navegação entre Hoje/Nutrição/Evolução/Privacidade é só
  por botões dentro de um card na Home.
- **Tendência de peso hoje é texto ASCII** (`'▰'.repeat(...)`) em
  `progress.tsx` — não é um gráfico real. É o ponto mais visível a modernizar.
- JSX muito denso (linhas de 300–900+ caracteres em `index.tsx`,
  `nutrition.tsx`, `progress.tsx`) — qualquer mudança de layout precisa
  reescrever a tela, não só o estilo.
- `mobileTheme` existe mas nenhuma tela do app o importa — cada tela
  reimplementa a paleta hardcoded no próprio `StyleSheet.create`.
- Fluxo de treino (`workout.tsx`) já é o mais maduro do app: outbox
  offline, `operationId` para idempotência, alvo de toque de 64dp nos
  inputs de série — **manter esse padrão de interação**, só trocar a pele
  visual.
- Nutrição sem outbox (diferente de treino/tracking) — inconsistência de
  padrão offline dentro do próprio app, fora do escopo visual mas vale
  registrar.
- Upload de foto de progresso não implementado (só listagem/exclusão) —
  bloqueado por falta de image picker, não por design.
- Componentes reutilizáveis: só os 3 genéricos de `packages/mobile-core`
  (`Screen`, `Card`, `PrimaryButton`).

## 2. Decisões de arquitetura

Mesmas decisões de `ui-refactor-coach.md` §2 (StyleSheet + tokens
compartilhados, `react-native-svg`, sem NativeWind) — os dois apps mobile
compartilham `packages/mobile-core`, então a decisão de stack é uma só.
Específico deste app:

| Decisão | Escolha | Motivo |
|---|---|---|
| Estrutura de tela | Quebrar os arquivos densos (`index.tsx`, `nutrition.tsx`, `progress.tsx`) em componentes menores por seção, não só reformatar o JSX existente | O problema não é só estético — telas de 1 função gigante são o que torna qualquer ajuste de layout arriscado; o redesign é a oportunidade de corrigir isso junto |
| Registro de refeição | Manter texto livre (sem catálogo de alimentos) nesta v1, mas com chips de sugestão (últimos alimentos registrados) acima do campo de texto | Adicionar busca de alimentos é escopo de produto (base nutricional), não de design — fora deste documento |
| Gráfico de evolução | `StreakHeatmap` + `LineChart` de peso, ambos SVG próprios | Substitui diretamente as barras ASCII; ver design-system.md §4.4 |

## 3. Nova navegação — bottom tabs

```
┌──────────────────────────────────────────┐
│                                            │
│              (conteúdo da aba)            │
│                                            │
├──────────────────────────────────────────┤
│  ☀️ Hoje    🏋 Treino   🍎 Nutrição   📈 Evolução │
└──────────────────────────────────────────┘
```

4 abas (não 5) — Privacidade fica acessível a partir de um ícone de perfil no
topo da aba Hoje, não numa 5ª aba, porque não é uma ação de uso diário e
tab bar de 5 itens deixa os alvos de toque menores exatamente no app que mais
precisa de alvos grandes. Onboarding continua fora das tabs, como fluxo de
tela cheia com `Stepper` de progresso (novo — hoje não há indicador visual de
quantos passos faltam).

## 4. Wireframes por tela

### 4.1 Hoje — hub de ações rápidas

```
┌──────────────────────────────────────────┐
│  Olá, {nome}          🔥 12 dias   👤     │
├──────────────────────────────────────────┤
│ ┌ Treino de hoje ───────────────────────┐ │
│ │ Upper body · 5 exercícios              │ │
│ │        [ Iniciar treino ]              │ │
│ └────────────────────────────────────────┘ │
│ ┌ Nutrição ──────────────────────────────┐ │
│ │ 💧●●●○○ 3/5 copos   [Segui o plano ✓]  │ │
│ │        [ Registrar refeição ]          │ │
│ └────────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

- Ofensiva/streak (🔥 N dias) no topo — é o gatilho motivacional mais barato
  de implementar e o mais alinhado ao objetivo "registro rápido, todo dia".
  Usa `color.status.warning`/laranja para o número, não a cor de marca (evita
  disputar atenção com o CTA principal).
  ,
- Água como stepper de 5 pontos tocáveis (não input numérico) — 1 toque
  registra 1 copo, sem abrir tela nova.
- Os dois cards de ação (Treino, Nutrição) são a via rápida; a tab bar é a
  via alternativa para quem quer navegar direto — os dois caminhos coexistem
  de propósito (redundância deliberada, ver design-system.md princípio 2).

### 4.2 Treino — sessão e registro de série

```
┌──────────────────────────────────────────┐
│ ← Upper body            2/5 exercícios    │
├──────────────────────────────────────────┤
│ Supino reto                                │
│ ┌ Série 1 (anterior: 40kg×10) ───────────┐ │
│ │  [ 40.0 ] kg    [ 10 ] reps    ✓ feito │ │
│ └──────────────────────────────────────────┘ │
│ ┌ Série 2 ──────────────────────────────┐ │
│ │  [ __.0 ] kg    [ __ ] reps            │ │
│ └──────────────────────────────────────────┘ │
│                                            │
│         [ Concluir treino ]  (sticky)     │
└──────────────────────────────────────────┘
```

Mudanças sobre o fluxo atual (que já funciona bem — outbox, idempotência,
64dp): pré-preencher com o valor da série anterior como placeholder (menos
digitação = mais chance de registrar), botão "Concluir treino" fixo no
rodapé em vez de precisar rolar até o fim, indicador de progresso
"2/5 exercícios" no topo. Nenhuma dessas mudanças toca a lógica de outbox —
é só camada visual sobre o `workoutOperation` existente.

### 4.3 Nutrição — registro rápido

```
┌──────────────────────────────────────────┐
│ Plano alimentar de hoje                   │
├──────────────────────────────────────────┤
│ [✓ Segui o plano hoje]                    │
│ 💧 ●●●○○  [+ copo]                        │
├──────────────────────────────────────────┤
│ Registrar o que comi                      │
│ [Repetir ontem]  [Frango+arroz]  [+ novo] │
│ ┌────────────────────────────────────────┐ │
│ │ (campo de texto livre, some quando      │ │
│ │  algum chip é tocado — 1 toque = salvo) │ │
│ └────────────────────────────────────────┘ │
└──────────────────────────────────────────┘
```

Chips de sugestão = os 2–3 últimos registros textuais do aluno (dado que já
existe via `useNutritionQuery`, sem precisar de catálogo de alimentos novo).
"Repetir ontem" já existe na API — só precisa virar chip de 1 toque em vez de
botão de texto genérico.

### 4.4 Evolução — o gráfico "impactante"

Tela com maior salto visual do redesign — troca ASCII por gráfico real.

```
┌──────────────────────────────────────────┐
│ Evolução                                  │
├──────────────────────────────────────────┤
│ Sequência (12 semanas)                    │
│ ┌────────────────────────────────────────┐ │
│ │ ▢▢▩▩▣ ▢▩▣▣▩ ▢▢▩▣▣ ▩▣▣▩▢ ...           │ │
│ │ (heatmap estilo GitHub, verde de marca) │ │
│ └────────────────────────────────────────┘ │
│ Peso — 90 dias                    −2.4kg  │
│ ┌────────────────────────────────────────┐ │
│ │        ╱‾╲                              │ │
│ │      ╱╱   ╲___╱‾╲___                   │ │
│ │  (linha verde marca, tooltip on press) │ │
│ └────────────────────────────────────────┘ │
│ Medidas                                    │
│ Cintura   82cm   ▼2cm desde a última       │
│ Quadril   98cm   ▲0.5cm desde a última     │
├──────────────────────────────────────────┤
│ Fotos de progresso          [+ adicionar]  │
│ [ img ] [ img ] [ img ]                    │
└──────────────────────────────────────────┘
```

- `StreakHeatmap` (design-system.md §4.4/§1.5) substitui as barras ASCII —
  intensidade por dia = treino + refeição + água registrados, não só peso.
- `LineChart` de peso com delta no cabeçalho (`−2.4kg`) em `color.status.good`
  ou `color.brand.primary` conforme o objetivo do aluno (perda/ganho) — o
  sinal da cor depende da meta cadastrada, não é sempre "verde = bom".
- Medidas usam `DivergingBar`/seta (▲▼) — nunca um número solto sem
  indicação de direção.
- "+ adicionar" foto fica visível mesmo com upload ainda não implementado no
  backend desta fase — abre um estado "em breve" em vez de esconder o botão,
  para não parecer que a feature não existe.

### 4.5 Onboarding

Adiciona `Stepper` (passo N de M) no topo de cada tela do fluxo — hoje não
há indicador de progresso, o que é especialmente ruim num fluxo que já é
"retomável" (o aluno pode fechar e voltar depois, mas hoje não vê quanto
falta).

## 5. Componentes a expandir em `packages/mobile-core`

Compartilhados com o Coach (`ui-refactor-coach.md` §5) — adiciona a este app:

| Componente | Uso específico |
|---|---|
| `Stepper` | progresso do onboarding |
| `ChipGroup` | sugestões de refeição, seleção de exercício |
| `WaterStepper` | 5 pontos tocáveis, água do dia |
| `StreakHeatmap` | Evolução |
| `LineChart`, `DivergingBar` | Evolução |
| `Fab` (floating action button) | atalho "+ registrar" flutuante, opcional se os cards da Home já cobrirem o caso de uso |

## 6. Fases de execução

| Fase | Entregável | Saída | Rollback |
|---|---|---|---|
| A | `mobileTheme` expandido via `packages/ui-tokens` (compartilhado com Coach) | Nenhuma tela muda ainda | Reverter import |
| B | Componentes novos da §5 (parte compartilhada já feita na Fase B de `ui-refactor-coach.md`) | Componentes renderizam com dado mockado | Apagar, nada depende ainda |
| C | Tab bar de 4 itens + `Stepper` no onboarding | Navegação por abas funciona sem regressão dos fluxos `push` (`workout`) | Reverter `_layout.tsx` para `Stack` |
| D | Quebra dos arquivos densos (`index.tsx`, `nutrition.tsx`, `progress.tsx`) em componentes de seção, mantendo a lógica de outbox/hooks intacta | Mesmo comportamento funcional, arquivos menores e testáveis | Reversível arquivo a arquivo |
| E | Migração visual tela a tela: Hoje → Treino → Nutrição → Evolução → Privacidade | Zero cor hex hardcoded fora de `theme.ts`, zero ASCII de gráfico | Cada tela revertível independentemente |
| F | `StreakHeatmap`/`LineChart` na Evolução substituindo o ASCII | Paridade de dado (mesmo `useStudentTrackingQuery`), ganho visual | Manter ASCII até F validado |
| G (fora do escopo visual, registrar como pendência) | Outbox para nutrição, image picker para fotos de progresso | — | — |

Critério de conclusão: `npm run typecheck` e `expo export` (Android/iOS) sem
erro a cada fase, nenhuma mudança na lógica de outbox/idempotência do treino
e do tracking (só camada visual), alvo de toque ≥48dp mantido em toda ação de
registro, zero ASCII como gráfico.
