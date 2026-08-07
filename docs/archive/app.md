# Especificação de produto/UX — wireframes (aluno, painel, coach)

> **Arquivado em 06/08/2026.** Referência de visão de produto. Caminhos de
> código e arquitetura aqui estão superados (ver `docs/ESTRUTURA_PASTAS.md`).
> Decisões de design ainda válidas foram absorvidas por `docs/design-system.md`
> e pelos planos `docs/ui-refactor-*.md`.

0. Princípios que regem todas as telas
Princípio	Aplicação prática
Uma decisão por tela	O aluno abre o app suado, com pressa. Se precisa escolher, você falhou.
Polegar manda	Ações primárias na metade inferior. O topo é para informação, não para botão.
Estado antes de vazio	Toda tela tem 4 estados: carregando, vazio, com dado, erro. Desenhe os 4.
Offline é padrão, não exceção	Toda ação de registro grava local primeiro, sincroniza depois.
Números grandes, texto pequeno	Carga, repetição e timer precisam ser legíveis a 60 cm de distância.
Coach: densidade	No painel, o profissional quer ver 30 alunos de uma vez. Inverta a lógica do mobile.
Tokens sugeridos (packages/ui-tokens):

Toque mínimo: 48×48 dp · Alvo de registro de série: 64 dp de altura

Escala: 4 / 8 / 12 / 16 / 24 / 32 / 48

Semântica: verde = concluído · âmbar = pendente/atenção · vermelho = risco/churn · azul = ação

Tipografia: números até 48 pt em tela de execução

PARTE A — APP DO ALUNO
Mapa de navegação
Tab Bar (5 itens)
├── 🏠 Hoje        → hub diário, tela de abertura
├── 🏋️ Treino      → plano da semana, histórico, biblioteca
├── 🍽️ Nutrição    → plano, registro, foto
├── 💬 Chat        → coach (unificado app/WhatsApp)
└── 👤 Perfil      → progresso, medidas, conquistas, config

Fora das tabs (modais / stack):
- Execução de treino (fullscreen, sem tab bar)
- Câmera de refeição
- Check-in semanal
- Onboarding / convite
A1. Onboarding via convite do bot
┌─────────────────────────────┐
│                             │
│         [ logo rede ]       │
│                             │
│   Oi, Marina! 👋            │
│                             │
│   Seu professor Rafael      │
│   preparou seu plano na     │
│   Academia Zenith – Tijuca  │
│                             │
│   ┌───────────────────────┐ │
│   │  📋 Plano de treino   │ │
│   │  🍽️ Plano alimentar   │ │
│   │  💬 Chat direto       │ │
│   └───────────────────────┘ │
│                             │
│                             │
│  ┌─────────────────────────┐│
│  │      Começar            ││ ← sem senha:
│  └─────────────────────────┘│   token do deep link
│                             │
│  Já tenho conta             │
└─────────────────────────────┘
Regras:

Deep link t.me/bot?start=<token> → ascenda://invite/<token> → identidade já vinculada, zero digitação

Permissões pedidas depois do primeiro valor entregue, nunca na abertura:

Notificação → após o 1º treino concluído

HealthKit/Health Connect → na aba Progresso, com contexto

Câmera → no 1º registro por foto

Se anamnese pendente, oferecer: “Responder no app” ou “Responder no WhatsApp” — o mesmo flows/definitions/anamnesis.flow.ts atende os dois

A2. Tela “Hoje” — a mais importante do app
┌─────────────────────────────┐
│ Terça, 4 nov      🔥 12  🔔 │ ← streak + notificações
├─────────────────────────────┤
│                             │
│  ⬤ Treino   ⬤ Dieta   ◐ Água│ ← 3 anéis, tap → detalhe
│    0/1        2/5      1,2L │
│                             │
├─────────────────────────────┤
│ TREINO DE HOJE              │
│ ┌─────────────────────────┐ │
│ │ Treino B — Costas/Bíceps│ │
│ │ 6 exercícios · ~52 min  │ │
│ │ ▸ Puxada, Remada, Rosca │ │
│ │                         │ │
│ │ ┌─────────────────────┐ │ │
│ │ │   ▶ Iniciar treino  │ │ │ ← ação primária
│ │ └─────────────────────┘ │ │
│ └─────────────────────────┘ │
├─────────────────────────────┤
│ PRÓXIMA REFEIÇÃO   14:30    │
│ ┌─────────────────────────┐ │
│ │ 🍽️ Almoço               │ │
│ │ 620 kcal · P52 C58 G18  │ │
│ │ Frango, arroz, feijão…  │ │
│ │ [📷 Foto] [✓ Segui]     │ │
│ │ [🔄 Substituir]         │ │
│ └─────────────────────────┘ │
├─────────────────────────────┤
│ 💬 Rafael comentou seu      │
│    check-in · há 2h      →  │
├─────────────────────────────┤
│ 🏆 Liga Tijuca: 4º de 38 →  │ ← só se gamificação ON
└─────────────────────────────┘
│ 🏠   🏋️   🍽️   💬   👤     │
└─────────────────────────────┘
Variações de estado:

Dia de descanso: card vira “Descanso ativo — 8.000 passos” + streak não quebra

Sem plano ainda: card explica que o coach está montando + botão para o chat

Treino já feito: card colapsa em verde com resumo (volume total, PRs) e libera espaço

A3. Execução de treino — onde o app é ganho ou perdido
┌─────────────────────────────┐
│ ✕   Treino B      ⏱ 24:18   │ ← tempo total
│ ▓▓▓▓▓▓▓░░░░░░░  ex. 3/6     │
├─────────────────────────────┤
│                             │
│  ┌───────────────────────┐  │
│  │                       │  │
│  │    [GIF execução]     │  │ ← tap = fullscreen
│  │                       │  │
│  └───────────────────────┘  │
│                             │
│  Remada curvada             │
│  4 séries × 8-10   RIR 2    │
│  ⓘ Dicas do Rafael      →   │
├─────────────────────────────┤
│      kg        reps         │
│  ┌────────┬────────┬──────┐ │
│  │  40    │   10   │  ✓   │ │ ← série 1 (feita, verde)
│  ├────────┼────────┼──────┤ │
│  │  42,5  │   10   │  ✓   │ │ ← série 2
│  ├────────┼────────┼──────┤ │
│  │ [42,5] │  [10]  │  ○   │ │ ← série 3 ATIVA
│  ├────────┼────────┼──────┤ │   pré-preenchida
│  │  42,5  │    8   │  ○   │ │
│  └────────┴────────┴──────┘ │
│  Última vez: 40kg × 10  ↗   │
│                             │
│  ┌─────────────────────────┐│
│  │    ✓ Concluir série     ││ ← 1 toque = feito
│  └─────────────────────────┘│
│                             │
│  ← Anterior      Próximo →  │
└─────────────────────────────┘
Overlay de descanso (aparece automático ao concluir série):

┌─────────────────────────────┐
│                             │
│        DESCANSO             │
│                             │
│         ⏱ 1:23              │ ← 72 pt, alto contraste
│                             │
│      ▓▓▓▓▓▓▓▓░░░░           │
│                             │
│   [+15s]  [Pular]  [-15s]   │
│                             │
│   Próxima: 42,5 kg × 10     │
└─────────────────────────────┘
Detalhes que fazem diferença:

Pré-preenchimento com a última carga → o caso comum é zero digitação

Teclado numérico com passo de 2,5 kg / 0,5 kg em botões +/− (evita teclado)

Timer roda em background com notificação em tela bloqueada e vibração

Impede a tela de dormir durante a execução

Toda alteração vai para offline-queue.ts — sincroniza sozinha

Recuperação de sessão: fechou o app no meio → ao reabrir, “Retomar treino B (24 min)?”

Suporte a supersérie: exercícios agrupados com borda contínua e alternância A→B

Tela de conclusão:

┌─────────────────────────────┐
│          🎉                 │
│    Treino concluído!        │
│                             │
│   52 min · 8.420 kg volume  │
│                             │
│   🏆 2 recordes pessoais    │
│   • Remada 42,5 kg (+2,5)   │
│   • Puxada 10 reps (+1)     │
│                             │
│   🔥 Sequência: 13 dias     │
│                             │
│   Como foi?                 │
│   😫  😕  🙂  💪  🔥        │ ← RPE disfarçado
│                             │
│  [📤 Compartilhar] [Salvar] │
└─────────────────────────────┘
Esse RPE por emoji alimenta flows e o ajuste de carga — o aluno nem percebe que respondeu escala técnica.

A4. Nutrição + registro por foto
┌─────────────────────────────┐
│ Nutrição      ‹ 4 nov ›     │
├─────────────────────────────┤
│  1.240 / 2.100 kcal         │
│  ▓▓▓▓▓▓▓▓░░░░░░░░░          │
│  P 92/145  C 118/210  G 41/62│
├─────────────────────────────┤
│ ☑ Café da manhã     420 kcal│
│   Ovos, pão integral, café  │
│ ─────────────────────────── │
│ ☑ Lanche            180 kcal│
│ ─────────────────────────── │
│ ○ Almoço            620 kcal│ ← planejado
│   Frango, arroz, feijão,    │
│   salada                    │
│   [📷] [🎤] [⌨] [🔄]        │
│ ─────────────────────────── │
│ ○ Lanche da tarde   240 kcal│
│ ○ Jantar            640 kcal│
├─────────────────────────────┤
│ 💧 1,2 / 2,5 L   [+250ml]   │
└─────────────────────────────┘
        ╭─────────╮
        │    📷   │ ← FAB flutuante
        ╰─────────╯
Fluxo da foto — a tela mais delicada do produto:

┌─────────────────────────────┐
│ ✕        Confirmar          │
├─────────────────────────────┤
│  ┌───────────────────────┐  │
│  │   [foto do prato]     │  │
│  └───────────────────────┘  │
│                             │
│  Identificamos:             │
│  ⚠ Estimativa — ajuste se   │
│    necessário               │
│                             │
│ ┌─────────────────────────┐ │
│ │ Arroz branco            │ │
│ │ [ 4 ] colheres    ⌄     │ │ ← editável
│ │ 172 kcal                │ │
│ ├─────────────────────────┤ │
│ │ Feijão carioca          │ │
│ │ [ 1 ] concha      ⌄     │ │
│ ├─────────────────────────┤ │
│ │ Bife grelhado           │ │
│ │ [ 120 ] g         ⌄     │ │
│ └─────────────────────────┘ │
│  + Adicionar item           │
│                             │
│  Usou óleo, manteiga ou     │
│  molho?  [Não] [Pouco][Sim] │ ← corrige o erro clássico
│                             │
│  Total: 618 kcal            │
│  P 46  C 62  G 19           │
│                             │
│  [Salvar] [Salvar+favoritar]│
└─────────────────────────────┘
Regras de ouro:

Nunca salvar sem confirmação humana — protege contra erro de IA e educa o usuário

A pergunta de gordura oculta é barata e recupera boa parte do erro de estimativa

Rodapé permanente: “Estimativa para acompanhar tendência, não medida exata”

Falha da IA → cai para busca por texto, sem beco sem saída

Atalhos que evitam a IA (mais baratos e mais precisos): “Repetir ontem”, favoritos, “Segui o plano ✓” (1 toque copia o planejado como consumido — deve ser o caminho mais fácil da tela)

A5. Progresso
┌─────────────────────────────┐
│ Progresso    [Sem.|Mês|Ano] │
├─────────────────────────────┤
│  PESO                       │
│  78,4 kg      ▼ 1,2 kg/mês  │
│    ╭──╮                     │
│  ──╯  ╰─╮   ╭╮              │ ← linha + média móvel
│         ╰───╯╰──            │
│  set    out    nov          │
├─────────────────────────────┤
│  MEDIDAS         [+ Nova]   │
│  Cintura  84 cm    ▼ 3,0    │
│  Braço D  36 cm    ▲ 0,8    │
│  % Gordura 18,2%   ▼ 1,4    │
├─────────────────────────────┤
│  FOTOS  🔒 privadas         │
│  ┌────┐ ┌────┐  [Comparar]  │
│  │set │ │nov │              │
│  └────┘ └────┘              │
├─────────────────────────────┤
│  CONSISTÊNCIA               │
│  ▪▪▫▪▪▪▫ ▪▪▪▪▫▪▫  87%       │ ← heatmap 8 semanas
├─────────────────────────────┤
│  SONO · PASSOS · FC         │
│  6h42   8.240   Rep 58 bpm  │
│  [Conectar Apple Saúde]     │
└─────────────────────────────┘
Fotos com blur por padrão, exigindo biometria para revelar. Isso constrói confiança rápido.

A6. Chat unificado
┌─────────────────────────────┐
│ ‹  Rafael Souza   ● online  │
│    Personal · Zenith Tijuca │
├─────────────────────────────┤
│                             │
│ ┌─────────────────────────┐ │
│ │ Check-in semanal 📋     │ │ ← card interativo,
│ │ Como foi sua semana?    │ │   não texto solto
│ │ [😫][😕][🙂][💪][🔥]    │ │
│ └─────────────────────────┘ │
│                    10:02    │
│                             │
│         ┌─────────────────┐ │
│         │ Tranquila, mas  │ │
│         │ o ombro doeu    │ │
│         └─────────────────┘ │
│                     10:14 ✓✓│
│                             │
│ ┌─────────────────────────┐ │
│ │ Vou trocar o            │ │
│ │ desenvolvimento.        │ │
│ │ ┌─────────────────────┐ │ │
│ │ │📋 Treino C atualiz. │ │ │ ← card acionável
│ │ │ [Ver mudanças]      │ │ │
│ │ └─────────────────────┘ │ │
│ └─────────────────────────┘ │
│                             │
├─────────────────────────────┤
│ [📎] Mensagem…    [🎤] [➤] │
└─────────────────────────────┘
Mesma thread, independente de a mensagem ter chegado por WhatsApp, Telegram ou app — channels/registry.ts resolve o destino. Se o aluno não abrir o push em X minutos, channels/app/push.ts cai para WhatsApp automaticamente.

A7. Gamificação (contida)
┌─────────────────────────────┐
│ 🏆 Liga Tijuca              │
│    Temporada nov · 12 dias  │
├─────────────────────────────┤
│  Você: 4º de 38     820 pts │
│  ▓▓▓▓▓▓▓▓▓░  Top 15%        │
├─────────────────────────────┤
│ 1 🥇 Carla M.       1.040   │
│ 2 🥈 João P.          960   │
│ 3 🥉 Bia R.           880   │
│ 4 ➤  Você             820   │ ← sempre visível
│ 5    Tiago L.         790   │
│                             │
│ [Ver tudo]  [Sair da liga]  │ ← saída sempre disponível
├─────────────────────────────┤
│ 🎁 RECOMPENSAS DA ACADEMIA  │
│ 1.000 pts → Shake grátis    │
│ 2.500 pts → Camiseta        │
│ 5.000 pts → 1 mês desconto  │
├─────────────────────────────┤
│ CONQUISTAS                  │
│ 🔥 Sequência 13d            │
│ 💪 50 treinos               │
│ 📸 30 refeições registradas │
│ 🔒 100 treinos (72 restam)  │
└─────────────────────────────┘
Configuração de gamificação — coloque no onboarding, não escondida:

Modo do app
 ◉ Completo — ligas, ranking e conquistas
 ○ Discreto — só metas pessoais e streak
 ○ Foco — sem nada disso
Isso resolve o dilema Strong × Strava sem escolher lado.

Ranking sempre por pontos de consistência (treinos, registros, check-ins) — nunca por carga, peso ou % de gordura. Protege iniciante, evita lesão por competição e reduz risco jurídico.

PARTE B — PAINEL DO PROFISSIONAL
Aqui a lógica se inverte: densidade > simplicidade. O coach está no desktop, quer ver muita coisa e agir em lote.

