> Apêndice E do [Plano de Ação do Bot 2026-08](../PLANO_ACAO_BOT_2026-08.md). Aplicado pela [Fase 12](fases/fase-12-mini-app.md) nos wireframes em [wireframes/](wireframes/).

# Apêndice E — Design System: Cadia · Telegram Mini App (v1.0 · 08/08/2026)


**Visão.** A Cadia é a camada conversacional do ecossistema Ascenda. O bot
orienta, lembra e acompanha; o Mini App organiza tarefas visuais e entradas
estruturadas, como registrar treino, conferir refeições, preencher medidas,
responder à anamnese e acompanhar progresso.

### Princípios

1. A conversa é a casa; o Mini App é a bancada. Cada tela resolve uma tarefa
   e devolve contexto ao chat.
2. Uma ação principal por tela.
3. Constância acima de perfeição: incentivar retomada, nunca culpa.
4. Uso rápido com uma mão: alvos de toque mínimos de 44 × 44 px.
5. Respeitar tema, viewport, área segura e navegação do Telegram.
6. Todo dado assíncrono possui skeleton, vazio, erro com retry e conteúdo.
7. Cor tem função; status sempre usa cor, ícone e texto.
8. Dados de saúde pedem discrição, consentimento e controle.
9. Recomendações de IA são identificadas, explicadas e revisáveis.
10. Contraste, daltonismo, foco e redução de movimento são critérios de aceite.

### Personalidade e voz

Próxima, inteligente, objetiva e cuidadosa. Usar "retomar" em vez de "falhar",
"sugestão do Coach" em vez de "decisão da IA" e linguagem sem julgamento
corporal ou alimentar.

Estrutura de mensagem: **contexto + ação + consequência**. Exemplo: "Seu treino
A tem 6 exercícios. Registre cada série e eu atualizo seu resumo ao terminar."

### Cor

Valores digitais recomendados (a confirmar com os arquivos vetoriais oficiais):

| Token | Valor | Uso |
|---|---|---|
| `cadia.coral.500` | `#F45B3A` | marca e destaque |
| `cadia.coral.600` | `#D9472C` | ação principal acessível |
| `cadia.coral.700` | `#B93622` | pressed |
| `cadia.orange.500` | `#FF9418` | energia e metas |
| `cadia.orange.100` | `#FFF0D8` | fundo tonal |
| `cadia.navy.900` | `#20273F` | texto e fundo escuro |
| `cadia.navy.800` | `#2B3453` | superfície escura |
| `cadia.cream.50` | `#FFF9F4` | canvas claro |
| `cadia.cream.100` | `#F7EBDD` | superfície tonal |

Neutros claros: canvas `#FFF9F4`; surface `#FFFFFF`; subtle `#F5F2EF`; texto
principal `#20273F`; secundário `#62697A`; borda `#E4DED8`.

Neutros escuros: canvas `#111522`; surface `#1B2134`; subtle `#252C42`; texto
principal `#F7F4F0`; secundário `#BBC1CF`; borda `#394158`.

Status:

| Status | Valor |
|---|---|
| Em dia | `#247A52` |
| Atenção | `#9A6400` |
| Crítico | `#B3261E` |
| Informação | `#285EA8` |
| Sem dado | `#6D7482` |

O coral de identidade não deve ser usado automaticamente como botão com texto
branco; para controles, usar coral 600 (ou combinação validada em contraste).
O laranja não deve ser usado como texto sobre fundo claro.

> Nota (07/08/2026): esta paleta é **exclusiva da Mini App/Cadia**. O
> Admin (`apps/web`) mantém sua própria paleta utilitária, sem relação com
> esta — são públicos e propósitos diferentes (ferramenta interna de
> operação vs. superfície de marca premium voltada ao aluno) e não há
> necessidade nem plano de unificá-las. Não reaproveitar componentes visuais
> do Admin na Mini App "pra economizar tempo" — isso é o jeito mais rápido
> de furar a identidade Cadia.

### Tema Telegram

Mapear parâmetros do Telegram para tokens semânticos:

