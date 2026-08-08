# Refatoração de UI — Painel do Coach (web)

**Status:** proposta de execução. Aplica os tokens de
[`design-system.md`](design-system.md) ao painel Next.js em `apps/web`.

**Foco do produto:** uso diário do profissional — decisões e ajustes rápidos
(quem revisar, quem está sumido, o que aprovar), não uma vitrine. Densidade de
informação e velocidade de ação vêm antes de estética parada.

## 1. Estado atual (auditoria)

- Next.js 16.3.0, App Router, React 19.2.8, **100% client component** — todo
  `page.tsx` começa com `'use client'` e busca dado via `useEffect`, sem
  Server Components de dado, sem `loading.tsx`/`error.tsx`.
- Estilização: CSS global único ([`app/globals.css`](../apps/web/app/globals.css),
  296 linhas), sem Tailwind/CSS-in-JS. Já tem tokens de cor via custom
  properties e dark mode automático (`prefers-color-scheme`) — base
  aproveitável, não descartar.
- 98 ocorrências de `style={{...}}` inline em 16 de 21 arquivos — maior
  concentração em [`app/alunos/[id]/page.tsx`](../apps/web/app/alunos/[id]/page.tsx)
  (31 ocorrências).
- 5 componentes em `components/`: `Shell`, `PlanEditor`, `ProgressReport`,
  `WeightChart` (SVG à mão), `CommercialBillingPanel`. Nenhuma lib de
  componentes (sem shadcn/Radix/MUI).
- `StatCard`/`Stat` reimplementados de forma idêntica em 3 páginas —
  nenhuma pasta de primitivos.
- Zero lib de gráfico; único gráfico do app é `WeightChart.tsx`, SVG manual.
- Ícones são emojis literais no JSX (`✅❌😴✨🎉👋`).
- Navegação: sidebar fixa hardcoded em `Shell.tsx` (7 itens, texto puro),
  1 breakpoint responsivo (760px), sem command palette, sem busca global.
- Guarda de sessão 100% client-side dentro do `Shell` — sem middleware Next,
  gera flash de layout vazio a cada navegação até a sessão confirmar.
- `PlanEditor` edita o conteúdo do plano como JSON cru em `<textarea>`.
- Sem Storybook, sem teste visual/snapshot.
- 21 arquivos, ~2.133 linhas, 12 rotas — app pequeno o suficiente para
  redesenhar por completo sem faseamento por múltiplos trimestres.

## 2. Decisões de arquitetura

| Decisão | Escolha | Alternativa descartada e por quê |
|---|---|---|
| CSS | Evoluir o sistema de custom properties atual (`design-system.md` §8) | Migrar para Tailwind: reescreveria as 21 páginas de uma vez num app em produção, sem ganho de bundle relevante para este volume de CSS (296 linhas hoje) |
| Componentes | Primitivos próprios em `apps/web/components/ui/` | shadcn/ui: adiciona Radix (~15 componentes de dependência) para um app de 21 arquivos; primitivos próprios ficam mais leves e já seguem o padrão do repo |
| Gráficos | SVG próprio, formalizado como 4–6 componentes (`design-system.md` §4) | `recharts`: 90kb+ gzip e identidade visual genérica que teria que ser sobrescrita de qualquer forma |
| Ícones | `lucide-react` | manter emoji: inconsistente entre SO, não estilizável, não confiável como único indicador de status |
| Data fetching | Manter client-side com `useEffect`, mas padronizar hook `useApiResource` (loading/error/data) | Migrar para Server Components: exigiria repensar autenticação (hoje 100% client, via Supabase browser client) — fora de escopo de um redesign visual; registrar como possível Fase 2 |
| Sessão/guarda de rota | Middleware Next.js (`middleware.ts`) redirecionando não-autenticado antes de renderizar | Manter guarda só no `Shell`: mantém o flash de layout vazio que já incomoda hoje |

## 3. Nova arquitetura de informação

Mantém as 8 seções autenticadas atuais (não há necessidade de inventar IA
nova — o problema é visual/estrutural, não de navegação), com dois reforços:

1. **Topbar nova**, acima do conteúdo, presente em toda tela autenticada:
   busca global (⌘K abre `CommandPalette` — buscar aluno por nome, pular para
   Revisão/Inbox/Agenda), sino de notificação (contagem de revisões
   pendentes + mensagens não lidas, já calculada hoje em `page.tsx`), menu do
   coach (perfil, tema claro/escuro, sair).
2. **Sidebar** vira colapsável (ícone + label → só ícone), usa `lucide-react`
   em vez de texto puro, mantém `aria-current="page"` já implementado.