B1. Dashboard do coach
┌──────────────────────────────────────────────────────────────────┐
│ ASCENDA  Alunos  Planos  Revisão  Chat  Agenda  Financeiro    RS │
├──────────────────────────────────────────────────────────────────┤
│ Zenith – Tijuca ⌄        Bom dia, Rafael     [+ Novo aluno]      │
├──────────────────────────────────────────────────────────────────┤
│ ┌──────────┐┌──────────┐┌──────────┐┌──────────┐                 │
│ │ ATIVOS   ││ EM RISCO ││ REVISÃO  ││ MENSAGENS│                 │
│ │   47     ││    6  ⚠  ││   4 📋   ││   12 💬  │                 │
│ │ +3 sem.  ││ 7d sem  ││ rascunhos││ 3 urgente│                 │
│ └──────────┘└──────────┘└──────────┘└──────────┘                 │
├──────────────────────────────────────────────────────────────────┤
│ ⚠ PRECISA DE VOCÊ                                                │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ 🔴 Marina S.  · 9 dias sem treinar · dor no ombro relatada   │ │
│ │    [Mensagem] [Ver perfil] [Ajustar plano]                   │ │
│ ├──────────────────────────────────────────────────────────────┤ │
│ │ 🟠 Bruno L.   · plano vence em 3 dias                        │ │
│ │    [Renovar plano] [Duplicar semana]                         │ │
│ ├──────────────────────────────────────────────────────────────┤ │
│ │ 🟠 Carla M.   · peso estagnado 4 semanas                     │ │
│ │    [Ver progresso] [Sugerir ajuste 🤖]                       │ │
│ └──────────────────────────────────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────────┤
│ 📋 RASCUNHOS DA IA AGUARDANDO APROVAÇÃO                    4     │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ Treino C – Ana P.   gerado há 2h   [Revisar →]               │ │
│ │ Dieta – Pedro M.    gerado há 5h   [Revisar →]               │ │
│ └──────────────────────────────────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────────┤
│ ADESÃO DA CARTEIRA (30d)                                         │
│ Treino  ▓▓▓▓▓▓▓▓▓▓▓▓▓░░░  78%                                    │
│ Dieta   ▓▓▓▓▓▓▓▓▓░░░░░░░  61%                                    │
│ Check-in▓▓▓▓▓▓▓▓▓▓▓▓░░░░  72%                                    │
└──────────────────────────────────────────────────────────────────┘
O princípio: o dashboard não mostra dados, mostra tarefas. Todo card tem um botão que resolve.


B2. Lista de alunos (visão de trabalho)
┌──────────────────────────────────────────────────────────────────┐
│ Alunos (47)  [🔍]  Status⌄ Unidade⌄ Objetivo⌄  [Ações em lote ⌄]│
├──────────────────────────────────────────────────────────────────┤
│ ☐ │Aluno       │Adesão│Últ.treino│Peso   │Plano    │Ações        │
├───┼────────────┼──────┼──────────┼───────┼─────────┼─────────────┤
│ ☑ │🔴 Marina S.│ 22%  │ 9 dias   │78,4 ▼ │vence 12d│💬 📋 👤     │
│ ☐ │🟢 João P.  │ 94%  │ ontem    │82,1 ▲ │ativo    │💬 📋 👤     │
│ ☑ │🟠 Carla M. │ 58%  │ 4 dias   │65,0 ═ │ativo    │💬 📋 👤     │
│ ☐ │🟢 Bia R.   │ 88%  │ hoje     │59,3 ▼ │ativo    │💬 📋 👤     │
│ ☐ │🟠 Bruno L. │ 64%  │ 3 dias   │91,7 ▼ │vence 3d │💬 📋 👤     │
│ ☐ │⚪ Pedro M. │  —   │ nunca    │  —    │anamnese │💬 📋 👤     │
├──────────────────────────────────────────────────────────────────┤
│ 2 selecionados                                                   │
│ [Enviar mensagem] [Atribuir template] [Renovar] [Exportar CSV]  │
├──────────────────────────────────────────────────────────────────┤
│                                        ‹ 1 2 3 › 47 alunos       │
└──────────────────────────────────────────────────────────────────┘
Regras de comportamento:

Ordenação padrão = risco decrescente, não alfabética. O coach abre a tela e o problema já está no topo.

Semáforo derivado de regra explícita e auditável (não de IA): 🔴 sem treino ≥7 dias · 🟠 adesão <70% ou plano vencendo ≤7d · 🟢 em dia · ⚪ onboarding incompleto

Ações em lote são o recurso mais valioso do B2B. Com 200 alunos, atribuir template um a um é inviável. Toda ação em lote passa por jobs/handlers/bulk-*.job.ts com throttle e barra de progresso.

Hover na linha → preview lateral com mini-gráfico de peso e últimos 3 treinos, sem sair da lista.

Coluna “Adesão” com tooltip explicando o cálculo — coach desconfia de número sem origem.

Salvamento de filtros como “visões” (Em risco, Vencendo, Novos) na barra lateral.

B3. Perfil do aluno (a tela onde o coach mais vive)
┌──────────────────────────────────────────────────────────────────┐
│ ‹ Alunos      Marina Silva 🔴          [💬 Chat] [⋯ Ações]       │
│               34a · F · Zenith Tijuca · Hipertrofia              │
│               Aluna desde 12/03 · Plano vence 16/11              │
├──────────────────────────────────────────────────────────────────┤
│ Visão │ Treinos │ Dieta │ Progresso │ Medidas │ Anamnese │ Notas │
├──────────────────────────────────────────────────────────────────┤
│                                                                  │
│ ⚠ ALERTAS                                                        │
│ • 9 dias sem treinar (média anterior: 4×/semana)                 │
│ • Relatou dor no ombro D em 28/10 no check-in                    │
│ • Peso estagnado há 3 semanas                                    │
│                                                                  │
│ ┌────────────────────────┐ ┌─────────────────────────────────┐  │
│ │ ADESÃO 30d             │ │ PESO                            │  │
│ │ Treino    22% ▓▓░░░░░░ │ │ 78,4 kg   ▼1,2 desde set        │  │
│ │ Dieta     55% ▓▓▓▓▓░░░ │ │   ╭─╮                           │  │
│ │ Check-in  67% ▓▓▓▓▓▓░░ │ │ ──╯ ╰──╮    ╭──── (estável)     │  │
│ └────────────────────────┘ │         ╰────╯                  │  │
│                            └─────────────────────────────────┘  │
│                                                                  │
│ PLANO ATUAL                                                      │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ 🏋️ Hipertrofia ABC · semana 6/12   [Editar] [Duplicar]       │ │
│ │    A Peito/Tríceps · B Costas/Bíceps · C Pernas/Ombro        │ │
│ ├──────────────────────────────────────────────────────────────┤ │
│ │ 🍽️ 2.100 kcal · P145 C210 G62      [Editar] [Recalcular]     │ │
│ └──────────────────────────────────────────────────────────────┘ │
│                                                                  │
│ 🤖 SUGESTÕES DA IA                              [Gerar novas]    │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ Substituir desenvolvimento militar por Arnold press          │ │
│ │ Motivo: dor no ombro D relatada em 28/10                     │ │
│ │ [Aplicar] [Editar antes] [Descartar]                         │ │
│ ├──────────────────────────────────────────────────────────────┤ │
│ │ Reduzir 150 kcal — peso estagnado com adesão de 55%          │ │
│ │ ⚠ Verifique adesão antes: pode ser registro incompleto       │ │
│ │ [Aplicar] [Editar antes] [Descartar]                         │ │
│ └──────────────────────────────────────────────────────────────┘ │
│                                                                  │
│ LINHA DO TEMPO                                    [Filtrar ⌄]    │
│ 28/10  📋 Check-in — "ombro doeu"          🟠                    │
│ 27/10  🏋️ Treino B concluído · 48min · 7.900kg                   │
│ 26/10  🍽️ 3 refeições registradas (2 por foto)                   │
│ 25/10  📏 Medidas atualizadas — cintura 84cm ▼1,0                │
└──────────────────────────────────────────────────────────────────┘
Pontos críticos de design:

A IA sugere, nunca aplica. Todo card tem motivo explícito e três saídas. Isso é apps/web/app/(coach)/revisao/ operando dentro do contexto — e é o que sustenta a responsabilidade técnica do CREF/CRN.