| Parâmetro | Token |
|---|---|
| `bg-color` | `bg.canvas` |
| `secondary-bg-color` | `bg.subtle` |
| `text-color` | `text.primary` |
| `hint-color` | `text.secondary` |
| `link-color` | `action.link` |
| `button-color` / `button-text-color` | referência para integração |

Detectar e responder a mudanças de tema durante a sessão. Usar o botão
principal nativo quando ele for a única ação principal, sem duplicá-lo na
tela. Confirmar saída se houver alterações não salvas.

### Tipografia

Família: `system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto,
Arial, sans-serif`. Não baixar fontes. Números em métricas usam variantes
tabulares.

| Escala | Tamanho/altura | Peso |
|---|---|---|
| Display | 30/36 | 700 |
| H1 | 24/30 | 700 |
| H2 | 20/26 | 650 |
| H3 | 17/23 | 600 |
| Body | 15/22 | 400 |
| Body Strong | 15/22 | 600 |
| Caption | 13/18 | 500 |
| Micro | 11/14 | 650 |
| Metric | 28/32 | 700 tabular |

### Espaçamento e forma

- Grid de 4 px: 4, 8, 12, 16, 20, 24, 32, 40 e 48.
- Margem horizontal: 16 px. Padding de card: 16 px.
- Distância entre seções: 24–32 px.
- Raios: 8 px chips; 12 px inputs e botões; 16 px cards; 24 px sheets;
  999 px pills.
- Preferir bordas e contraste de superfície a sombras pesadas.

### Componentes core

- **Button**: primary, secondary, tonal, ghost e danger; altura padrão 48 px.
- **IconButton**: mínimo 44 × 44 px e label acessível.
- **Input**: label persistente, unidade visível, ajuda e erro abaixo.
- **Stepper**: carga, reps, copos e porções; botões de 44 px.
- **ChoiceChip**: seleção com check, nunca só cor.
- **StatusPill**: ícone + rótulo.
- **ProgressRing/Bar**: sempre acompanhado de texto ("18 de 32 perguntas").
- **PlanCard**: refeição, treino, check-in e lembrete.
- **ExerciseSetRow**: série, carga, reps, conclusão e copiar valor anterior.
- **MealCard**: horário, itens, macros opcionais e ação Registrar.
- **MetricCard**: valor, unidade, delta, período e contexto.
- **CoachInsight**: símbolo Cadia, rótulo "Sugestão do Coach", recomendação,
  motivo e ações Aplicar, Revisar e Perguntar no chat.
- **BottomSheet, Toast com Desfazer, EmptyState, Skeleton, ErrorState**.

### Navegação

Até quatro destinos: **Hoje**, **Plano**, **Progresso** e **Perfil**. O Coach
permanece prioritariamente no chat; "Falar com a Cadia" é ação contextual.

- **Hoje**: o que fazer agora, o que já foi concluído e a próxima melhor
  ação; progresso do dia, treino, refeições, água/check-in e insight do Coach.
- **Plano**: dieta, treino, metas e histórico de versões e ajustes.
- **Progresso**: peso, medidas, aderência, treinos, fotos protegidas e
  resumo semanal.
- **Perfil**: dados pessoais, preferências, anamnese, lembretes, fuso,
  assinatura, privacidade, exclusão e **Indicador** (programa de
  afiliados/referral — código, comissão, crédito de dias, payout). O
  Indicador mora dentro de Perfil e não vira um 5º destino, mantendo a
  regra de até quatro guias.

### Fluxo de treino

Resumo e duração; exercício atual; séries editáveis; copiar valores
anteriores; marcar conclusão; avançar com possibilidade de voltar; resumo
final de volume, duração, observações e esforço. Persistir localmente antes
da sincronização.

### Fluxo de refeição

Quatro caminhos equivalentes: **Segui o plano**; **Fotografar**;
**Ajustar itens**; **Não fiz esta refeição** (motivo opcional, sem julgamento).

### Fluxo de medidas

Formulário curto, último valor e data, validação de valores improváveis,
comparação após salvar e fotos corporais em etapa separada com consentimento.

