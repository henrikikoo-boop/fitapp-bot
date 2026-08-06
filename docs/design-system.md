# Design system Ascenda

**Status:** proposta para redesign completo do painel web, do Ascenda Coach e
do Ascenda (aluno).

**Objetivo:** um único vocabulário visual — cor, tipografia, espaçamento,
componentes e gráficos — consumido pelos três front-ends, com implementação
nativa em cada plataforma (sem UI compartilhada entre React e React Native,
conforme já decidido em [`docs/refactor.md`](refactor.md:157)). Este documento
é a fonte da verdade; [`ui-refactor-web.md`](ui-refactor-web.md),
[`ui-refactor-coach.md`](ui-refactor-coach.md) e
[`ui-refactor-aluno.md`](ui-refactor-aluno.md) aplicam esses tokens a cada app.

## 0. Princípios

1. **Leve por padrão.** Zero fonte customizada carregada, zero lib de gráfico
   pesada, zero lib de ícones que não seja tree-shakeable. Cada dependência
   nova precisa justificar seu custo de bundle/startup.
2. **Rápido de usar, não bonito parado.** O painel do coach existe para
   decisões e ajustes do dia a dia — prioriza densidade de informação, atalhos
   de teclado e listas de ação sobre ilustração. O app do aluno existe para
   registrar rápido — prioriza toques grandes, poucos passos e feedback
   imediato sobre formulários longos.
3. **Um estado nunca é "carregando...".** Todo dado assíncrono tem 4 estados
   desenhados: loading (skeleton, não texto), vazio, erro (com ação de retry)
   e conteúdo. Nenhuma tela nova pode ter só o caminho feliz.
4. **Cor tem função, não decoração.** Cor categórica identifica série, cor
   sequencial mede magnitude, cor de status comunica risco — nunca as três
   junto na mesma paleta. Ver seção 3.
5. **cores calculadas, não escolhidas no olho.** Toda paleta nova (ou alterada)
   passa pelo validador antes de ir ao ar — ver seção 3.5.
6. **Consistência de marca sem acoplamento de código.** Web, Coach e Aluno
   implementam os mesmos tokens em `packages/ui-tokens` (novo) e
   `packages/mobile-core/src/theme.ts` (expandido), mas cada um desenha seus
   próprios componentes na sua própria stack.

## 1. Cor

### 1.1 Marca

A cor de marca hoje diverge entre apps (`#2f6f4f`/`#6fc496` no web,
`#176B5B` no mobile). Este redesign unifica em um único verde, testado para
contraste nas duas superfícies:

| Token | Light | Dark | Uso |
|---|---|---|---|
| `color.brand.primary` | `#0F7A5C` | `#5FD9AA` | Botão primário, links, ícone ativo, foco |
| `color.brand.primaryPressed` | `#0B5C45` | `#7FE6BE` | Estado pressed/hover do primário |
| `color.brand.onPrimary` | `#FFFFFF` | `#0B1512` | Texto/ícone sobre fundo primário |
| `color.brand.primaryWeak` | `#E5F4EE` | `#0F2A22` | Fundo sutil (chip selecionado, highlight) |

Contraste validado: `#0F7A5C` sobre branco = 5.3:1 (AA texto normal);
`#5FD9AA` sobre `#1A1A19` = 9.95:1. Ambos superam o piso de 3:1 para
componentes gráficos (WCAG 1.4.11) com folga — podem ser usados em texto de
corpo, não só em ícones/bordas.

### 1.2 Neutros (superfícies e texto)

| Token | Light | Dark |
|---|---|---|
| `color.bg.page` | `#F7F8FA` | `#101214` |
| `color.bg.surface` | `#FFFFFF` | `#17191C` |
| `color.bg.surfaceRaised` | `#FFFFFF` + sombra `sm` | `#1E2124` |
| `color.border.default` | `#D8DCE1` | `#2C2F33` |
| `color.border.subtle` | `#E7EAED` | `#24272B` |
| `color.text.primary` | `#14181C` | `#F2F4F5` |
| `color.text.secondary` | `#55606B` | `#A8B0B8` |
| `color.text.muted` | `#8A929B` | `#7A828B` |

`color.bg.page` claro reaproveita o `#F7F8FA` que já existe em
`packages/mobile-core/src/theme.ts` — sem mudança para quem já o usa.

### 1.3 Status (fixo — nunca reciclado para série de gráfico)

Substitui os emojis de risco (🔴🟠⚪🟢) usados hoje em `apps/web/app/alunos/page.tsx`
e nas listas de aluno dos dois apps mobile. **Cor nunca sozinha** — sempre com
ícone (Lucide) + rótulo de texto.