O alerta de “verifique adesão antes” é um guardrail de produto: impede o coach de cortar calorias de alguém que só parou de registrar. Vale a pena codificar isso em domain/guardrails.ts.

Notas privadas do coach (aba própria) nunca visíveis ao aluno — mas registradas com autor e data para auditoria da rede.

Linha do tempo unificada mistura eventos de app, WhatsApp e Telegram. Ícone discreto indica o canal de origem.

B4. Editor de treino
┌──────────────────────────────────────────────────────────────────┐
│ ‹ Marina Silva   Hipertrofia ABC        [Salvar rascunho] [Publicar]│
├───────────────────────┬──────────────────────────────────────────┤
│ BIBLIOTECA            │  Treino B — Costas/Bíceps                │
│ [🔍 remada]           │  ┌────────────────────────────────────┐  │
│                       │  │ ⠿ 1. Puxada frontal                │  │
│ Grupo ⌄  Equip. ⌄     │  │    4 × 8-10 · 90s · RIR 2      ⋯   │  │
│ ─────────────────     │  ├────────────────────────────────────┤  │
│ ▸ Remada curvada  +   │  │ ⠿ 2. Remada curvada                │  │
│ ▸ Remada baixa    +   │  │    4 × 8-10 · 90s · RIR 2      ⋯   │  │
│ ▸ Remada unilat.  +   │  │    💬 "Coluna neutra, sem…"        │  │
│ ▸ Remada cavalinho+   │  ├────────────────────────────────────┤  │
│ ▸ Puxada frontal  +   │  │ ┌── SUPERSÉRIE ──────────────────┐ │  │
│                       │  │ │ ⠿ 3a. Rosca direta  3×12       │ │  │
│ 🤖 Gerar com IA       │  │ │ ⠿ 3b. Rosca martelo 3×12       │ │  │
│ 📁 Meus templates     │  │ └────────────────────────────────┘ │  │
│                       │  └────────────────────────────────────┘  │
│                       │  [+ Exercício] [+ Supersérie]            │
│                       │                                          │
│                       │  Volume semanal: Costas 16 séries        │
│                       │  ✅ Dentro da faixa recomendada (10-20)  │
├───────────────────────┴──────────────────────────────────────────┤
│ Semanas:  [1][2][3][4][5]●[6][7][8]…  [Duplicar semana →]        │
│ Progressão: ◉ Linear +2,5kg  ○ Ondulatória  ○ Manual             │
└──────────────────────────────────────────────────────────────────┘
Duplicar semana com progressão automática é o recurso que economiza mais tempo do coach. Priorize acima de qualquer coisa estética.

Validador de volume em tempo real (séries por grupo muscular) — diferencia você da MFIT e reduz erro de prescrição.

IA gera rascunho preenchendo o mesmo editor, não uma tela separada. O coach edita como se tivesse criado.

Vídeo/nota por exercício: campo curto, aparece na tela de execução do aluno em “Dicas do Rafael”.

B5. Editor de dieta
┌──────────────────────────────────────────────────────────────────┐
│ ‹ Marina Silva   Plano alimentar          [Salvar] [Publicar]    │
├──────────────────────────────────────────────────────────────────┤
│ Meta: 2.100 kcal   P 145g  C 210g  G 62g    [🤖 Recalcular TMB]  │
│ Atual:2.088 kcal   P 143g  C 208g  G 61g    ✅ dentro de ±3%     │
├──────────────────────────────────────────────────────────────────┤
│ ▼ CAFÉ DA MANHÃ · 07:00 · 420 kcal                               │
│   ┌────────────────────────────────────────────────────────────┐ │
│   │ Ovo inteiro          2 un      140 kcal  P12 C1  G10   ⋯   │ │
│   │ Pão integral         2 fat.    160 kcal  P6  C28 G2    ⋯   │ │
│   │ Café sem açúcar      200 ml      2 kcal                ⋯   │ │
│   └────────────────────────────────────────────────────────────┘ │
│   [+ Alimento]  [🔄 Substituições (3)]                           │
│                                                                  │
│   SUBSTITUIÇÕES APROVADAS                                        │
│   Ovo 2un ⇄ Queijo minas 60g ⇄ Iogurte natural 170g              │
│   Pão 2fat ⇄ Tapioca 40g ⇄ Aveia 40g                             │
│                                                                  │
│ ▶ ALMOÇO · 12:30 · 620 kcal                                      │
│ ▶ LANCHE · 16:00 · 240 kcal                                      │
│ ▶ JANTAR · 20:00 · 640 kcal                                      │
├──────────────────────────────────────────────────────────────────┤
│ Restrições: 🚫 Lactose  ⚠ Não gosta: peixe                       │
│ [Salvar como template]  [Gerar lista de compras]                 │
└──────────────────────────────────────────────────────────────────┘
Substituições pré-aprovadas são o recurso de maior ROI de todo o painel. Cada trio de equivalências evita dezenas de mensagens “posso trocar X por Y?”. Menos suporte, menos custo de IA, mais autonomia do aluno.

Macros calculados exclusivamente por packages/domain-core/nutrition.ts. A IA só sugere combinações e escreve descrição.

Base TACO + rótulos brasileiros; alimento não encontrado vira item personalizado do coach, reaproveitável.

Restrições da anamnese aparecem como bloqueio ativo: tentar adicionar leite com “lactose” marcada dispara aviso.

B6. Fila de revisão (o coração da governança de IA)
┌──────────────────────────────────────────────────────────────────┐
│ Revisão (4)          Tipo ⌄  Prioridade ⌄     [Aprovar todos ⚠]  │
├──────────────────────────────────────────────────────────────────┤
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ 📋 Treino C · Ana Paula · gerado há 2h · modelo: médio       │ │
│ │                                                              │ │
│ │ ANTES                    │  DEPOIS                           │ │
│ │ Agachamento 4×8          │  Agachamento 4×8      (igual)     │ │
│ │ Leg press 3×12           │  Leg press 4×12       ▲ +1 série  │ │
│ │ Cadeira extensora 3×15   │  Búlgaro 3×10         ⚠ trocado   │ │
│ │                                                              │ │
│ │ Justificativa da IA:                                         │ │
│ │ "Aluna relatou platô; adicionado unilateral para…"           │ │
│ │                                                              │ │
│ │ ✅ Guardrails: volume OK · sem conflito com lesão registrada │ │
│ │                                                              │ │
│ │ [✓ Aprovar e enviar] [✎ Editar] [✕ Descartar]                │ │
│ └──────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
Diff visual é obrigatório. Coach não lê plano inteiro — lê o que mudou.

Toda aprovação grava autor, timestamp e versão do modelo em usage_events. Isso é sua defesa em qualquer questionamento profissional ou jurídico.

“Aprovar todos” existe, mas com atrito visual — comodidade sem incentivo.

B7. Inbox unificado
┌──────────────────────────────────────────────────────────────────┐
│ Chat        [Todos][Não lidos 12][Urgentes 3]      [🔍]          │
├──────────────────┬───────────────────────────────────────────────┤
│ 🔴 Marina S.  2h │  Marina Silva  🔴 9d sem treinar              │
│ "o ombro doeu…"  │  ────────────────────────────────────────────│
│ 📱 WhatsApp      │                                               │
│ ─────────────────│  [ histórico unificado app/WhatsApp/Telegram ]│
│ 🟢 João P.   4h  │                                               │
│ "treino feito💪" │  ┌──────────────────────────────────────────┐ │
│ ✈️ Telegram      │  │ 🤖 Sugestões de resposta                 │ │
│ ─────────────────│  │ • "Vamos trocar o exercício, pode ser?"  │ │
│ 🟠 Carla M.  1d  │  │ • "Consegue vir amanhã 18h para ajustar?"│ │
│ 🎤 áudio 0:42    │  │ [Usar] [Usar e editar]                   │ │
│ 📲 App           │  └──────────────────────────────────────────┘ │
│                  │  ┌──────────────────────────────────────────┐ │
│ [Nova campanha]  │  │ Responder…            [📋][🍽️][🎤][➤]   │ │
│                  │  │ Enviando por: 📱 WhatsApp ⌄              │ │
│                  │  └──────────────────────────────────────────┘ │
└──────────────────┴───────────────────────────────────────────────┘
Painel lateral direito com o contexto do aluno sempre visível (adesão, último treino, lesões). Coach não deve precisar trocar de tela para responder bem.