```
┌─ Sidebar ─┐┌──────────────── Topbar: busca · sino · avatar ────────────────┐
│ Ascenda   ││                                                                │
│ ◆ Visão   ││  Conteúdo da rota                                             │
│ ◇ Alunos  ││                                                                │
│ ◇ Revisão ││                                                                │
│ ◇ Inbox   ││                                                                │
│ ◇ Agenda  ││                                                                │
│ ◇ Relatór ││                                                                │
│ ◇ Financ. ││                                                                │
└───────────┘└────────────────────────────────────────────────────────────────┘
```

## 4. Wireframes por rota

### 4.1 `/` — Visão geral (dashboard)

Tela mais visitada — é onde o coach decide o que fazer primeiro no dia.
Prioridade #1 do redesign.

```
┌────────────────────────────────────────────────────────────────┐
│ Olá, {nome} · terça-feira                                       │
├────────────────────────────────────────────────────────────────┤
│ ┌ StatTile ┐ ┌ StatTile ┐ ┌ StatTile ┐ ┌ StatTile ┐             │
│ │ Ativos   │ │ Em risco │ │ Revisões │ │ Mensagens│             │
│ │   42     │ │    5 ▲   │ │    3     │ │    7     │             │
│ │ ╱╲╱‾╲╱  │ │ (sparkline)│ │          │ │          │             │
│ └──────────┘ └──────────┘ └──────────┘ └──────────┘             │
├────────────────────────────────────────────────────────────────┤
│ Fila de decisões                              [ver tudo →]      │
│ ┌────────────────────────────────────────────────────────────┐ │
│ │ 🔴 João Silva — 8 dias sem check-in         [Ver aluno]    │ │
│ │ 🟠 Maria Costa — plano de IA aguardando      [Revisar]     │ │
│ │ 💬 3 mensagens não respondidas               [Abrir inbox] │ │
│ └────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────┘
```

- Cada `StatTile` usa `Sparkline` (7–14 dias) quando fizer sentido (ativos,
  em risco) — não em contadores sem série histórica (revisões, mensagens).
  Ícones de status (não emoji) na fila de decisões, conforme §1.3 do design
  system.
- Estado vazio ("fila de decisões" zerada): ilustração leve + "Nenhuma
  pendência — bom trabalho", não card vazio sem texto.

### 4.2 `/alunos` — Lista

> ⛔ O botão "[+ Gerar convite]" desta tela foi removido (fim do modelo
> aluno × professor, 07/2026 — ver `docs/operacional/PLANO_ACAO_BOT_2026-08.md`).

```
┌────────────────────────────────────────────────────────────────┐
│ Alunos                                                          │
│ ┌ busca ──────────┐ [Perfil ▾] [Status ▾] [Sem check-in ▾]      │
├────────────────────────────────────────────────────────────────┤
│ ● João Silva      com professor   🔴 Crítico    8d    →        │
│ ● Maria Costa     com IA          🟢 Em dia      1d    →        │
│ ● Ana Souza       básico          🟠 Atenção     4d    →        │
└────────────────────────────────────────────────────────────────┘
```

Substitui tabela HTML por `ListItem` (avatar iniciais + nome + badges +
chevron), com filtros reais (perfil, status de risco, dias sem check-in) no
lugar da busca-só-por-nome atual. Badge de status usa `StatusPill` — cor +
ícone + rótulo, nunca só a cor.

### 4.3 `/alunos/[id]` — Ficha do aluno

Hoje é uma página vertical única com 31 `style={{}}` inline. Vira abas —
reduz rolagem, isola o que o coach quer ver primeiro (visão geral e plano) do
que consulta ocasionalmente (anamnese, histórico completo):

```
┌────────────────────────────────────────────────────────────────┐
│ ← João Silva                              🔴 Crítico  [⋯ menu]  │
│ [Resumo] [Plano] [Medidas] [Histórico] [Anamnese]                │
├────────────────────────────────────────────────────────────────┤
│  aba "Resumo" ativa:                                             │
│  ┌ LineChart peso 90d ─────────┐  ┌ Composição corporal ──────┐ │
│  │                             │  │  gordura 22% ████░░░░      │ │
│  │       (linha verde marca)   │  │  magra   78% ░░░░████      │ │
│  └─────────────────────────────┘  └────────────────────────────┘ │
│  ┌ Leitura de progresso (IA) ─────────────────────────────────┐ │
│  │ "Aderência estável, peso em queda consistente..."           │ │
│  └───────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────┘
```

Aba **Plano** reúne os cards de dieta/treino ativos hoje espalhados na
página + o `PlanEditor`. Aba **Medidas** reúne a tabela de medidas/dobras
cutâneas (hoje muito densa, ganha visão de tabela + `DivergingBar` de delta
por medida). Aba **Histórico** é a tabela de check-ins recentes.

### 4.4 `/revisao` — Fila de revisão de IA

```
┌────────────────────────────────────────────────────────────────┐
│ Revisão de planos (3 pendentes)                                  │
├────────────────────────────────────────────────────────────────┤
│ ┌ João Silva — Dieta gerada por IA ───────────────────────────┐ │
│ │ diff: proteína 120g→140g · refeições 4→5                     │ │
│ │ [Descartar]           [Editar]           [Aprovar e publicar]│ │
│ └───────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────┘
```

