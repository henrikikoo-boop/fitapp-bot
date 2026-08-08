# Refatoração de UI — Ascenda Coach (mobile)

**Status:** proposta de execução. Aplica os tokens de
[`design-system.md`](design-system.md) ao app `apps/mobile-coach`.

**Foco do produto:** o profissional revisando e ajustando entre atendimentos —
sessões curtas, decisões binárias (aprovar/rejeitar, responder/adiar), não
leitura longa. Cada tela deve responder "o que eu preciso decidir agora" em
menos de 3 segundos de leitura.

## 1. Estado atual (auditoria)

- Expo ~54, Expo Router ~6, React Native 0.81.5, React 19.1.0. Zero lib de
  UI (sem NativeWind, Tamagui, RN Paper). Zero lib de gráfico.
- Estilização 100% `StyleSheet.create` inline por tela, cores hex repetidas
  (`#17202A`, `#667085`, `#176B5B`, `#B42318`, `#D0D5DD`) em vez de importar
  `mobileTheme`.
- `packages/mobile-core/src/theme.ts` e `components.tsx` existem mas são
  embrionários: só cor+espaçamento, 3 componentes (`Screen`, `Card`,
  `PrimaryButton`), sem tipografia, radius ou dark mode tokenizados.
- 12 rotas (Expo Router), ~270 linhas de JSX total — app muito enxuto.
- **Sem tab bar** apesar da própria estrutura de telas (Home/Alunos/Inbox/
  Revisão/Mais) sugerir claramente uma — navegação hoje é só por botões
  dentro das telas.
- Emoji como iconografia de status/ação (🔔💬📋🔴🟠⚪🟢✈️📲).
- Loading/erro/empty reimplementados como `<Text>` solto, texto levemente
  diferente por tela.
- `review.tsx` foge do padrão de data-fetching das outras telas (usa
  `useState`/`useEffect` manual em vez dos hooks React Query já prontos em
  `packages/mobile-core/src/api/hooks.ts`).
- Sem `SafeAreaView`/`useSafeAreaInsets` nas telas, apesar da dependência já
  instalada — risco de colisão com notch/status bar.
- `invite/[code].tsx` é um placeholder reconhecido no próprio código
  (⛔ descontinuado — fim do modelo aluno × professor, 07/2026).
- Sem testes de UI.

## 2. Decisões de arquitetura

| Decisão | Escolha | Alternativa descartada e por quê |
|---|---|---|
| Estilização | `StyleSheet` + `mobileTheme` expandido (design-system.md §8) | NativeWind: adiciona um passo de build (Babel plugin) para um app que hoje não tem nenhuma dependência de estilo — ganho de velocidade não justifica a primeira dependência de tooling num app "leve por padrão" |
| Gráficos | `react-native-svg` + primitivos próprios (design-system.md §4) | `victory-native`: mais pesado, exige Skia/Reanimated como peer deps que hoje não estão instalados |
| Navegação | Bottom tabs via `expo-router`'s `Tabs`, 5 abas | Manter navegação por botão: a estrutura de tela já sugere isso e nunca foi implementado; é a lacuna mais visível do app hoje |
| Data fetching | Padronizar tudo em React Query (já usado em 6 das 7 telas) | Deixar `review.tsx` como está: inconsistência que qualquer dev nota ao abrir o arquivo |

## 3. Nova navegação — bottom tabs

```
┌──────────────────────────────────────────┐
│                                            │
│              (conteúdo da aba)            │
│                                            │
├──────────────────────────────────────────┤
│  🏠 Hoje   👥 Alunos   💬 Inbox •3  ✓ Revisão •3  ⋯ Mais │
└──────────────────────────────────────────┘
```

- 5 abas = as 5 telas que já existem hoje (`index`→Hoje, `students`→Alunos,
  `inbox`→Inbox, `review`→Revisão, `more`→Mais). Não é IA nova, é dar
  estrutura de navegação ao que a estrutura de arquivos já indicava.
  `students/[id]`, `conversation/[id]` e `invite/[code]` continuam como
  telas empurradas (`push`) por cima da tab ativa, não abas próprias.
  (⛔ `invite/[code]` ficou sem função — fim do modelo, 07/2026 — e deve
  sair do tab quando o redesign for tocado.)
- Badge de contagem (Inbox, Revisão) usa `color.status.critical`/`warning`
  conforme a urgência, não sempre vermelho.
- Ícones Lucide (`house`, `users`, `message-circle`, `circle-check-big`,
  `ellipsis`) substituindo o texto puro que existiria numa tab bar naive.

## 4. Wireframes por tela

### 4.1 Hoje (`(app)/index.tsx`)

```
┌──────────────────────────────────────────┐
│  Olá, {nome}                    🔔 3      │
├──────────────────────────────────────────┤
│ ┌ StatTile ┐ ┌ StatTile ┐                 │
│ │ Ativos 42│ │ Risco  5 │                 │
│ └──────────┘ └──────────┘                 │
│ ┌ StatTile ┐ ┌ StatTile ┐                 │
│ │ Revisar 3│ │ Msgs   7 │                 │
│ └──────────┘ └──────────┘                 │
├──────────────────────────────────────────┤
│ Fila de decisões                          │
│ ● João Silva — 8 dias sem check-in     →  │
│ ● Maria — plano de IA aguardando       →  │
│ ● 3 mensagens não respondidas          →  │
└──────────────────────────────────────────┘
```