Áudio recebido aparece já transcrito por Whisper, com o player abaixo. Coach lê em 3 segundos o que ouviria em 42.

Seletor de canal de saída explícito, com o último canal usado como padrão.

Botões 📋 e 🍽️ inserem card acionável de plano direto na conversa.

B8. Dashboard da rede (a tela que renova o contrato)
┌──────────────────────────────────────────────────────────────────┐
│ REDE ZENITH   Visão geral   [Nov 2026 ⌄]     [Exportar relatório]│
├──────────────────────────────────────────────────────────────────┤
│ ┌─────────┐┌─────────┐┌─────────┐┌─────────┐┌─────────┐          │
│ │ALUNOS   ││ATIVAÇÃO ││ATIVOS30d││ CHURN   ││ NPS     │          │
│ │ 2.140   ││  73%    ││  1.562  ││  4,2%   ││  62     │          │
│ │ +180    ││  ▲5pp   ││  73%    ││  ▼0,8pp ││  ▲4     │          │
│ └─────────┘└─────────┘└─────────┘└─────────┘└─────────┘          │
├──────────────────────────────────────────────────────────────────┤
│ 🎯 IMPACTO NA RETENÇÃO DO PLANO                                  │
│ ┌──────────────────────────────────────────────────────────────┐ │
│ │ Alunos que usam o app     ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓  87% retenção    │ │
│ │ Alunos que não usam       ▓▓▓▓▓▓▓▓▓▓░░░░░░░  61% retenção    │ │
│ │                                                              │ │
│ │ Diferença: +26pp · ~R$ 148 mil/ano em receita preservada     │ │
│ └──────────────────────────────────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────────┤
│ UNIDADES                                            [Comparar]   │
│ Unidade      │Alunos│Ativação│Adesão│Coaches│Tendência          │
│ Tijuca       │  412 │  81%   │ 76%  │   6   │ ▲                 │
│ Barra        │  388 │  74%   │ 71%  │   5   │ ▲                 │
│ Copacabana   │  356 │  69%   │ 64%  │   5   │ ═                 │
│ Méier        │  298 │  52% 🔴│ 48%  │   3   │ ▼ precisa atenção │
├──────────────────────────────────────────────────────────────────┤
│ CONSUMO DE IA                                    R$ 4.280 / mês  │
│ Foto de refeição  R$ 2.640 (62%)  · 41.200 análises              │
│ Geração de plano  R$   980 (23%)  ·    620 planos                │
│ Chat / outros     R$   660 (15%)                                 │
│ Custo por aluno ativo: R$ 2,74/mês        ▓▓▓▓▓░░░░ 58% da cota  │
└──────────────────────────────────────────────────────────────────┘
Esse bloco de impacto na retenção convertido em reais é o slide da reunião de renovação. Instrumente desde o piloto — sem dado do grupo que não usa o app, você não tem comparação.

PARTE C — O que mais você vai precisar
C1. Estratégia de notificação (a maior causa de desinstalação)
Momento	Canal	Regra
Lembrete de treino	Push → WhatsApp após 2h	Só no horário histórico do aluno
Timer de descanso	Push local	Nunca sai do dispositivo
Coach respondeu	Push → WhatsApp após 30min	Alta prioridade
Check-in semanal	WhatsApp (conversa)	Domingo à noite
Liga / gamificação	Push	Máx. 2 por semana
Risco de quebrar streak	Push	Máx. 1 por semana, tom leve
Teto absoluto: 3 pushes por dia, e nenhum entre 22h e 6h. Centralize em integrations/push/ com um serviço de política — nunca deixe cada feature disparar por conta própria.

C2. Eventos de analytics mínimos (defina antes de codar as telas)
onboarding_started / anamnesis_completed / first_workout_completed
workout_started / workout_completed / workout_abandoned
set_logged / rest_timer_used / offline_sync_completed
meal_logged {method: photo|barcode|voice|text|plan_copy}
photo_ai_edited {items_changed}     ← mede qualidade da IA
plan_followed_tap                    ← o atalho barato
chat_message_sent {channel}
league_viewed / league_opted_out     ← valida gamificação
coach_ai_suggestion {action: applied|edited|discarded}  ← qualidade da IA
Os dois marcados são os mais valiosos: photo_ai_edited mede a precisão real do seu modelo, e coach_ai_suggestion mede se a IA está ajudando ou atrapalhando o profissional.

Métrica-âncora do produto: alunos que completam ≥3 treinos na primeira semana — esse costuma ser o preditor mais forte de retenção em 90 dias. Desenhe todo o onboarding para essa meta.

C3. Acessibilidade e realidade de academia
Contraste mínimo 4.5:1 — o celular fica sob luz forte, tela suja, mão suada. Cinza claro sobre branco é bonito no Figma e ilegível na esteira.

Fonte ampliada até 200% sem quebrar a tela de execução. Teste especificamente a grade kg/reps: ela precisa reflowar, não cortar.

Modo escuro real (superfícies em cinza-carvão, não preto invertido) — academia com luz baixa e uso noturno são o cenário dominante.

Alvos de 64 dp na execução de treino. Um toque errado registra série errada, e o aluno perde a confiança no app na primeira semana.

Rótulos de acessibilidade em todos os ícones (VoiceOver/TalkBack). A tab bar só com emoji é inacessível.

Uma mão só: tudo que é ação primária cabe no arco do polegar. O aluno segura halter com a outra mão.

Não dependa de cor sozinha: o semáforo 🔴🟠🟢 precisa de ícone ou texto junto — cerca de 8% dos homens têm alguma deficiência de percepção de cor.

Vibração como confirmação: série registrada = haptic curto. Em academia barulhenta, som não funciona e o aluno pode não estar olhando.

Toda ação de registro funciona offline. Nunca mostre spinner bloqueante para salvar série — grava local, mostra ✓, sincroniza depois.

C4. Privacidade e LGPD nas telas (dado de saúde é sensível)
Isso precisa aparecer na interface, não só na política de privacidade.

Tela	Elemento obrigatório
Onboarding	Consentimentos granulares e separados: (1) dados de treino, (2) dados de saúde/medidas, (3) fotos corporais, (4) compartilhamento com a academia
Fotos de progresso	Blur por padrão + biometria para revelar + selo “só você vê”
Ranking/liga	Opt-in explícito, nunca opt-out. Apelido opcional em vez de nome real
Perfil	“Meus dados”: exportar (JSON/PDF) e excluir conta — obrigatório nas lojas e na LGPD
Chat	Aviso claro de que o coach e a academia leem as mensagens
Foto de comida	Informar se a imagem é armazenada e por quanto tempo
Regras estruturais:

A academia vê agregados e adesão; não vê foto corporal nem conteúdo de chat sem consentimento específico.

Retenção: foto de refeição pode ser descartada após a análise (guarde só os macros) — economiza storage e reduz exposição.

Coach desligado da rede perde acesso imediatamente; transferência de aluno gera registro auditável.

Menor de 18 anos: fluxo com responsável ou bloqueio. Numa rede de 14k isso vai acontecer.

C5. Conteúdo e microcopy (subestimado, define o tom)
O app fala com pessoas inseguras sobre o próprio corpo. Regras:

Situação	❌ Evite	✅ Prefira
Streak quebrada	“Você perdeu sua sequência!”	“Nova sequência começa hoje. Bora?”
Meta não atingida	“Você falhou”	“Faltaram 2 treinos essa semana”
Peso subiu	“Ganho de peso”	“78,4 kg — a média de 7 dias segue caindo”
Erro da IA	“Não foi possível processar”	“Não reconheci esse prato. Buscar por nome?”
Estado vazio	“Sem dados”	“Registre seu primeiro treino para ver a evolução”
E nunca: linguagem de culpa, comparação com corpo alheio, promessa de resultado, ou termos clínicos (“obesidade grau I”) sem contexto profissional.