### Anamnese

Seções curtas, progresso por etapas e perguntas, salvamento contínuo, opção
"Prefiro não responder" e revisão antes do envio.

### IA

Nunca aplicar silenciosamente ajustes de dieta ou treino: mostrar o que muda,
por que foi sugerido, impacto esperado, opção de editar e confirmação.

### Gráficos

SVG próprio e leve, linha de 2 px, marcador no ponto atual, tooltip por toque,
alternativa textual ou tabela, unidades e período explícitos. Tratamento
amarrado à paleta Cadia (não um chart genérico de dashboard): linha em
`cadia.coral.500` sobre fundo `bg.canvas`/cream, sem grade pesada — no
máximo linhas-guia sutis na cor `border`; faixa de meta em `cadia.orange.100`
translúcido; marcador do ponto atual em `cadia.coral.600`.

- **Peso**: linha, média móvel opcional e faixa de meta; aumento não é
  automaticamente vermelho.
- **Medidas**: small multiples.
- **Aderência**: concluído, parcial e não registrado; não registrado ≠ não
  realizado.
- **Água**: valor atual e meta em texto.
- **Treino**: volume, frequência e evolução de carga.
- **Streak**: heatmap sequencial mais resumo de dias ativos, sem punição
  visual por quebra.

### Movimento

Microinterações de 120–220 ms; transições até 280 ms; sucesso discreto;
respeitar `prefers-reduced-motion`.

### Momentos de assinatura

Timing sozinho não basta — sem isso a tela fica "limpa", não "premium".
Três momentos ganham tratamento específico, sempre com alternativa sem
movimento/som para `prefers-reduced-motion`:

- **Última série do treino**: `ExerciseSetRow` confirma com preenchimento
  coral (spring, não linear) + `HapticFeedback.impactOccurred('light')`
  (Telegram WebApp API) por série; ao fechar o exercício, transição de
  280 ms para o resumo (volume, duração, esforço) em vez de voltar direto
  à lista.
- **Anamnese concluída**: tela de fechamento dedicada (não um toast) —
  ícone Cadia, uma frase de contexto+consequência ("Anamnese completa. Já
  posso montar seu plano.") e CTA único; `notificationOccurred('success')`.
- **Meta do dia batida** (treino + refeições + água do dia): destaque no
  card "Hoje" (não modal) com o mesmo padrão de preenchimento coral; sem
  confete/animação exagerada — a marca é "constância", não celebração
  ruidosa (ver Personalidade e voz).

### Ícones e fotos

- Ícones: um único set outline, stroke 1,5–2 px; guias de navegação usam
  outline (inativa) → filled ou stroke mais grosso (ativa) para marcar
  estado sem depender só de cor.
- Fotos corporais (avaliação por foto, 4 fotos): grid 2×2 com cantos
  raio 12 px; thumbnail com blur leve por padrão até o consentimento da
  sessão ser confirmado; sem crop automático agressivo (a pose importa
  para a leitura da IA).
- Foto de refeição: preview em card cheio (não thumbnail pequeno) — é a
  ação mais frequente do fluxo de refeição e merece destaque visual
  proporcional.

### Acessibilidade

Contraste AA; alvos de 44 px; foco visível; ordem de leitura; labels; erros
anunciados; nenhuma informação só por cor; gráficos com resumo e tabela;
suporte a zoom de 200% e fontes ampliadas.

### Privacidade

Consentimento específico para fotos e análise por IA; exportação e exclusão;
nada de peso, medidas ou dieta em preview de notificação por padrão; URLs e
logs sem dados de saúde; validação dos dados de inicialização do Telegram no
servidor.

### Direção visual

A experiência Cadia deve parecer uma conversa que ganhou estrutura, não um
dashboard espremido no Telegram. O coral chama para a ação, o laranja traz
energia, o azul-marinho sustenta confiança e o creme reduz a frieza clínica.

**Cadia — inteligência para cada dia.** Aplicação de produto: a assessoria
fitness que cabe numa conversa.