| Token | Hex | Ícone Lucide | Significado no produto |
|---|---|---|---|
| `color.status.good` | `#0CA30C` | `circle-check` | Em dia — check-in recente, aderência alta |
| `color.status.neutral` | `color.text.muted` | `circle-dashed` | Sem dado suficiente ainda (aluno novo) |
| `color.status.warning` | `#FAB219` | `triangle-alert` | Atenção — 3–6 dias sem check-in |
| `color.status.critical` | `#D03B3B` | `circle-alert` | Sumido/crítico — 7+ dias, ou alerta clínico |

`warning` e `serious` (não usado nesta v1) ficam abaixo de 3:1 em fundo claro
por design do método de cor — por isso o rótulo de texto ao lado do ícone é
obrigatório, nunca opcional "quando couber".

### 1.4 Categórica (2+ séries num mesmo gráfico)

Ordem fixa, **nunca reordenar por conta própria** — a ordem é o mecanismo de
segurança para daltonismo, validada com `validate_palette.js` do skill de
dataviz (worst-case ΔE 16.3 protan/deutan, 5.8 tritan; todas dentro do piso).

| Slot | Hue | Light | Dark | Uso típico |
|---|---|---|---|---|
| 1 | azul | `#2A78D6` | `#3987E5` | Série de comparação principal |
| 2 | laranja | `#EB6834` | `#D95926` | Segunda série |
| 3 | violeta | `#6D5DD3` | `#8579E0` | Terceira série |
| 4 | magenta | `#E87BA4` | `#D55181` | Quarta série (rotular sempre — contraste 2.6:1 claro) |
| 5 | amarelo | `#EDA100` | `#C98500` | Quinta série (rotular sempre — contraste 2.1:1 claro) |
| 6 | verde-mata | `#1F9254` | `#199E70` | Sexta série — **não é a cor de marca**, evitar em gráfico de 1 série só |
| 7 | ciano | `#1996B0` | `#33ADBF` | Sétima série |
| 8 | vermelho | `#E34948` | `#E66767` | Oitava série |

Acima de 3 séries simultâneas num gráfico tipo scatter/bolha/heatmap
(contexto "all-pairs"), usar só os slots 1–3, dobrar o resto em "Outros" ou
usar small multiples — igual à regra do skill de dataviz.

Séries de **1 gráfico só** (ex.: linha de peso de 1 aluno) não precisam da
paleta categórica — usam `color.brand.primary` direto, já que não há par
adjacente para confundir.

### 1.5 Sequencial (magnitude — heatmap de streak, intensidade de aderência)

Rampa de um hue só, do verde de marca, clara→escura. Uso principal: o
calendário de sequência de check-in do aluno (seção 4.4).

| Passo | Light | Passo | Dark |
|---|---|---|---|
| 100 (quase zero) | `#E3F5EC` | 100 | `#12241D` |
| 200 | `#B9E5D2` | 200 | `#173C2E` |
| 300 | `#7FCBAF` | 300 | `#1E5940` |
| 400 | `#3AA37D` | 400 | `#2B8A63` |
| 500 (máximo) | `#0F7A5C` | 500 | `#5FD9AA` |

> Esta rampa de 5 passos é suficiente para o protótipo (seção 6) e para o
> heatmap de streak. Antes de generalizar para outros usos (ex.: choropleth,
> rampa de 8+ passos), gerar os passos intermediários e rodar
> `validate_palette.js --mode light`/`--mode dark` de novo — não estender por
> interpolação visual sem validar.

### 1.6 Divergente (delta vs. meta — peso acima/abaixo do alvo, variação de medida)

Azul↔vermelho, ponto neutro cinza — os mesmos polos do skill de dataviz
(`references/palette.md`), já neutros o suficiente para não conflitar com a
marca:

| Polo | Light | Dark |
|---|---|---|
| Abaixo da meta (frio) | `#2A78D6` | `#3987E5` |
| Neutro | `#F0EFEC` | `#383835` |
| Acima da meta (quente) | `#E34948` | `#E66767` |

### 1.7 Dark mode

Hoje só o painel web tem dark mode, e só via `prefers-color-scheme` (sem
alternância manual). Nesta v1:

- Os três apps seguem o tema do sistema operacional por padrão.
- O painel web ganha um toggle manual persistido (`localStorage`), porque é a
  ferramenta de trabalho diário do coach e o SO nem sempre reflete a
  preferência de quem alterna entre telas/ambientes.
- Os apps mobile **não** ganham toggle manual nesta v1 — `Appearance` do RN já
  resolve, e um seletor extra custa uma tela sem ganho claro no fluxo de
  registro rápido.