Você precisará de uma biblioteca de conteúdo real: ~300 exercícios com vídeo/GIF em 3 ângulos, nome comum brasileiro (é “puxada frontal”, não “lat pulldown”), músculos trabalhados e 3 erros comuns. Essa produção leva mais tempo do que o código — comece em paralelo, hoje.

C6. Design system: o que construir primeiro
Não desenhe 40 componentes. Estes 14 cobrem 90% das telas:

Base (packages/ui-tokens + compartilhado) Button (3 variantes) · Card · Input · NumberStepper (+/− com passo) · Badge/Status · ProgressRing · ProgressBar · Sheet/Modal · EmptyState · Avatar · Toast · Skeleton

Específicos do domínio SetRow (kg/reps/✓ — o mais importante do app) · MacroBar · MealCard · StudentRow (painel) · TimelineItem · DiffView (revisão de IA)

Comece por SetRow e MacroBar. São os componentes que mais se repetem e onde qualquer atrito se multiplica por milhares de interações diárias.

C7. Ordem de construção das telas
Prototipe e teste com usuários reais antes de codar cada bloco.

Onda	Telas	Por quê
1 — Núcleo	Hoje · Execução de treino · Conclusão	Se isso não for excelente, nada mais importa
2 — Nutrição	Plano do dia · Foto/confirmação · Repetir ontem	Segundo maior driver de retenção
3 — Coach	Dashboard · Lista de alunos · Perfil do aluno	Sem isso o profissional não adota
4 — Prescrição	Editor de treino · Editor de dieta · Revisão IA	O trabalho pesado do coach
5 — Comunicação	Chat aluno · Inbox coach · Check-in	Seu diferencial competitivo
6 — Progresso	Gráficos · Medidas · Fotos · Wearables	Retenção de médio prazo
7 — Engajamento	Liga · Conquistas · Feed da unidade	Só depois que o núcleo prova valor
8 — Rede	Dashboard consolidado · Importação · Consumo	Renovação de contrato
C8. Teste de usabilidade que eu faria antes de escrever código
Cinco pessoas por perfil já revelam a maioria dos problemas.

Com alunos (na academia, não em sala):

Entregue o protótipo e diga: “registre a série que você acabou de fazer” — cronometre. Meta: <8 segundos.

“Você trocou o exercício por conta própria. Registre isso.” — verifica se o app permite desvio sem parecer erro.

“Registre o que você almoçou ontem.” — observe se escolhem foto, texto ou desistem.

“Você não vai treinar hoje.” — o app pune? Deveria acolher.

Com coaches:

“Marina sumiu há 9 dias e reclamou do ombro. Resolva.” — meta: ≤3 cliques do dashboard até a ação.

“Crie o plano da semana 7 a partir da 6, com progressão.” — meta: <60 segundos.

“A IA sugeriu trocar um exercício. Decida.” — observe se ele confia ou desconfia. Se aprova sem ler, seu diff está fraco ou a fila está longa demais.

Com a rede (o comprador): Mostre o dashboard e pergunte: “esse número te faria renovar?” Se a resposta não for imediata, a métrica está errada.

Fechamento
Você já tem a espinha dorsal certa: bots refatorados, monorepo com domínio compartilhado, fila assíncrona e multi-tenancy. As telas acima são deliberadamente conservadoras — nada aqui é inovação visual, porque o diferencial do Ascenda não está na interface, está na combinação que ninguém no Brasil oferece junta: coach no loop com IA auditável, chat que alcança o aluno onde ele já está (WhatsApp), e distribuição pela academia.

Três coisas que eu não deixaria escapar na próxima etapa:

SetRow e a tela de execução merecem duas semanas sozinhas. É onde o produto vive ou morre. Todo o resto pode ser mediano no ano 1.

Instrumente o grupo de controle desde o piloto — alunos da rede que não usam o app. Sem ele, o número de “+26pp de retenção” na reunião de renovação não existe.

Comece a produção dos 300 vídeos de exercício agora. É o caminho crítico mais longo e o único que dinheiro resolve melhor que engenharia.

Boa refatoração — a base está sólida, e isso é a parte difícil que já ficou para trás.


Confusão justa — misturei os dois no mesmo texto sem sinalizar bem. Vamos separar de forma definitiva.

Mapa rápido: quem é o quê
Wireframe	Plataforma	Onde roda	Pasta no repo
A1 Onboarding via convite	📱 Mobile	Celular do aluno	apps/mobile/app/(auth)/convite/[token].tsx
A2 Tela “Hoje”	📱 Mobile	Celular do aluno	apps/mobile/app/(tabs)/hoje.tsx
A3 Execução de treino	📱 Mobile	Celular do aluno	apps/mobile/app/(tabs)/treino/[id]/execucao.tsx
A4 Nutrição + foto	📱 Mobile	Celular do aluno	apps/mobile/app/(tabs)/nutricao.tsx
A5 Progresso	📱 Mobile	Celular do aluno	apps/mobile/app/(tabs)/progresso.tsx
A6 Chat do aluno	📱 Mobile	Celular do aluno	apps/mobile/app/(tabs)/chat.tsx
A7 Gamificação / Liga	📱 Mobile	Celular do aluno	apps/mobile/app/(tabs)/perfil.tsx + stack
B1 Dashboard do coach	💻 Web	Navegador, desktop	apps/web/app/(coach)/page.tsx
B2 Lista de alunos	💻 Web	Navegador, desktop	apps/web/app/(coach)/alunos/page.tsx
B3 Perfil do aluno	💻 Web	Navegador, desktop	apps/web/app/(coach)/alunos/[id]/page.tsx
B4 Editor de treino	💻 Web	Navegador, desktop	apps/web/app/(coach)/planos/treino/[id]/page.tsx
B5 Editor de dieta	💻 Web	Navegador, desktop	apps/web/app/(coach)/planos/dieta/[id]/page.tsx
B6 Fila de revisão IA	💻 Web	Navegador, desktop	apps/web/app/(coach)/revisao/page.tsx
B7 Inbox unificado	💻 Web	Navegador, desktop	apps/web/app/(coach)/chat/page.tsx
B8 Dashboard da rede	💻 Web	Navegador, desktop	apps/web/app/(rede)/dashboard/page.tsx
Regra simples: tudo que começa com A é React Native (app do aluno). Tudo que começa com B é Next.js (painel do coach e da rede).

Uma dica de leitura: os wireframes A são estreitos e verticais (largura de celular). Os B são largos, com tabelas e colunas. Se o desenho tem tabela, é web.

Por que essa divisão faz sentido
Aluno → mobile. Ele usa em pé, na academia, com uma mão, sinal ruim, e precisa de câmera, notificação push e acesso ao HealthKit/Health Connect. Nada disso funciona bem no navegador.

Coach → web desktop. Ele monta plano arrastando exercício, compara 30 alunos numa tabela, revisa diff de IA lado a lado. Isso exige tela grande, teclado e mouse. Fazer editor de treino no celular é frustração garantida.

E o que falta? Os três casos de borda
Aqui está o que eu não detalhei e que provavelmente é a raiz da sua dúvida:

1. O coach no celular (P1, não P0)
O professor está no salão da academia, sem notebook, e precisa responder uma mensagem ou ver o treino do aluno na frente dele.

Solução recomendada: deixar o apps/web responsivo para um subconjunto de telas — Inbox (B7), Perfil do aluno em modo leitura (B3) e Dashboard (B1). Não tente adaptar os editores B4/B5 para celular; esconda-os no mobile com um aviso “Edite planos no computador”.

App nativo para coach fica para a fase de maturidade, se a demanda aparecer. Na prática, web responsivo resolve 90% dos casos.

2. O aluno sem app (importante para a rede!)
Numa rede de 14k, uma fatia relevante não vai instalar app nenhum. Para essas pessoas o produto é o bot de WhatsApp/Telegram — que você já tem. Não existe wireframe porque a interface é a conversa.

Isso é uma escolha estratégica, não uma limitação: o aluno recebe o treino do dia, registra por áudio, faz check-in e recebe lembretes — tudo sem instalar nada. O app é o upgrade opcional de experiência.