Grade 2×2 de `StatTile` (toque leva direto pra aba relevante) + lista de
decisão reaproveitando `ListItem`, mesmo componente visual do dashboard web
(§4.1 de `ui-refactor-web.md`) — o coach reconhece a tela ao trocar de
dispositivo.

### 4.2 Alunos (`students.tsx`, `students/[id].tsx`)

```
┌──────────────────────────────────────────┐
│ 🔍 Buscar aluno                            │
├──────────────────────────────────────────┤
│ ● João Silva    🔴 Crítico   8d      →    │
│ ● Maria Costa   🟢 Em dia    1d      →    │
└──────────────────────────────────────────┘
```

Detalhe do aluno vira `SegmentedControl` (Resumo / Plano / Medidas) em vez
de scroll único — equivalente mobile das abas do web (§4.3), mesma
informação, controle nativo de toque em vez de tabs de desktop.

### 4.3 Inbox + conversa

Lista de conversas com `ListItem` (avatar iniciais, prévia da última
mensagem, badge de não lidas). Thread usa `MessageBubble` — mesmo componente
visual do inbox web, para o coach não reaprender ao trocar de tela.

### 4.4 Revisão — gesto de swipe

```
┌──────────────────────────────────────────┐
│ Revisão (3 pendentes)                     │
├──────────────────────────────────────────┤
│ ┌──────────────────────────────────────┐ │
│ │ João Silva — Dieta gerada por IA      │ │
│ │ proteína 120g→140g · refeições 4→5    │ │
│ │                                        │ │
│ │  ← arrastar p/ rejeitar   aprovar → │ │
│ └──────────────────────────────────────┘ │
│         (próximo card abaixo)             │
└──────────────────────────────────────────┘
```

Cards empilhados com swipe (rejeitar/aprovar) + botões explícitos como
fallback (swipe nunca é a única forma de completar uma ação — acessibilidade).
Haptic feedback leve (`expo-haptics`, dependência pequena) na confirmação.
Corrige também a inconsistência de data-fetching: passa a usar os hooks
React Query já existentes em vez do `useState` manual atual.

### 4.5 Mais

Lista de preferências (notificação, horário comercial, "modo aula") — troca
`Switch` nativo cru por um `ListItem` com trailing `Switch`, agrupado em
seções com `type.caption` como cabeçalho de grupo.

## 5. Componentes a expandir em `packages/mobile-core`

Compartilhado com `apps/mobile-student` — expandir uma vez, os dois apps
ganham:

| Componente | Novo/expandido | Nota |
|---|---|---|
| `Button` | expande `PrimaryButton` com variantes secondary/ghost/danger, tamanhos, loading | |
| `Input` | novo, substitui `TextInput` cru por tela | |
| `StatusPill` | novo, substitui emoji de risco | usa paleta de status |
| `StatTile` | novo | com/sem sparkline |
| `EmptyState`, `Skeleton` | novos | substituem `<Text>Carregando…</Text>` |
| `ListItem` | novo | aluno / conversa |
| `MessageBubble` | novo | thread de conversa |
| `Toast` | novo | substitui `<Text accessibilityRole="alert">` solto |
| `TabBar` | novo (via `expo-router` `Tabs` + ícones) | §3 |
| `SegmentedControl` | novo | detalhe do aluno |
| `Sparkline`, `LineChart`, `DivergingBar` | novos, `react-native-svg` | design-system.md §4 |

## 6. Fases de execução

| Fase | Entregável | Saída | Rollback |
|---|---|---|---|
| A | `packages/ui-tokens` consumido por `mobileTheme` (compartilhado com web e student) | `theme.ts` expandido, nenhuma tela muda ainda | Reverter import, manter `theme.ts` atual |
| B | Componentes da §5 em `packages/mobile-core/src/components.tsx` | Componentes renderizam com dado mockado num app de exemplo | Apagar componentes novos, nada depende deles ainda |
| C | Tab bar (`app/(app)/_layout.tsx` vira `Tabs`) + `SafeAreaView`/insets em todas as telas | Navegação por abas funciona, sem regressão das rotas `push` (`students/[id]`, `conversation/[id]`) | Reverter `_layout.tsx` para `Stack` |
| D | Migração tela a tela para os componentes novos, na ordem Hoje → Alunos → Inbox → Revisão → Mais | Zero cor hex hardcoded fora de `theme.ts`, zero `<Text>` solto como estado de loading/erro | Cada tela revertível independentemente |
| E | `review.tsx` migrado para React Query + swipe gesture + haptics | Paridade funcional, sem regressão de aprovar/rejeitar | Manter `useState` atual até E validado |
| F | ~~`invite/[code].tsx` conectado ao fluxo real de identidade~~ → **Cancelado 07/2026** (fim do modelo aluno × professor); tela pode ser excluída no redesign | — | Sem risco: placeholder sem uso |

Critério de conclusão: `npm run typecheck` e `expo export` (Android/iOS) sem
erro a cada fase, paridade de acessibilidade (`accessibilityRole`/`Label`)
mantida ou melhorada, zero emoji como indicador funcional.