## 2. Tipografia

Sem fonte customizada em nenhum dos três apps — mantém `system-ui` no web
(zero custo de download, já é o que existe) e a fonte nativa da plataforma no
mobile (San Francisco/Roboto, sem `expo-font`). Números que precisam alinhar
em coluna (tabelas, séries de treino) usam `font-variant-numeric:
tabular-nums` no web e uma fonte monoespaçada apenas nesse contexto no mobile.

| Token | Tamanho / altura | Peso | Uso |
|---|---|---|---|
| `type.display` | 32/40 | 700 | Número hero (stat tile grande, valor de KPI) |
| `type.h1` | 24/32 | 700 | Título de página |
| `type.h2` | 20/28 | 600 | Título de seção/card |
| `type.h3` | 17/24 | 600 | Subtítulo, título de linha de lista |
| `type.body` | 15/22 | 400 | Texto padrão |
| `type.bodyStrong` | 15/22 | 600 | Texto padrão com ênfase |
| `type.caption` | 13/18 | 500 | Metadados, timestamps, legendas de gráfico |
| `type.micro` | 11/14 | 600, uppercase, tracking 0.04em | Badge, rótulo de eixo |

Escala compartilhada entre web (rem, base 15px) e mobile (dp) — mesma razão
entre os passos, então um componente "parece a mesma família" nas três telas
mesmo sem código compartilhado.

## 3. Espaçamento, raio, elevação, movimento

### 3.1 Espaçamento (grid de 4px)

Estende (não substitui) `mobileTheme.spacing` atual:

| Token | px | Equivalente atual |
|---|---|---|
| `space.xs` | 4 | novo |
| `space.sm` | 8 | `sm` |
| `space.md` | 16 | `md` |
| `space.lg` | 24 | `lg` |
| `space.xl` | 32 | `xl` |
| `space.2xl` | 48 | novo |
| `space.3xl` | 64 | novo |

### 3.2 Raio

| Token | px | Uso |
|---|---|---|
| `radius.sm` | 8 | Badge, chip, input pequeno |
| `radius.md` | 12 | Botão, input, item de lista |
| `radius.lg` | 16 | Card (igual ao `Card` atual do mobile-core) |
| `radius.xl` | 24 | Sheet/modal, imagem de destaque |
| `radius.full` | 999 | Avatar, pill de status, FAB |

### 3.3 Elevação

Dois níveis só — o app é uma ferramenta de dados, não precisa de
glassmorphism ou sombras dramáticas:

| Token | Web (`box-shadow`) | Uso |
|---|---|---|
| `elevation.sm` | `0 1px 2px rgba(11,11,11,.06), 0 1px 1px rgba(11,11,11,.04)` | Card em repouso |
| `elevation.md` | `0 4px 12px rgba(11,11,11,.10), 0 2px 4px rgba(11,11,11,.06)` | Menu, popover, modal, sheet |

No mobile, `elevation.sm`/`md` mapeiam para `elevation`/`shadow*` do RN com os
mesmos offsets relativos.

### 3.4 Movimento

Leve e funcional — nunca decorativo:

| Token | Duração | Easing | Uso |
|---|---|---|---|
| `motion.fast` | 120ms | ease-out | Pressed state, toggle |
| `motion.base` | 180ms | ease-out | Troca de tab, hover |
| `motion.entrance` | 220ms | ease-out | Sheet/modal/drawer abrindo |

Respeitar `prefers-reduced-motion` no web e `AccessibilityInfo.isReduceMotionEnabled`
no mobile — nesses casos, cortar para opacidade sem deslocamento.

### 3.5 Processo de validação de cor

Antes de shipar qualquer paleta nova ou alterada:

```bash
cd <repo>/dataviz-skill  # ou onde o skill estiver disponível no ambiente de build
node scripts/validate_palette.js "<hex,hex,…>" --mode light
node scripts/validate_palette.js "<hex,hex,…>" --mode dark
```

Um `FAIL` bloqueia o merge. Um `WARN` de contraste obriga rótulo visível ou
view em tabela — não é opcional "se sobrar tempo". Este processo vale tanto
para os tokens deste documento (já validados, ver seção 1) quanto para
qualquer paleta nova que um dev precise introduzir depois.

## 4. Gráficos — linguagem visual compartilhada