Aluno pode consumir por 3 vias:
📱 App RN        → experiência completa (execução, foto, wearables)
💬 WhatsApp/TG   → experiência conversacional (mesmo motor de flows)
🌐 Web (futuro)  → não recomendado agora
3. O gestor da rede
Usa web desktop (B8). É um comprador corporativo olhando relatório — nunca no celular. Sem app, sem responsivo prioritário.

O quadro completo
┌─────────────────────────────────────────────────────────┐
│                    apps/server (API)                     │
│         mesmos flows, domínio e dados para todos         │
└────┬──────────────┬───────────────┬─────────────────┬───┘
     │              │               │                 │
     ▼              ▼               ▼                 ▼
┌─────────┐   ┌──────────┐   ┌────────────┐   ┌────────────┐
│ 📱 App  │   │ 💬 Bots  │   │ 💻 Painel  │   │ 💻 Painel  │
│  RN     │   │ WhatsApp │   │   Coach    │   │   Rede     │
│         │   │ Telegram │   │            │   │            │
│ ALUNO   │   │  ALUNO   │   │   COACH    │   │  GESTOR    │
│ A1–A7   │   │(conversa)│   │  B1–B7     │   │    B8      │
└─────────┘   └──────────┘   └────────────┘   └────────────┘
  loja app      já pronto      Next.js na VPS   Next.js na VPS
Três públicos, quatro superfícies, um backend. Wireframes A cobrem a primeira coluna, os bots já estão refatorados na segunda, e os wireframes B cobrem as duas últimas.

Se quiser, o próximo passo natural é eu detalhar as versões responsivas mobile-web das telas B1, B3 e B7 — que é o único pedaço realmente ausente do conjunto.



1. O recorte correto: companion, não painel portátil
❌ A armadilha	✅ O que fazer
Portar o painel web para o celular	Construir um app de momentos, não de tarefas longas
Editor de treino com drag-and-drop no touch	Ajuste rápido: trocar exercício, mudar carga, aprovar rascunho
Tabela de 47 alunos no celular	Fila de 5 coisas que precisam de decisão agora
Criar dieta do zero na tela pequena	IA gera → coach revisa e aprova em 3 toques
A tese: o professor fica 6–8 horas por dia no salão da academia, em pé, com o celular no bolso. Ele não vai montar periodização ali. Mas ele vai:

Responder o aluno que acabou de mandar mensagem

Aprovar um rascunho da IA enquanto espera a série do aluno terminar

Ajustar a carga que ele acabou de observar na prática

Registrar uma observação de avaliação física na hora

Ver quem sumiu antes de sair da academia

Esses cinco momentos são o produto inteiro. Web continua sendo o lugar de criar do zero, comparar carteira e fazer periodização.

A frase que resume: no celular o coach decide, no computador ele cria.

2. Um app ou dois? (decisão de arquitetura)
Recomendo dois apps nas lojas, um código compartilhado.

apps/
├── mobile-student/     # "Ascenda"        → aluno
├── mobile-coach/       # "Ascenda Coach"  → professor
packages/
└── mobile-core/        # ⭐ 60–70% do código: auth, chat, gráficos,
                        #    componentes, storage, realtime, tema
Por que dois binários e não um app com switch de perfil:

Critério	Dois apps	App único com role
Clareza nas lojas (ASO)	✅ “Ascenda Coach” acha quem procura	❌ descrição confusa
Push segmentado	✅ políticas independentes	⚠️ risco de vazar notificação
Bundle e performance	✅ enxuto para cada perfil	❌ aluno baixa código de coach
Ciclo de release	✅ independente	❌ bug do coach trava release do aluno
Segurança	✅ superfície menor	⚠️ código de gestão no device do aluno
Esforço	⚠️ +1 pipeline EAS	✅ menor
Com Expo, dois apps compartilhando packages/mobile-core custa pouco: dois app.config.ts, dois perfis no eas.json, dois workflows. O reuso real fica em torno de 60–70%.

Exceção legítima: o professor que também é aluno (comum em academia). Resolva com deep link entre os apps, não com switch de perfil.

3. Wireframes — App do Professor
C1. Home — a fila de decisões
┌─────────────────────────────┐
│ Zenith Tijuca ⌄       🔔 3  │
│ Bom dia, Rafael             │
├─────────────────────────────┤
│  47      6 ⚠      4 📋      │
│ alunos  em risco  revisar   │
├─────────────────────────────┤
│ AGORA                       │
│ ┌─────────────────────────┐ │
│ │ 💬 Marina S.       ·2h  │ │
│ │ "o ombro doeu no…"      │ │
│ │ 🤖 Sugestão pronta      │ │
│ │ [Responder]  [Ver]      │ │
│ ├─────────────────────────┤ │
│ │ 📋 Treino C — Ana P.    │ │
│ │ Rascunho IA · há 2h     │ │
│ │ ✅ guardrails ok        │ │
│ │ [Revisar]               │ │
│ ├─────────────────────────┤ │
│ │ 🔴 Bruno L. · 9d sumido │ │
│ │ [Cutucar 👋] [Perfil]   │ │
│ └─────────────────────────┘ │
├─────────────────────────────┤
│ 📅 HOJE NA AGENDA           │
│ 14:00 Avaliação — Carla M.  │
│ 16:30 Consultoria — João P. │
├─────────────────────────────┤
│ ADESÃO DA CARTEIRA          │
│ Treino ▓▓▓▓▓▓▓▓░░ 78%       │
└─────────────────────────────┘
│ 🏠  👥  📋  💬  ⋯          │
└─────────────────────────────┘
O botão “Cutucar 👋” é o recurso mais subestimado: dispara uma mensagem contextual pré-escrita pela IA no canal preferido do aluno, em um toque. Recuperar aluno sumido é o que mais gera receita para a academia.

C2. Revisão de IA no celular (a tela-chave)
┌─────────────────────────────┐
│ ✕   Revisar        1 de 4   │
├─────────────────────────────┤
│ 📋 Treino C · Ana Paula     │
│ Gerado há 2h · modelo médio │
├─────────────────────────────┤
│ MUDANÇAS                    │
│                             │
│ ═ Agachamento 4×8           │
│ ▲ Leg press  3×12 → 4×12    │
│ ⚠ Cad. extensora → Búlgaro  │
│                             │
│ [Ver plano completo ⌄]      │
├─────────────────────────────┤
│ 💡 POR QUÊ                  │
│ "Aluna relatou platô de 3   │
│  semanas; unilateral para   │
│  corrigir assimetria."      │
├─────────────────────────────┤
│ ✅ Volume dentro da faixa   │
│ ✅ Sem conflito com lesão   │
│ ✅ Equipamento disponível   │
├─────────────────────────────┤
│                             │
│ ┌───────────────────────┐   │
│ │   ✓ Aprovar e enviar  │   │
│ └───────────────────────┘   │
│ [✎ Ajustar]  [✕ Descartar]  │
│                             │
│    swipe → próximo          │
└─────────────────────────────┘
Diff resumido, nunca o plano inteiro. Três símbolos: ═ igual, ▲ aumentou, ⚠ trocou. O coach lê em 5 segundos. Navegação por swipe entre pendências — vira um fluxo tipo triagem, não uma tarefa.

C3. Criar plano com IA (conversacional, não formulário)
┌─────────────────────────────┐
│ ✕   Novo treino — Ana P.    │
├─────────────────────────────┤
│ 🤖 Vou usar da ficha dela:  │
│    Hipertrofia · 4×/semana  │
│    Ombro D sensível         │
│    12 semanas de histórico  │
├─────────────────────────────┤
│ O que você quer?            │
│                             │
│ ┌─────────┐ ┌─────────────┐ │
│ │Continuar│ │ Novo ciclo  │ │
│ │ ciclo   │ │             │ │
│ └─────────┘ └─────────────┘ │
│ ┌─────────┐ ┌─────────────┐ │
│ │Deload   │ │ Do zero     │ │
│ └─────────┘ └─────────────┘ │
├─────────────────────────────┤
│ Ajustes (opcional)          │
│ Divisão   ABC ⌄             │
│ Duração   60 min ⌄          │
│ Foco      Posterior ⌄       │
│                             │
│ 🎤 "Aumenta volume de costas│
│    e tira exercício de ombro│
│    acima da cabeça"         │
│                             │
│ ┌─────────────────────────┐ │
│ │   🤖 Gerar rascunho     │ │
│ └─────────────────────────┘ │
│ ~15s · consome 1 crédito    │
└─────────────────────────────┘
Entrada por voz é o desbloqueio real aqui. O coach fala em 8 segundos o que digitaria em 2 minutos — e você já tem Whisper rodando no apps/server. Reaproveitamento direto de infra que existe.