Mantém o diff textual já existente, mas com atalhos de teclado (`a` aprovar,
`r` rejeitar, `e` editar, `j`/`k` navegar) — é literalmente a tela de "ajuste
do dia a dia" citada como foco do produto; velocidade de teclado importa mais
que estética aqui.

### 4.5 `/inbox` + conversa

Layout de 2 painéis (lista + thread), reaproveitando `ListItem` e um
`MessageBubble` novo — mesmo padrão visual que o Inbox do Ascenda Coach
mobile, para o coach não reaprender a UI ao trocar de tela para celular.

### 4.6 `/agenda`, `/relatorios`, `/financeiro`

- **Agenda:** mantém lista + formulário (baixo volume, não justifica um
  calendário visual completo nesta v1); troca tabela HTML por `ListItem` com
  ação de cancelar inline.
- **Relatórios:** tela mais carregada de gráfico do painel —
  `LineChart` de peso/aderência por aluno, `BarChart` de aderência agregada
  por semana. Every gráfico com link "ver como tabela" (dado usado para
  decisão comercial/clínica, precisa de verificação sem depender do SVG).
- **Financeiro:** `StatTile` (MRR, churn, cobranças falhadas) + `LineChart`
  de receita + tabela de ledger existente, sem mudança de fluxo.

### 4.7 `PlanEditor`

Mantém o editor de JSON cru **nesta fase** — virar formulário estruturado
(refeições/exercícios como campos, não texto) é redesign de produto, não só
visual, e tem escopo próprio. Registrado como Fase F (§6) para não travar o
resto do redesign nele.

## 5. Componentes a construir (`apps/web/components/ui/`)

| Componente | Substitui |
|---|---|
| `Button` | `.btn`/`.btn-primary` sem variantes |
| `Input`, `Select`, `Textarea` | inputs nativos sem wrapper |
| `StatusPill` | emoji de risco, `.badge-*` |
| `StatTile` | `StatCard`/`Stat` duplicados em 3 páginas |
| `EmptyState` | `.empty` (texto simples) |
| `Skeleton` | `<div className="empty">Carregando…</div>` |
| `Toast`/`InlineAlert` | `.alert-*` inline no fluxo |
| `Avatar` | inexistente (iniciais do nome) |
| `Tabs` | inexistente (usado na ficha do aluno, §4.3) |
| `ListItem` | tabelas HTML |
| `Dialog` | inexistente (`PlanEditor` hoje é card inline) |
| `CommandPalette` | inexistente |
| `Sparkline`, `LineChart`, `BarChart`, `DivergingBar` | `WeightChart.tsx` (formalizado, não descartado) |

## 6. Fases de execução

Segue o padrão de fases com critério de saída e rollback já usado em
[`docs/refactor.md`](refactor.md) — cada fase é um branch próprio.

| Fase | Entregável | Saída | Rollback |
|---|---|---|---|
| A | `packages/ui-tokens` + `tokens.css` gerado, substituindo os custom properties hardcoded de `globals.css` | Build passa, nenhuma tela muda visualmente ainda | Reverter import do `tokens.css`, manter `globals.css` antigo |
| B | Primitivos da §5, Storybook-like página `/dev/components` (opcional, sem infra nova) para revisão visual | Primitivos renderizam com dado mockado | Apagar `components/ui/`, nada mais depende deles ainda |
| C | `Shell` novo (topbar + sidebar colapsável + `CommandPalette`) + `middleware.ts` de sessão | Navegação e guarda de rota funcionam em todas as páginas existentes, sem regressão de fluxo | Reverter para `Shell.tsx` atual, remover `middleware.ts` |
| D | Migração página a página: `/` → `/alunos` → `/alunos/[id]` → `/revisao` → `/inbox` → `/agenda` → `/relatorios` → `/financeiro` | Cada página usa só componentes de `components/ui/`, zero `style={{}}` inline remanescente | Cada página é revertível independentemente (import antigo do componente) |
| E | Gráficos: `Sparkline`/`LineChart`/`BarChart`/`DivergingBar` substituindo `WeightChart.tsx` e as barras de composição corporal | Paridade visual + tooltip + tabela alternativa | `WeightChart.tsx` fica até E ser validado |
| F (opcional, escopo próprio) | `PlanEditor` estruturado (sai do JSON cru) | Formulário por tipo de plano, sem regressão de dado salvo | Reverter para textarea JSON |

Critério de conclusão do redesign web: `npm run typecheck`, `npm run build`
e `npm test` continuam em exit 0 a cada fase (mesma disciplina de
[`docs/refactor.md`](refactor.md) §16), zero `style={{}}` inline fora de
casos justificados (animação calculada em runtime), zero emoji como
indicador funcional.