Sem lib de gráfico em nenhum dos três apps hoje — nem `recharts`, nem
`victory-native`, nada. Em vez de importar uma lib pesada, este redesign
formaliza o que o web já fez de forma ad-hoc em
[`WeightChart.tsx`](../apps/web/components/WeightChart.tsx) (SVG desenhado à
mão): um conjunto pequeno de primitivos SVG, com a mesma especificação visual
implementada separadamente em React (`apps/web`) e React Native
(`react-native-svg`, única dependência nova necessária nos apps mobile).

**Por que não uma lib pronta:** `recharts`/`victory-native` resolvem
interação e eixo automático, mas custam 30–90kb gzip cada e trazem uma
identidade visual genérica que teria que ser sobrescrita de qualquer forma
para parecer "Ascenda". Como os gráficos daqui são poucos e conhecidos
(linha de tendência, barra, anel de progresso, heatmap de streak), o custo de
manter 4 componentes SVG próprios é menor que o custo de bundle + de
customização de uma lib genérica.

### 4.1 Especificação de traço (todas as plataformas)

- Linha: 2px, cantos arredondados nas pontas de dado (4px), sem preenchimento
  de área a menos que seja a única série (nesse caso, gradiente do
  `color.brand.primary` a 16%→0% opacidade).
  ,
- Marcador de ponto: ≥8px de diâmetro, só no ponto mais recente e no hover —
  não em cada ponto.
- Barra: gap de 2px entre barras adjacentes e entre segmentos empilhados;
  cantos arredondados de 4px no topo.
- Grid/eixo: `color.border.subtle`, nunca mais escuro que isso — o dado é a
  hierarquia visual, não a grade.
- Legenda: presente sempre que houver 2+ séries; ausente para série única (o
  título do card já nomeia a série). Rótulo direto no traço só até 4 séries.
- Tabela alternativa: todo gráfico tem um link "ver como tabela" — obrigatório
  no relatório de aderência do web (dado sensível a auditoria) e recomendado
  nos demais.

### 4.2 Componentes de gráfico (nome compartilhado, implementação por app)

| Componente | Uso | Onde aparece |
|---|---|---|
| `Sparkline` | Tendência mínima dentro de um `StatTile` (sem eixo, sem legenda) | Dashboard web, Hoje do coach |
| `LineChart` | Série temporal com eixo, hover/tooltip, 1–3 séries | Peso do aluno, relatório de aderência |
| `BarChart` | Comparação categórica (ex.: check-ins por semana) | Relatórios web |
| `RadialProgress` (anel) | Progresso de meta única (água do dia, adesão da semana) | Hoje do aluno |
| `StreakHeatmap` | Grade estilo GitHub — 1 célula por dia, cor = `sequencial` da seção 1.5 | Evolução do aluno |
| `DivergingBar` | Delta de medida vs. período anterior (cintura −2cm, peso +0.4kg) | Ficha do aluno (web e coach) |

### 4.3 Interação

- Web: crosshair + tooltip on hover em `LineChart`/`BarChart`; alvo de hover
  maior que a marca (a área de detecção, não o traço, responde ao mouse).
- Mobile: tooltip on press-and-hold, não on-tap simples (tap simples não deve
  disparar nada num gráfico dentro de uma tela de rolagem).
- Nenhum gráfico bloqueia a tela com spinner — usa skeleton no formato do
  gráfico final (barras/linha cinza pulsando), para não saltar o layout
  quando o dado chega.

### 4.4 Exemplo aplicado — heatmap de streak (aluno)

O check-in de hoje (`app/(app)/progress.tsx`) desenha tendência de peso como
texto repetido (`▰▰▰▰▱`). Isso deixa de existir: o Evolução do aluno passa a
abrir com um `StreakHeatmap` de 12 semanas (like GitHub) usando a rampa
sequencial da seção 1.5 — 1 célula = 1 dia, intensidade = número de ações
registradas (treino + refeição + água), com um `LineChart` de peso logo
abaixo. Ver protótipo visual na seção 6.

## 5. Iconografia