Sempre mostrar custo/crédito antes de gerar: o coach precisa entender o consumo, e isso protege sua margem no contrato B2B.

C4. Ajuste rápido no salão
┌─────────────────────────────┐
│ ‹  Ana Paula · Treino B     │
│    ⚡ Ajuste rápido          │
├─────────────────────────────┤
│ Puxada frontal              │
│ 4×8-10 · 40kg               │
│ [− 2,5] [+ 2,5]  [Trocar]   │
├─────────────────────────────┤
│ Remada curvada              │
│ 4×8-10 · 42,5kg  ✏ alterado │
│ [− 2,5] [+ 2,5]  [Trocar]   │
├─────────────────────────────┤
│ Rosca direta                │
│ 3×12 · 12kg                 │
│ [− 2,5] [+ 2,5]  [Trocar]   │
├─────────────────────────────┤
│ 💬 Nota para a aluna        │
│ [🎤 Gravar áudio]           │
├─────────────────────────────┤
│ ┌─────────────────────────┐ │
│ │  Salvar e avisar Ana    │ │
│ └─────────────────────────┘ │
└─────────────────────────────┘
“Trocar” abre substituições equivalentes já filtradas por grupo muscular, equipamento disponível na unidade e restrições da anamnese. Três toques resolvem o que hoje vira conversa no WhatsApp.

A nota em áudio chega para a aluna transcrita e com o player — personalização que fideliza, custo quase zero.

C5. Inbox mobile
┌─────────────────────────────┐
│ 💬 Chat    [Não lidos 12]   │
├─────────────────────────────┤
│ 🔴 Marina S.           ·2h  │
│ 📱 "o ombro doeu no…"       │
│ ─────────────────────────── │
│ 🟠 Carla M.            ·1d  │
│ 📲 🎤 0:42 → "não consegui  │
│    fazer o treino de…"      │
│ ─────────────────────────── │
│ 🟢 João P.             ·4h  │
│ ✈️ "treino feito 💪"        │
├─────────────────────────────┤
│ [📢 Mensagem em massa]      │
└─────────────────────────────┘
Áudio sempre transcrito na lista. O coach lê 12 conversas em 30 segundos em vez de ouvir 12 áudios. Esse detalhe sozinho justifica o app para muitos professores.

C6. Avaliação física (o caso de uso mais nativo de todos)
┌─────────────────────────────┐
│ ✕  Avaliação — Carla M.     │
│    ●━━━━━━━━━━  4/9 dobras  │
├─────────────────────────────┤
│                             │
│   TRICIPITAL                │
│                             │
│   ┌───────────────────┐     │
│   │  [ilustração do   │     │
│   │   ponto de medida]│     │
│   └───────────────────┘     │
│                             │
│        ┌─────────┐          │
│        │  14,5   │ mm       │
│        └─────────┘          │
│      [−0,5]   [+0,5]        │
│                             │
│   Anterior: 16,0 mm  ▼1,5   │
│                             │
│  [‹ Voltar]    [Próxima ›]  │
├─────────────────────────────┤
│ 📷 Foto de progresso        │
│ 🎤 Observação em áudio      │
└─────────────────────────────┘
Isso é impossível de fazer bem no desktop e chato no papel. O coach está com o adipômetro na mão, ao lado do aluno. Um app que preenche dobra por dobra, calcula na hora e mostra a comparação com a última avaliação é valor imediato e visível.

Ao final, gera o laudo em PDF com marca da rede e envia pelo canal do aluno — em um toque. Você já tem domain/skinfolds.ts e body-composition.ts prontos no packages/domain-core.

4. O que não vai para o app do professor
Seja rígido nisso, ou o escopo explode:

❌ Editor completo de treino com arrastar e soltar

❌ Montagem de dieta do zero, alimento por alimento

❌ Periodização de 12 semanas

❌ Financeiro, cobrança e emissão de nota

❌ Dashboard da rede e relatórios comparativos

❌ Importação em massa e configurações administrativas

Ao tocar nesses itens no celular: “Melhor no computador — enviamos o link para seu e-mail.” Honesto e evita frustração.

5. Impacto no repositório
apps/
├── server/
├── web/
├── mobile-student/          # renomeado de "mobile"
└── mobile-coach/            # ⭐ novo
    ├── app.config.ts
    ├── eas.json
    └── app/
        ├── (auth)/
        └── (tabs)/
            ├── home.tsx           # C1
            ├── alunos/
            │   ├── index.tsx
            │   └── [id]/
            │       ├── index.tsx
            │       ├── ajuste.tsx      # C4
            │       └── avaliacao.tsx   # C6
            ├── revisao.tsx             # C2
            ├── chat.tsx                # C5
            └── mais.tsx

packages/
├── mobile-core/             # ⭐ novo — compartilhado entre os dois apps
│   └── src/
│       ├── auth/
│       ├── api/             # wrapper do @fitapp/sdk
│       ├── realtime/
│       ├── components/      # Button, Card, Sheet, Chart…
│       ├── chat/            # a UI de chat é a mesma
│       ├── notifications/
│       ├── storage/
│       └── theme/
├── contracts/
├── domain-core/
└── sdk/
No apps/server, quase nada muda:

http/routes/coach-mobile.routes.ts — endpoints otimizados (payloads menores, agregados prontos)

auth.ts já distingue perfil coach/aluno — só estender escopos

Push: um tópico separado por perfil em integrations/push/

Nenhuma tabela nova, nenhum fluxo novo. É outra interface para a mesma API.

6. Notificações do professor (regras diferentes do aluno)
Evento	Regra
Mensagem de aluno	Agrupada, máx. 1 a cada 30 min
Aluno marcado urgente	Imediata
Rascunho da IA pronto	Silenciosa (badge apenas)
Aluno entrou em risco	Digest diário, 1×/dia
Compromisso na agenda	30 min antes
Resumo do dia	1×, no fim do expediente
Horário comercial configurável, com silêncio fora dele. Professor recebendo push às 23h desinstala o app na primeira semana. E ofereça “modo aula” — silêncio total por 1 hora.

7. Onde encaixar no roadmap
Não faça em paralelo com o app do aluno — você não tem banda.

Fase	Quando	Escopo
0 — Web responsivo	Junto do piloto	Inbox + perfil do aluno em leitura no navegador mobile. Resolve 70% da dor por ~1 semana de trabalho.
1 — Coach app v1	Após app do aluno estabilizar	C1 Home + C2 Revisão + C5 Inbox. ~4–6 semanas com mobile-core já pronto.
2 — Coach app v2	Fase de expansão	C4 Ajuste rápido + C6 Avaliação física + criação por IA (C3)
3 — Maturidade	Escala	Agenda, offline completo, Apple Watch para cronometrar avaliação
Comece pela fase 0 mesmo assim. Ela custa quase nada, valida se o professor realmente quer mobile, e evita você construir um app que ele abre duas vezes por mês.

8. O argumento comercial (não subestime)
Para a rede de academias, o app do professor é o que garante a adoção interna — e adoção interna é o que faz o contrato sobreviver ao primeiro trimestre. Um professor que resolve pendências entre séries, no celular, vira defensor do produto no salão. Um professor que precisa esperar chegar em casa para abrir o notebook vira o motivo pelo qual os alunos nunca receberam o plano.

Só cuide de um ponto: adicione um indicador de “tempo economizado por semana” no app do coach. É o número que convence o professor a continuar usando e a rede a expandir para as outras unidades.