Emoji como ícone de estado (🔴🟠⚪🟢✅❌😴✨🎉👋🔔💬📋✈️📲) aparece nas três
bases hoje — inconsistente entre SO/fonte e não confiável para status
(mistura decoração com significado). Substituir por
**[Lucide](https://lucide.dev)**: SVG, tree-shakeable, ~1–2kb por ícone,
mesma família nas 3 plataformas.

| Pacote | Onde |
|---|---|
| `lucide-react` | `apps/web` |
| `lucide-react-native` (+ `react-native-svg`, dependência que ele já exige) | `apps/mobile-coach`, `apps/mobile-student` |

Tamanhos: 16px (inline com texto/badge), 20px (padrão em botão/lista), 24px
(header, tab bar). Espessura de traço 1.75–2px. Ícone de status sempre
acompanhado de rótulo de texto (seção 1.3) — nunca sozinho como único
indicador.

## 6. Componentes core (inventário, nome único entre as 3 apps)

Implementação nativa por plataforma; mesma responsabilidade e nome de
componente para reduzir carga cognitiva ao alternar entre codebases.

| Componente | Variantes | Web hoje | Mobile hoje |
|---|---|---|---|
| `Button` | primary / secondary / ghost / danger · sm/md/lg · loading · com ícone | `.btn`/`.btn-primary` (CSS) | `PrimaryButton` único, sem variantes |
| `Input` / `Textarea` / `Select` | default / error / disabled, com label e helper text | inputs nativos sem wrapper | `TextInput` cru por tela |
| `Badge` / `StatusPill` | usa paleta de status (1.3) | `.badge-ok/warn/danger` (CSS) | inexistente |
| `Card` | default / interactive / highlighted | `.card` (CSS) | `Card` (mobile-core) |
| `StatTile` | com/sem sparkline, com/sem delta | reimplementado 3x (`StatCard`/`Stat`) | inexistente (números soltos) |
| `EmptyState` | ícone + título + descrição + CTA opcional | `.empty` (texto simples) | texto simples |
| `Skeleton` | linha, card, gráfico | inexistente | inexistente |
| `Toast` / `InlineAlert` | info/success/warning/error | `.alert-*` (CSS, inline no fluxo) | `Text accessibilityRole="alert"` solto |
| `Avatar` | com fallback de iniciais | inexistente | inexistente |
| `Tabs` / `SegmentedControl` | — | inexistente (rota por página) | inexistente |
| `ListItem` | aluno / conversa / exercício | tabela HTML | `View` inline por tela |
| `BottomSheet` (mobile) / `Dialog` (web) | — | inexistente (formulário inline) | inexistente |
| `TabBar` (mobile) | 4–5 itens, badge de contagem | n/a | inexistente (telas soltas) |
| `CommandPalette` (web) | ⌘K, busca de aluno/ação | inexistente | n/a |

Este inventário é o backlog de implementação de `packages/ui-tokens` +
componentes locais de cada app — detalhado por fase em cada
`ui-refactor-*.md`.

## 7. Acessibilidade

- Contraste mínimo AA (4.5:1 texto normal, 3:1 texto grande/ícone/gráfico) —
  os tokens da seção 1 já vêm calculados para isso; qualquer combinação nova
  de cor+fundo deve ser conferida antes de usar.
- Alvo de toque: 44×44 (ponteiro/web), 48×48dp (mobile) — o app do aluno já
  usa 64dp nos inputs de série de treino; manter esse padrão como piso para
  qualquer ação de registro rápido, não só treino.
- Nunca cor sozinha como portador de significado — status, delta e séries
  categóricas sempre com ícone/rótulo/posição além da cor.
- `accessibilityRole`/`accessibilityLabel` (mobile) e atributos ARIA
  equivalentes (web) em todo componente interativo novo — o app coach mobile
  já faz isso parcialmente; formalizar como requisito de PR, não boa prática
  opcional.
- Reduced motion respeitado (seção 3.4).

## 8. Infraestrutura de tokens

Criar `packages/ui-tokens` — já previsto em
[`docs/refactor.md`](refactor.md:154) mas nunca implementado. Estrutura
mínima:

```
packages/ui-tokens/
  src/
    color.ts       # tokens da seção 1, com light/dark como par
    typography.ts  # escala da seção 2
    spacing.ts      # seção 3.1
    radius.ts        # seção 3.2
    elevation.ts     # seção 3.3
    motion.ts        # seção 3.4
    index.ts
```

- **Web:** um script pequeno (`scripts/tokens-to-css.mjs`, sem Style
  Dictionary — não se justifica para este volume de tokens) gera
  `apps/web/app/tokens.css` a partir de `packages/ui-tokens` no build. Mantém
  o padrão atual de CSS custom properties (já funciona, já tem dark mode via
  media query) em vez de migrar para Tailwind — menor superfície de migração
  num app em produção, ver decisão registrada em
  [`ui-refactor-web.md`](ui-refactor-web.md).
- **Mobile:** `packages/mobile-core/src/theme.ts` importa de
  `packages/ui-tokens` em vez de hardcodar os 8 valores atuais; ganha
  `typography`, `radius`, `elevation`, `motion` como novas chaves do mesmo
  objeto `mobileTheme`.

Nenhum app importa cor/espaçamento fora de `ui-tokens`/`mobileTheme` depois da
migração — é o critério de saída da Fase A em cada doc de refactor.
