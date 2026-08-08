# Plano de Ação — Melhorias de UX, tracking e relatório (pós-teste real)

Status em 2026-08-07 (sessão de fechamento): **Etapas 1–11 em produção**
(6 TBCA reimportado e corrigido — 105 alimentos, 0 suspeitos; 7 `/treinando`;
8 `meal_logs` / `/refeicao`; redeploy + smoke parcial). Revisão de código
completa das Etapas 6-8 feita na mesma data — 2 bugs reais corrigidos
(`meal_logs` unique com NULL, `workout_sessions` corrida morta), ver seção
"Revisão de 2026-08-07 (segunda passada)" abaixo.
**UX pós-plano (mesma data):** (A) `/agua` com confirmação + botão Pronto; (C)
`/menu` em hub de 4 categorias; (D) `setMyCommands` no boot do Telegram; (B)
Coach unificado (`/coach` = Revisar | Propor ajuste; aliases
`/segundaopiniao` e `/ajustar`). Docs: `docs/comandos-aluno.md`, `docs/SETUP.md`,
`docs/ESCOPO.md`. Fix D Etapa 11 aplicado. IA: `deepseek/deepseek-v4-flash` sem
pin de provider. Criado: 2026-08-07.
Origem: teste manual real do bot pelo dono do produto (Telegram), 7 bugs + lista de
melhorias de produto discutida na mesma sessão.

**Revisão de 2026-08-07 (validação do trabalho já adiantado):** três problemas reais
encontrados e corrigidos durante a validação, nenhum deles visível em typecheck/testes
— só apareceram testando o fluxo de verdade contra o bot:
1. `repos/conversation.ts::setState` — o `jsonb_set` que preserva `lastMenuMessageId`
   (Etapa 1) devolvia `NULL` para o `draft` inteiro sempre que nem o draft novo nem o
   existente tinham essa chave ainda — o que apagaria o progresso de qualquer wizard
   em andamento. Confirmado com uma query direta antes de mexer; corrigido trocando o
   `jsonb_set` por `||` com um `CASE` que só grava a chave quando há valor real.
2. `flows/router.ts`, case `accept:terms` — `startAnamnesis(ctx, msg)` era chamado com
   o `ctx` carregado *antes* de `acceptTerms()` gravar no banco, então via
   `terms_accepted_at` ainda nulo e devolvia `welcome()` de novo em vez de abrir a
   anamnese. Bug pré-existente (não introduzido nesta rodada) — o primeiro toque em
   "Aceito" não fazia nada de útil; só o segundo (que carrega um `ctx` novo) engatava.
   Corrigido recarregando o `ctx` via `findStudentByChannel` depois de `acceptTerms`.
3. `sendProcessingStatus` (Etapa 1) estava duplicada, idêntica, em quatro arquivos
   (`photo-assessment.ts`, `meal-tracking.ts`, `strategy.ts`) — extraída para
   `flows/processing-status.ts`; e faltava nas chamadas de IA de segunda opinião
   (`continueSecondOpinion`), resumo de progresso (`aiSummary`) e consultor de macros
   (`handleMacroQuestion`) — adicionada nas três.

Verificado depois das correções: typecheck limpo, 265/265 testes, e um fluxo real via
webhook (onboarding completo de 29 perguntas → `/anamnese` mostrando resumo sem
re-perguntar identidade → edição da seção Saúde gravando versão nova preservando o
resto → `/perfil` → edição de identidade com confirmação → gravação correta) —
tudo conferido direto no banco em cada etapa, não só "não deu erro".

**Revisão de 2026-08-07 (segunda passada, código das Etapas 6-8 + redesign de
menu/Coach feito fora das minhas chamadas de ferramenta):** revisão arquivo a
arquivo de tudo que estava não commitado. Três problemas reais corrigidos:
1. **`meal_logs` — constraint unique não protegia aluno sem plano ativo.** A
   constraint da 0049 incluía `plan_id`; Postgres trata `NULL` como distinto em
   unique constraints, então todo aluno sem plano (onde `plan_id` é sempre
   `null` nesse caminho) tinha cada `upsertMealLog()` inserindo linha nova em
   vez de atualizar — inflava a % de aderência calculada em
   `summarizeMealSlotAdherence`. Corrigido com a migration `0050` (constraint
   nova ignora `plan_id`) + `repos/meal-logs.ts`. Já aplicada em produção.
2. **`workout_sessions` — tratamento de corrida morto.** `startWorkoutSession`
   tinha comentário dizendo que tratava a corrida do
   `unique(student, plan, date)`, mas fazia um `insert` simples — uma corrida
   real (duas mensagens quase simultâneas do mesmo aluno) derrubava com erro de
   banco não tratado em vez de reaproveitar a sessão já existente. Trocado
   para `upsert` com `ignoreDuplicates: true` + re-fetch do estado autoritativo.
3. **Comentários de `ai/client.ts`/`config.ts` revertidos silenciosamente** para
   "DeepInfra principal, DeepSeek fallback" — o oposto do pedido original desta
   sessão. Sem efeito em produção (env `AI_MODEL_PROVIDER_ONLY` vazia), mas
   corrigido de volta para não virar referência errada depois.

Achado mais sério, **não é bug de código, é dado ruim**: import TBCA (Etapa 6)
tinha 94% dos itens casados com o alimento errado — ver seção da Etapa 6. Os
dados foram apagados de produção; reimport fica pendente até o algoritmo de
match ser corrigido.

Verificado depois das correções: typecheck limpo, 269/271 testes (2 skip
pré-existentes), containers `server`/`worker` rebuildados e redeployados,
webhook e `setMyCommands` registrados no boot sem erro.

Convenção deste documento: cada etapa tem **estado atual** (grounded no código, não
suposição), **escopo**, **arquivos**, **schema**, **dependências**, **esforço** e
**critério de aceite**. Etapas 7 e 8, pedidas em detalhe, são as mais longas.

---

## 0. Sequenciamento e por quê

Ordenado por custo de entrega, não só por impacto — o pedido explícito foi priorizar
velocidade do bot, e a maioria dos itens baratos ataca exatamente latência percebida.

| # | Etapa | Esforço | Depende de | Situação |
|---|---|---|---|---|
| 1 | Quick wins de velocidade percebida (loading states, menu some após clique, fix `AiUnavailableError`) | 0,5 dia | — | ✅ implementada |
| 2 | Check-in: 1x/dia, retomar incompleto, água multi-registro, sono/humor | 1-1,5 dia | — | ✅ implementada |
| 3 | Relatório: investigar gráfico de peso, unificar em composição corporal, "massa livre de gordura" | 1 dia | — | ✅ implementada |
| 4 | Sugestão cruzada entre avaliações (fotos ↔ medidas ↔ dobras) | 0,5 dia | — | ✅ implementada |
| 5 | Catálogo de exercícios | 11-14 dias | — (já é o `PLANO_CATALOGO_EXERCICIOS.md`, aprovado) | ✅ Fases 1-4 + E2E + redeploy |
| 6 | Importação TBCA (biblioteca de alimentos) | 2-3 dias | — (schema já existe, é só o import) | ✅ reimportada — 105 itens, algoritmo de match corrigido |
| 7 | Registro de treino por série (carga/rep) no bot | 4-5 dias | Etapa 5 (nomes de exercício reais) | ✅ redeployada |
| 8 | Dieta por refeição (registro ligado ao plano) | 4-6 dias | Etapa 6 (macros corretos por item) recomendado, não bloqueante | ✅ redeployada |
| — | UX menu/água/Coach (pós-teste) | ~1 dia | — | ✅ água Pronto · hub 4 cats · setMyCommands · Coach unificado |
| 9 | Anamnese: parar de re-perguntar identidade, editar só o que faz sentido | 1-1,5 dia | — | ✅ implementada |
| 10 | Relatório: indicadores calculados faltando (TMB, TDEE, IMC, RCQ) + medidas sem separação completa | 1 dia | — | ✅ implementada |
| 11 | Unificação da série de peso (5 rotas → `measurements`) + `/perfil` com peso atual e inicial | 0,5-1 dia | — | ✅ implementada (Fix D aplicado) |

Itens 1-4, 9, 10 e 11 não têm dependência entre si nem com 5-8 — podem começar
imediatamente e em paralelo com o catálogo de exercícios, se quiser. A Etapa 10 tem
sobreposição de arquivo com a Etapa 3 (as duas mexem em `report-data.ts`/
`report-html.ts`) — fazer as duas na mesma leva evita dois PRs pisando um no outro.

---

## Etapa 1 — Quick wins de velocidade percebida

**Status: ✅ implementada em 2026-08-07 (sem commit).** Adapter Telegram ganhou
`sendChatAction`/`editMessageText`/`editMessageReplyMarkup` (opcionais na interface);
menu antigo dispensa botões via `lastMenuMessageId`; status imediatos antes de IA no
Coach IA (`strategy.ts`) e refeição por foto (`meal-tracking.ts`). Verificado:
typecheck 0 erros, 265 testes pass.

**Estado atual:** nenhuma chamada de IA (avaliação por foto, Coach IA, refeição por
foto, macro advisor) dá qualquer sinal de "processando" — o aluno manda a foto/pede o
ajuste e o bot fica em silêncio até a resposta chegar (a chamada de IA leva de
alguns segundos a ~20s). `AiUnavailableError` não estende `UserFacingError`, então
`toUserMessage()` troca mensagens específicas e úteis pela genérica "Tive um problema
aqui..." (**já corrigido nesta sessão, não commitado ainda**). O menu principal
(`mainMenu()`) nunca perde os botões depois de usado — a mensagem de menu antiga
continua clicável indefinidamente.

**Escopo:**
1. Enviar uma mensagem de status imediata antes de qualquer chamada de IA que
   historicamente demore mais de ~2s: avaliação por foto ("🔎 Validando a foto..."),
   avaliação corporal final ("🤖 Analisando suas 4 fotos..."), Coach IA
   ajustar dieta/treino ("🧠 Montando sua proposta..."), refeição por foto
   ("🔎 Analisando sua refeição..."). Telegram: usar `sendChatAction('typing')`
   *e* uma mensagem de texto curta — chat action sozinho é fraco para operações que
   passam de ~5s (Telegram expira o indicador).
2. Editar essa mensagem de status para o resultado final quando possível
   (`editMessageText`), em vez de mandar uma mensagem nova — evita a sensação de
   "sumiu e voltou".
3. Menu: guardar o `message_id` retornado por `sendMessage` quando a mensagem tem
   botões; ao processar a *próxima* interação daquele chat, chamar
   `editMessageReplyMarkup` removendo os botões da mensagem de menu anterior.

**Arquivos:**
- `apps/server/src/messaging/telegram.ts` — adicionar `sendChatAction`,
  `editMessageText`, `editMessageReplyMarkup` ao adapter (hoje só tem `sendMessage`).
- `apps/server/src/messaging/types.ts` — adapter interface ganha os métodos opcionais
  (WhatsApp/Evolution não têm equivalente direto a `editMessageReplyMarkup`; a
  interface deve permitir no-op nesses adapters).
- `apps/server/src/flows/photo-assessment.ts`, `flows/meal-tracking.ts`,
  `flows/strategy.ts` (Coach IA) — mandar status antes da chamada de IA.
- `apps/server/src/repos/conversation.ts` — novo campo no estado de conversa
  (`lastMenuMessageId`) ou tabela pequena separada; decidir na implementação.
- `apps/server/src/lib/errors.ts`, `apps/server/src/ai/client.ts` — fix do
  `AiUnavailableError` (já feito, ver commit pendente).

**Schema:** nenhuma migration obrigatória — `lastMenuMessageId` pode viver no JSON de
estado que `repos/conversation.ts` já usa (`conversation_states.draft` ou coluna
irmã), não precisa de tabela nova.

**Critério de aceite:** enviar uma foto de avaliação corporal mostra uma mensagem de
"validando" em menos de 1s; tocar num botão de menu antigo (de uma mensagem anterior
já "usada") não faz mais nada — os botões já não estão lá.

---

## Etapa 2 — Check-in: 1x/dia, retomar incompleto, água/sono/humor

**Status: ✅ implementada e verificada via webhook real em 2026-08-07.**
`/checkin` repetido no mesmo dia mostra o resumo + "Refazer tudo" em vez de
reabrir as 6 perguntas; um wizard abandonado no meio (inclusive um "Refazer
tudo" interrompido) é retomado exatamente no passo onde parou — a checagem de
estado em andamento tem prioridade sobre o resumo de "já completo", senão um
redo interrompido nunca conseguiria retomar (bug pego e corrigido durante o
teste real, não só no código). Água ganhou registro incremental de verdade:
nova tabela `daily_metric_logs` (migration `0044`), `/agua` com botões de
atalho (+250 ml / +500 ml / +1 L / outro valor) e, na rodada UX de 2026-08-07,
confirmação do incremento + total do dia + botão **Pronto** (volta a Hoje) —
evita o loop em que o bot só perguntava de novo “quanto adicionar”. O passo de
água do check-in mostra o total já registrado no dia (via `/agua`) para só
confirmar, em vez de perguntar do zero. Verificado ponta a ponta: onboarding
→ `/agua` acumulando 0→500→750 ml → `/checkin` usando esse total → check-in
completo → `/checkin` de novo mostrando o resumo → "Refazer tudo" → abandono
no meio → `/checkin` retomando na pergunta certa, tudo conferido direto no
banco a cada passo. Sono e humor (pergunta única por dia) já tinham sido
implementados numa rodada anterior desta sessão.

**Estado atual (antes desta implementação):** `upsertCheckin` já faz upsert por `(student_id, kind, reference_date)`
— sobrescrever no mesmo dia é seguro no banco. O problema é o *fluxo*:
`/checkin`/`menu:checkin` sempre chama `startCheckin()`, que zera o estado e começa do
zero em `checkin.diet`, mesmo se já existe um check-in completo ou parcial hoje. Água
e sono **já foram adicionados nesta sessão** (`checkin.water`/`checkin.sleep`,
commit `3f09d15`) — faltam: (a) impedir re-perguntar tudo se já tem check-in hoje,
(b) retomar de onde parou se o wizard foi abandonado no meio, (c) humor.

**Escopo:**
1. `startCheckin` consulta `checkins` por `(student_id, 'daily', hoje)` antes de
   iniciar o wizard:
   - Se completo (tem `diet_adherence_pct` e `energy_level` preenchidos — os dois
     campos obrigatórios do fluxo hoje): responder "Você já fez o check-in de hoje
     [resumo]. Quer registrar de novo (sobrescreve) ou só editar um campo?" com botões
     `Refazer tudo` / `Editar água` / `Editar sono` / `Cancelar` em vez de reabrir o
     wizard inteiro.
   - Se parcial (existe uma linha, mas algum campo obrigatório é nulo — hoje isso só
     pode acontecer se o wizard foi abandonado *depois* do primeiro `upsertCheckin`,
     o que só ocorre no fim do fluxo atual; ver nota abaixo): retomar no primeiro
     campo faltante.
   - **Nota de design:** hoje o `upsertCheckin` só é chamado uma vez, no fim do
     wizard (`case 'notes'`) — não há "meio caminho" persistido no banco, só no
     `conversation_states.draft` (que expira/se perde se o processo reiniciar). Duas
     opções: (i) manter como está e usar o próprio `getState()` para detectar "wizard
     em andamento" e retomar dali (mais simples, cobre o caso real: aluno some no
     meio e volta depois), ou (ii) persistir incrementalmente a cada passo (mais
     robusto a reinício do processo, mais trabalho). Recomendo (i) para este ciclo —
     cobre o problema relatado sem mudar o modelo de dados.
2. Humor: adicionar como pergunta opcional entre `energy` e `water` (ou reaproveitar
   a escala de energia 1-5 com emojis diferentes — decidir copy). Campo `mood` já
   existe em `checkins` (visto em `repos/tracking.ts:upsertCheckin`, coluna `mood`,
   hoje não usada por nenhum fluxo do bot).
3. Água como registro incremental ao longo do dia (não só dentro do check-in):
   - Nova tabela `daily_metric_logs` (genérica, cobre água agora e é reutilizável para
     outros incrementais no futuro): `id, student_id, metric_key text
     ('water_ml'), value numeric, logged_at timestamptz, source text
     ('checkin'|'quick_add')`.
   - `/agua` (novo comando) e botão em `/menu` → `+250ml` / `+500ml` / `+1L` /
     `Registrar outro valor` — cada toque grava uma linha e responde com o total do
     dia ("💧 750ml hoje. Faltam 1,25L pra bater a meta de 2L.").
   - `checkins.water_liters` (coluna já existente, usada pelo `HabitStreaks`) passa a
     ser calculada como a **soma do dia** de `daily_metric_logs` no momento do
     check-in, em vez de uma pergunta isolada — ou o check-in mostra o total já
     acumulado e só pergunta se faltou registrar algo. Decisão de copy a fechar na
     implementação.

**Arquivos:**
- `apps/server/src/flows/tracking.ts` — `startCheckin` (checar check-in existente),
  novo passo `checkin.mood`, ajuste do passo `checkin.water` para mostrar o
  acumulado do dia em vez de perguntar do zero.
- `apps/server/src/repos/tracking.ts` — `upsertCheckin` ganha `mood`; novo repo
  `repos/daily-metrics.ts` (`logMetric`, `sumMetricToday`).
- `apps/server/src/flows/router.ts` — comando `/agua` + `menu:water` + callbacks
  `water:add:250` etc.
- `apps/server/src/domain/progress.ts` — `computeHabitStreaks` já lê
  `water_liters`; nenhuma mudança se a coluna continuar sendo o total diário.

**Schema:** migration nova — `daily_metric_logs` (ver acima). Sem mudança em
`checkins` (colunas `water_liters`, `sleep_hours`, `mood` já existem).

**Critério de aceite:** `/checkin` duas vezes no mesmo dia não repete as 6 perguntas
na segunda vez; `/agua` com um toque registra e mostra o total do dia; `/checkin`
mostra sono e humor perguntados uma vez ao dia.

---

## Etapa 3 — Relatório: investigar gráfico de peso, unificar em composição corporal

**Status: ✅ implementada e verificada visualmente (screenshot real, não só
código) em 2026-08-07.** Investigação confirmada: as barras "malucas" eram
mesmo dado real do dono da conta testando `/peso` repetidamente em minutos
(103,0 kg → 99,0 kg → 91,0 kg no mesmo dia) — não um bug de merge. O gráfico
novo (`weightCompositionChart`, SVG cru, sem lib) une peso total (barra com
rótulo) + composição empilhada (quando há dobra em até 3 dias) + linha de
tendência conectando os topos — a mesma oscilação real agora aparece
legível, como um pico na curva, em vez de duas páginas desencontradas.
"Massa magra" virou "Massa livre de gordura" na legenda. Relatório caiu de 6
para 5 páginas (peso e composição fundidos numa só). Renderizei o relatório
de verdade contra a conta real, tirei screenshot de cada página via
Puppeteer e conferi visualmente — não só grep no HTML.

**Estado atual (antes desta implementação):** `flows/progress.ts:showReport` monta duas visualizações
separadas — `page2` (evolução de peso, `buildWeightSeries` mesclando
`checkins.weight_kg` + `measurements.weight_kg` por data) e `page3` (composição
corporal, pontos de `buildBodyComposition` casando dobras cutâneas com o peso mais
próximo em até 3 dias). `buildWeightSeries` (linha ~192 de `progress.ts`) não tem bug
óbvio de lógica na leitura do código — mescla por data, ordena, não duplica. A
hipótese mais provável para as barras "malucas" (100kg → 10kg → 90kg → 10kg) é
**dado sujo na base**, não erro de cálculo: entradas de teste (inclusive minhas,
durante a depuração desta sessão) ou digitação errada do próprio usuário durante os
testes manuais (ex.: `/peso` aceitando "10" como resposta válida a uma pergunta que
não tem contexto de unidade). Isso precisa ser confirmado antes de mexer no código.

**Escopo:**
1. **Investigar primeiro:** consultar `measurements`/`checkins` do usuário real,
   ordenado por data, e confirmar se os valores estranhos são dados reais ruins ou
   um bug de merge/unidade. Se for dado ruim: decidir se limpamos manualmente ou se
   isso vira uma regra de sanidade permanente (ex.: rejeitar entrada de peso que
   varia mais de X% do último registro sem confirmação explícita — separado, ver
   nota abaixo).
2. Remover `page2` (Evolução do peso) como página/seção isolada.
3. `page3` (Composição corporal) vira um gráfico combinado: barras = peso total por
   ponto no tempo, linha sobreposta conectando os pontos (a "curva" pedida). Cada
   barra pode manter o rótulo de peso total; a composição gordura/livre-de-gordura
   entra como o *preenchimento empilhado* da própria barra (parte inferior = massa
   livre de gordura, parte superior = massa gorda) em vez de duas séries lado a lado
   — isso é o que junta "peso total" e "composição" no mesmo gráfico sem duplicar
   informação.
4. Trocar toda ocorrência de "massa magra" por "**massa livre de gordura**" no
   relatório e em qualquer outro texto do bot que descreva esse número (avaliação
   por foto, avaliação por dobras) — a estimativa (foto ou dobras) não distingue
   massa óssea/cartilagem/água de músculo, então "magra" é uma alegação de precisão
   que não temos.

**Arquivos:**
- `apps/server/src/domain/report-data.ts` — remover `page2`/`buildWeightSeries`
  como página isolada (a função pode continuar existindo como insumo pro gráfico
  combinado); `buildBodyComposition` ganha o peso total como campo do ponto.
- `apps/server/src/domain/report-html.ts` — layout do gráfico combinado
  (Chart.js ou equivalente já usado no relatório — checar biblioteca atual antes de
  escolher a lib de barra+linha combinada).
- Busca de texto por "massa magra" em `domain/report-html.ts`,
  `flows/photo-assessment.ts`, `flows/tracking.ts` (dobras), `ai/assessment.ts` —
  trocar por "massa livre de gordura" em todos.

**Schema:** nenhuma.

**Nota separada (não faz parte desta etapa, só registrando a ideia):** se a causa raiz
for digitação errada, uma melhoria futura de baixo custo é `parseStrictMeasurementNumber`
avisar quando o valor foge muito do último registro ("Isso é 70kg a menos que seu
último peso — confirma?") antes de gravar. Não incluído no escopo desta etapa para não
misturar investigação de bug com feature nova.

**Critério de aceite:** relatório novo do usuário real não mostra mais dente-de-serra;
uma única seção mostra peso total (barra) + curva de tendência (linha) + composição;
nenhum texto do bot chama o resultado de foto/dobra de "massa magra".

---

## Etapa 4 — Sugestão cruzada entre avaliações

**Status: ✅ implementada em 2026-08-07 (sem commit).** Fim da avaliação por foto
convida medidas (`measure:anthropometric`) e reforça Pollock 7; fim da avaliação
de medidas (fora do `/peso`) convida foto (`menu:assessment`, com roteamento no
`skinfold.offer` para não cair em "não entendi"); status imediato também em
`photo-assessment.ts` ("🔎 Validando a foto..." / "🤖 Analisando suas 4 fotos...").
Verificado: typecheck 0 erros, 265 testes pass.

**Estado atual:** `measurementChoice()` oferece "Medidas antropométricas" ou
"Dobras subcutâneas" lado a lado, sem relação com a avaliação por foto
(`flows/photo-assessment.ts`); `startPhotoAssessment` não menciona medidas nem
dobras; concluir uma avaliação de qualquer tipo não sugere as outras.

**Escopo:** ao final de cada fluxo, adicionar uma linha + botão de atalho para o
que falta:
- Fim da avaliação por foto (`runPhotoAssessment`, mensagem de sucesso) → se não há
  medida recente (checar `measurements` dos últimos ~7 dias), sugerir
  "📏 Quer registrar as medidas também? Foto + medidas dá uma leitura mais completa."
  com botão `measure:anthropometric`.
- Fim de medidas antropométricas (`continueMeasure`, quando não é `/peso` isolado) →
  já oferece Pollock 7 (feito nesta sessão); adicionar também sugestão de foto se não
  há avaliação por foto recente.
- Em ambos, se não há dobra cutânea recente: uma linha fixa "💡 As dobras subcutâneas
  (Pollock 7) são o que mais aumenta a precisão dessa estimativa" — sem botão
  obrigatório, só reforço textual (dobra já tem seu próprio call-to-action logo
  depois de medidas).

**Arquivos:** `apps/server/src/flows/photo-assessment.ts`,
`apps/server/src/flows/tracking.ts` (edição pequena nos dois pontos de mensagem
final).

**Schema:** nenhuma.

**Critério de aceite:** terminar uma avaliação por foto sem medidas recentes mostra o
convite para medidas; terminar medidas sem foto recente mostra o convite para foto;
nenhum dos dois é obrigatório para fechar o fluxo.

---

## Etapa 5 — Catálogo de exercícios

Plano completo em **`PLANO_CATALOGO_EXERCICIOS.md`** (raiz do repo) — não duplico o
raciocínio aqui, só o status real de implementação desta sessão.

**Status: ✅ concluída em 2026-08-07.** Fases 1-4 commitadas (`af4b21f`), migrations
0045-0048 aplicadas em produção (66 exercícios / 137 músculos), E2E real na conta
do Henrique: plano `eb667208-234e-4529-ae03-9e65a03f30c8` com 22 exercícios, todos
com `exercise_id` do catálogo e nome oficial. Redeploy com fix de
`getExercisesByIds` (Drizzle + `= ANY` com array JS). Escopo confirmado pelo dono:
manter ~66 curados (sem expandir p/ 150-200), sem vídeo nesta entrega, rota no
namespace do aluno.

**O que foi feito:**
- **Fase 1 (banco)** — `db/migrations/0045_exercise_catalog.sql`: tabelas
  `muscle_groups` (15 grupos), `exercise_sources`, `exercises`, `exercise_muscles`
  (1 primário + N secundários por exercício, com índice único parcial garantindo
  só um primário), `exercise_media`; enums `exercise_movement_pattern`,
  `exercise_difficulty`, `exercise_muscle_role`, `exercise_media_type`,
  `exercise_image_status` (pra Fase pós-MVP de imagem, ainda não implementada);
  `workout_sets.exercise_id` (nullable, FK) pra Etapa 7 poder referenciar exercício
  real. RLS habilitado sem policy, mesmo padrão de todas as tabelas criadas depois
  da 0026 (backend usa conexão de serviço, não há policy de coach porque o painel
  de coach não existe mais). Aplicada e verificada: `muscle_groups` com 15 linhas,
  `exercise_sources` com 1 (`fitapp-core`).
- **Fase 2 (seed) — decisão de escopo consciente, diferente do plano original:**
  em vez dos "150-200 exercícios" do `PLANO_CATALOGO_EXERCICIOS.md`, curei **66
  exercícios reais e corretos** cobrindo todos os padrões de movimento (agachamento,
  dobradiça de quadril, empurrar/puxar horizontal e vertical, avanço, carregada,
  core, isolamento, cardio, mobilidade) — decisão de qualidade sobre quantidade
  arbitrária, seguindo o próprio princípio do plano ("dados de fitness não podem
  ser inventados de memória sem curadoria"). Fonte em
  `data/exercises/fitapp-core.mjs` (mirror editável), gerador
  `scripts/generate-exercise-seed.mjs` produz `db/migrations/0046_exercise_seed.sql`
  a partir dele — não editar a migration à mão, editar o `.mjs` e rodar o script
  de novo (só antes da migration ainda não aplicada em produção). Achei e corrigi
  um erro de categorização meu mesmo durante a curadoria: 16 exercícios de
  isolamento (rosca, tríceps pulley, cadeira extensora, elevação lateral,
  panturrilha, abdução/adução de quadril) tinham entrado com
  `movement_pattern='core'`, errado — o enum original do plano não previa uma
  categoria "isolamento" (só squat/hinge/push/pull/lunge/carry/core/cardio/
  mobility). Corrigido com duas migrations separadas (Postgres não deixa usar um
  valor de enum novo na mesma transação que o cria):
  `0047_exercise_pattern_isolation.sql` (`ALTER TYPE ... ADD VALUE 'isolation'`) +
  `0048_recategorize_isolation_exercises.sql` (`UPDATE` dos 16 códigos). Verificado
  no banco: 66 exercícios, 137 mapeamentos de músculo, 0 exercícios com mais de um
  músculo primário, distribuição final por padrão confere (isolation=16, core=7,
  os outros batem com a curadoria original).
  **Deliberadamente fora do escopo desta sessão:** importação de vídeo do PDF do
  Leandro Twin (`scripts/import-videos-leandro-twin.mjs` do plano original) — não
  tenho acesso pra baixar/parsear esse PDF real, então nenhum `video_url` foi
  populado. Todo exercício tem `video_url = null` por enquanto; o botão "Precisa de
  ajuda com este exercício?" do app mobile não tem o que mostrar até isso ser feito
  separadamente.
- **Fase 3 (backend)** — `apps/server/src/repos/exercises.ts` (lookup por nome/
  alias, `listExerciseCandidates` com filtro de músculo/equipamento/dificuldade/
  contraindicação, `getExercisesByIds`, `catalogIsEmpty`); `domain/exercises.ts`
  (`pickCandidates`, cobertura balanceada entre grupos musculares — testado em
  `domain/exercises.test.ts`); contratos novos em `packages/contracts/src/index.ts`
  (`exerciseSchema`, `exerciseMuscleGroupSchema`, `exerciseSourceSchema`,
  `exerciseSearchParamsSchema`, `exerciseListResponseSchema`); rota
  `GET /student/exercises?q=&muscle=&equipment=` em `api/student.ts` — registrada
  no namespace do **app do aluno** (`requireStudent`), não no `/api` de coach como
  o plano original sugeria, porque o painel de coach está inacessível desde a
  Fase 2 (auth quebrada, tabela `coaches` removida) — não faz sentido adicionar
  rota nova atrás de autenticação que não funciona.
- **Fase 4 (IA ancorada)** — `WORKOUT_SYSTEM_PROMPT` e `buildWorkoutPrompt`
  (`ai/prompts.ts`) passam a exigir `exercise_id` escolhido de uma lista de
  candidatos injetada no prompt (`CANDIDATOS_EXERCICIOS`); `generateWorkoutPlan`
  (`ai/generate.ts`) bloqueia a geração com erro claro se o catálogo estiver vazio
  (`catalogIsEmpty()`), busca até 200 candidatos, valida que **todo** `exercise_id`
  devolvido pela IA existe na lista de candidatos (falha retryable se não —
  `AiUnavailableError` "A IA escolheu um exercício fora do catálogo"), e
  sobrescreve `name`/`equipment`/`instructions`/`video_url` de cada exercício com o
  dado oficial do catálogo antes de salvar o plano — mesmo que a IA escreva o nome
  ligeiramente diferente, o que fica salvo é sempre o nome real do catálogo.
  `sanitizeWorkoutOutput` (`ai/schemas.ts`) preserva `exercise_id` através da
  sanitização (antes descartava tudo que não fosse name/sets/reps/rest_s/notes).
  `planSession()` (`api/student.ts`, usada por `GET /student/today`) devolve os
  campos novos (`exerciseId`, `equipment`, `instructions`, `videoUrl`) quando
  presentes — planos antigos/templates sem esses campos continuam funcionando
  normalmente (tudo opcional no contrato).
  **Deliberadamente fora do escopo:** revalidação de `exercise_id` no `PATCH
  /api/plans/:planId` (edição de plano pelo painel de coach) — não mexido porque
  esse painel está inacessível em produção (mesma razão da rota ficar no
  namespace do aluno); botão "Precisa de ajuda?" no app mobile — não tem
  `video_url` pra mostrar ainda (ver Fase 2).

**Pós-MVP (fora desta entrega, esperado):** geração automática de imagem do
`PLANO_CATALOGO_EXERCICIOS.md`; importação de vídeo (Leandro Twin / URLs).

---

## Etapa 6 — Importação TBCA (biblioteca de alimentos)

**Status: ✅ reimportada e corrigida em produção (2026-08-07).** O seed original
(53 itens, 86 linhas em `food_composition_items`) tinha 94% dos itens casados com
pratos *compostos* em vez do alimento puro (ver histórico abaixo) — foi apagado e
o script reescrito do zero.

**Causa raiz encontrada:** a busca do próprio site do TBCA faz *substring
literal* contra o nome já formatado do item (com vírgulas). Uma query de duas
palavras como "azeite de oliva" nunca batia com o item canônico
`"Azeite, oliva, Brasil"` (a vírgula quebra a frase contígua), mas batia fácil
com `"Salada, folhas, c/ azeite de oliva, c/ sal"` (frase contígua, sem vírgula
no meio) — pratos compostos venciam por construção do próprio mecanismo de busca
do TBCA, não por acaso do scraper.

**Fix (`scripts/import-tbca-curated.mjs`, reescrito):**
1. Query = só o substantivo-base (`"frango"`, não `"peito de frango grelhado"`)
   **+** o filtro de categoria nativo do TBCA (`cmb_tipo_alimento`): 65 = in
   natura, 66 = ingrediente processado, 67 = pronto para consumo, 70 = preparo
   simples. Pratos compostos vivem em outras categorias (68 preparação, 83
   refeições completas, fast food) e somem quase por completo do pool já nessa
   filtragem — confirmado testando ~50 buscas ao vivo contra o site antes de
   reescrever o script.
2. Dentro do pool filtrado: exige que a palavra-base apareça como **palavra
   inteira** (não substring solta — era isso que fazia "maçã" bater em
   "macadâmia") em algum lugar do nome, e que a cabeça do nome não seja uma
   palavra de prato composto (blocklist: salada, sanduíche, sopa, lasanha etc.).
3. Checagem de plausibilidade: cada item resolvido tem uma faixa de kcal/100g
   esperada curada manualmente; fora da faixa vira "suspeito" e não entra no
   seed sem revisão (pegou, por exemplo, um "Feijão, preto, drenado" do próprio
   TBCA com 13% de umidade — perfil de grão cru, não cozido — erro de cadastro
   do TBCA, não do scraper).

**Resultado:** 105 alimentos curados (cobrindo cereais, leguminosas, carnes,
peixes, ovos, laticínios, óleos/gorduras, oleaginosas, frutas, vegetais,
tubérculos, açúcares/doces e condimentos comuns na dieta BR), **105/105
resolvidos, zero suspeitos** na rodada final — confirmado manualmente que os
casos catastróficos do seed anterior agora batem certo (azeite de oliva → 900
kcal, manteiga → 776 kcal, maçã → não mais macadâmia, leite integral → 62 kcal,
frango peito grelhado → 150 kcal). `ai/meal.ts` usa esse dado só como anotação
informativa (`foodCompositionMatch`, não sobrescreve kcal/macros exibidos);
`generateDietPlan` ainda não consome a tabela (mesmo estado de antes, não é
regressão desta correção).

**Reuso futuro:** para adicionar mais alimentos, só acrescentar entradas no
array `FOODS` do script e rodar `node scripts/import-tbca-curated.mjs` de novo —
o upsert é por `(source_code, external_code)`, então itens já importados só são
atualizados, nunca duplicados; não precisa remover os antigos da lista nem
rodar em modo especial.

**Estado anterior (histórico):** `food_composition_sources` já tinha `tbca`;
itens vazios até o import.

**Escopo:**
1. Obter o dataset oficial da TBCA/USP (formato público — geralmente planilha/CSV de
   domínio público para pesquisa; confirmar licença de uso antes de importar em
   produção).
2. `scripts/import-tbca.mjs` — parser do arquivo oficial → `food_composition_items`
   (nome, nome normalizado, kcal/proteína/carbo/gordura por 100g, e demais colunas
   que a tabela já tiver — checar `db/migrations` da criação de
   `food_composition_items` para o schema exato antes de escrever o importer).
3. Ligar `ai/meal.ts` (análise de refeição por foto) e `ai/generate.ts` (geração de
   dieta) para consultar o catálogo em vez de estimar macros livremente — mesmo
   princípio da Etapa 5 aplicado a alimentos: reduz variância da IA e economiza
   tokens (menos "explicação" de macro, mais "escolha entre estes N itens
   candidatos").

**Arquivos:**
- `scripts/import-tbca.mjs` (novo).
- `apps/server/src/repos/food-composition.ts` — provavelmente já suficiente; checar
  se precisa de busca por similaridade de nome (fuzzy match) para a IA encontrar o
  item certo a partir de uma descrição livre.
- `apps/server/src/ai/meal.ts`, `apps/server/src/ai/generate.ts` — prompt passa a
  receber candidatos do catálogo, mesmo padrão da Fase 4 do plano de exercícios.

**Schema:** nenhuma migration nova esperada (estrutura já existe) — só validar se
todas as colunas necessárias para os macros que o bot já promete (kcal, proteína,
carbo, gordura, e os micronutrientes que `0035_meal_photo_micronutrients.sql`
sugere que já são rastreados em refeição por foto) existem em
`food_composition_items`. Confirmar isso é o primeiro passo da etapa.

**Critério de aceite:** consulta por nome de alimento comum (ex. "arroz branco
cozido") retorna um item do catálogo com macros; geração de dieta nova cita itens
existentes no catálogo, não inventa livremente.

---

## Etapa 7 — Registro de treino por série (carga/reps) no bot

**Status: ✅ implementada e redeployada (2026-08-07), aguardando smoke
`/treinando` no bot.** Decisão: bloquear sessão sem plano ativo; gravação **direta**
em `workout_sessions`/`workout_sets` (a RPC mobile exige `auth_user_id` e nenhum
aluno do Telegram tem). Comandos: `/treinando` + `menu:workout_session` (“Estou
treinando”); `/treino` continua só mostrando o plano.

Arquivos novos: `repos/workout-sessions.ts`, `flows/workout-session.ts`.
Router/menu atualizados.

### 7.1 — O que já existe (não mexer, só reaproveitar)

- **Tabelas** (`db/migrations/0017_student_identity_and_workout.sql`):
  - `workout_sessions`: `id, student_id, plan_id, session_key, session_date, status
    ('in_progress'|'completed'), started_at, completed_at` — únicidade por
    `(student_id, plan_id, session_date)`, ou seja, **uma sessão por dia por plano**
    já é garantida no banco.
  - `workout_sets`: `id, session_id, exercise_index, set_index, weight_kg, reps,
    completed_at, operation_id` — únicidade por `(session_id, exercise_index,
    set_index)` e por `operation_id` (idempotência: reenviar a mesma operação não
    duplica).
- **RPC de escrita**: `apply_student_workout_operation(p_student_id, p_operation_id,
  p_payload, p_request_hash)` — recebe uma "operação" (`action`: `start`|`set`|
  `complete`) e aplica com idempotência via `student_operation_records`. Chamada
  hoje só por `POST /student/workouts/operations`
  (`apps/server/src/api/student.ts:391`).
- **Contrato** (`packages/contracts/src/index.ts:574`): `workoutOperationRequestSchema`
  já define exatamente os três tipos de operação e a validação de cada um (`start`
  exige `planId`+`sessionKey`+`sessionDate`; `set` exige `sessionId`+
  `exerciseIndex`+`setIndex`+`weightKg`+`reps`).
- **Leitura do dia**: `planSession()` (`api/student.ts:94`) já resolve, a partir do
  plano ativo de treino e da data, qual sessão do plano toca hoje (`sessions[weekday
  % sessions.length]`) e lista os exercícios dela; `sessionState()`
  (`api/student.ts:115`) já busca a sessão + séries já registradas do dia.

Ou seja: a Etapa 7 **não precisa de migration nova para o registro em si**. A única
mudança de schema necessária é a que a Etapa 5 já prevê —
`workout_sets.exercise_id uuid NULL REFERENCES exercises(id)` — para que uma série
aponte para um exercício nomeado do catálogo, não só um índice posicional dentro do
JSON do plano daquele dia.

### 7.2 — O que falta construir

**a) Camada de flow do bot** (`apps/server/src/flows/workout-session.ts`, novo):
chama as mesmas funções internas que a rota HTTP usa (ou a própria RPC diretamente
via `db.rpc`, sem precisar de HTTP — o bot já roda no mesmo processo/servidor) em vez
de duplicar a lógica de leitura/escrita.

**b) Fluxo conversacional** — proposta de sequência:

1. **`/treino` ou `menu:workout_session`** ("Estou treinando agora" / "Registrar meu
   treino de hoje" — usar os dois como sinônimo do mesmo comando, o texto exato do
   pedido do usuário):
   - Busca plano ativo de treino + sessão do dia (`planSession`). Sem plano de
     treino ativo → "Você ainda não tem um treino ativo. Manda /planos ou peça pro
     seu Coach IA gerar um." Sem sessão pra hoje (ex. dia de descanso no plano) →
     avisa e oferece registrar mesmo assim como treino avulso (fora do escopo do
     plano — decisão de produto: permitir treino "livre" sem plano? Recomendo
     permitir, é comum o aluno treinar algo fora do plano).
   - Se já existe `workout_sessions` `completed` pra hoje: "Você já concluiu o
     treino de hoje ([resumo: N séries, tal exercício]). Quer abrir de novo pra
     ajustar alguma série?" — não bloqueia, mas não finge que é a primeira vez.
   - Se não existe sessão: chama a operação `start` (`session_key`, `session_date`
     de hoje), cria a sessão, mostra a lista de exercícios do dia com séries
     planejadas ("Supino reto — 4 séries de 8-12 reps") e pergunta por qual
     exercício começar (botões, um por exercício + "Concluir treino").
2. **Por exercício escolhido** — pergunta modo de preenchimento primeiro:
   - Botão `Mesma carga/rep pra todas as séries` → pergunta carga (kg) e reps uma
     vez, aplica para as N séries planejadas daquele exercício num único lote
     (N chamadas de operação `set`, mesmo `exercise_index`, `set_index` 0..N-1,
     mesma carga/rep — ou uma única chamada em lote se decidirmos estender o
     contrato para aceitar múltiplas séries de uma vez; ver nota de contrato
     abaixo).
   - Botão `Série por série` → pergunta carga+reps da série 1, depois 2, etc.,
     confirmando cada uma antes de avançar ("✅ Série 1: 60kg × 10 — próxima
     série:").
   - Depois de completar as séries do exercício, volta pra lista de exercícios
     (marcando visualmente os já feitos) e pergunta o próximo.
3. **`Concluir treino`** — chama operação `complete`; se alguma série planejada não
   foi preenchida, avisa mas não bloqueia ("Faltou registrar 2 séries de Agachamento
   — tudo bem, só um aviso.") — treino incompleto é dado real, não erro.
4. **Cancelar/sair no meio**: `/cancelar` já existe globalmente no roteador
   (`route()`, linha ~99) e limpa o estado — a sessão em `workout_sessions` fica
   `in_progress` (não perdida), e `/treino` de novo retoma de onde parou (via
   `sessionState`, que já lista séries já gravadas).

**c) Nota de contrato — operação em lote.** O contrato atual
(`workoutOperationRequestSchema`) só aceita uma série por chamada (`action: 'set'`).
Para "mesma carga pra todas as séries" com um clique, dá pra: (i) o *flow do bot*
simplesmente chamar a RPC N vezes em sequência (mais simples, reaproveita 100% do
que já existe, sem tocar em contratos/rotas usadas pelo mobile), ou (ii) estender o
contrato com uma ação nova `action: 'set_batch'` que aceita um array de séries
(mais eficiente, mas mexe em código compartilhado com o app mobile e exige
migração de contrato coordenada). **Recomendo (i)** para este ciclo — o volume de
séries por exercício é pequeno (tipicamente 3-5), não há ganho de performance real
em fazer em lote, e evita risco de regressão no app mobile.

**d) Evolução/carga ao longo do tempo** (parte do pedido "acompanhar evolução,
carga, rep"): consulta de leitura nova, não escrita —
`apps/server/src/repos/workout-history.ts` (novo): "última vez que fiz Supino reto,
qual foi a carga/reps" — usada tanto para mostrar ao aluno quanto para eventualmente
sugerir progressão de carga (fora de escopo desta etapa; só a consulta histórica
entra agora, sugestão automática de progressão é uma etapa futura). Superfície no
bot: ao perguntar carga de um exercício, mostrar "Última vez: 60kg × 10" como
contexto, sem forçar nada.

**Arquivos:**
- `apps/server/src/flows/workout-session.ts` (novo) — fluxo completo acima.
- `apps/server/src/flows/router.ts` — comando `/treino`, `menu:workout_session`,
  callbacks de exercício/série.
- `apps/server/src/repos/workout-history.ts` (novo) — leitura de séries passadas
  por `exercise_id`.
- `apps/server/src/flows/menu.ts` — novo item de menu.
- Reaproveita sem alterar: `db.rpc('apply_student_workout_operation', ...)`,
  `workoutOperationRequestSchema`, `workout_sessions`/`workout_sets`.

**Schema:** só a coluna já prevista na Etapa 5
(`workout_sets.exercise_id uuid NULL REFERENCES exercises(id)`, migration `0039` do
plano de catálogo) — nenhuma migration nova exclusiva desta etapa.

**Dependência dura:** Etapa 5 (catálogo) precisa estar com Fase 1-3 prontas — sem
`exercise_id`, o fluxo teria que continuar referenciando exercício por índice
posicional cru do plano do dia, o que é frágil (se o plano for regenerado, os
índices mudam e o histórico de série vira lixo). Dá pra fazer sem, mas não
recomendo.

**Critério de aceite:** `/treino` num dia com plano ativo mostra os exercícios do
dia; registrar uma série grava em `workout_sets` com `operation_id` único; reenviar
o mesmo toque de botão não duplica série (idempotência); "mesma carga pra todas"
aplica a carga em todas as séries do exercício com um único preenchimento;
`Concluir treino` marca a sessão como `completed`; `/treino` de novo no mesmo dia
mostra o resumo em vez de recomeçar do zero.

---

## Etapa 8 — Dieta por refeição (registro ligado ao plano)

**Status: ✅ implementada no código e redeployada (2026-08-07).** Migration
`0049_meal_logs.sql` aplicada; containers `server`/`worker` rebuildados. Smoke no
Telegram ainda a cargo do dono do produto (`/refeicao`, lembrete opt-in, check-in).
`/refeicao` / menu perguntam o slot do plano, permitem toque sem foto
(conforme / outra coisa / não comi) ou foto opcional; lembrete proativo
`meal_reminder` só com opt-in na anamnese; check-in sugere % a partir dos logs;
relatório PDF ganha tabela por refeição. Planos novos/importados recebem
`slot_key` via `ensureMealSlotKeys`.

### Contexto (o que existia antes)

Ao contrário da Etapa 7, aqui **não existia infraestrutura pronta para reaproveitar**
— `meal_photos` (`db/migrations/0024_meal_photos.sql`) era uma tabela
completamente solta: guarda a análise de uma foto (itens detectados, kcal/macros
estimados em faixa) sem qualquer referência a *qual refeição do plano* ela
representava. `plans.content.meals[]` (schema `aiDietMealSchema`) tem `name`
("Café da manhã", "Almoço"...), `time` opcional, `items[]` — mas nenhuma delas tinha
um identificador estável. O check-in
grava `diet_adherence_pct` como um único número 0-100 auto-reportado por dia — sem
nenhuma ligação com o que foi de fato comido.

### 8.1 — Decisões de produto (fechadas)

1. Toque sem foto **e** foto opcional.
2. Substituição (“comi outra coisa”) permitida.
3. Lembrete de refeição **opt-in** (anamnese, default NÃO).

### 8.2 — Schema (entregue)

Ver `db/migrations/0049_meal_logs.sql`. `slot_key` em `meals[]` preenchido no
sanitize/import.

*(Spec detalhada original mantida abaixo como referência de desenho.)*

### Spec original (referência)

Ao contrário da Etapa 7, aqui **não existia infraestrutura pronta** —
hoje `meal_photos` era solta sem ligação ao plano. O desenho abaixo foi o guia
da implementação acima.

Duas perguntas de produto que mudam o desenho técnico — recomendo decidir antes de
eu escrever a migration:

1. **Toda refeição precisa ser fotografada, ou o aluno pode "marcar como feita" sem
   foto?** Se só foto conta, o registro fica mais rico (macros reais estimados) mas
   mais fricção (nem toda refeição em casa rende foto boa). Recomendo permitir os
   dois: foto (análise por IA) *ou* toque simples "Comi conforme o plano" /
   "Não comi isso" — cobre o caso realista de quem não vai fotografar seis
   refeições por dia todo dia.
2. **Que uma refeição fotografada seja exatamente a planejada é obrigatório, ou o
   aluno pode registrar "comi outra coisa"?** Recomendo sempre permitir substituição
   — é dado real (rotina não é perfeita) e o valor do produto está em *saber* que
   houve substituição, não em impedir.

O plano abaixo assume as respostas recomendadas (permitir toque sem foto; permitir
substituição registrada). Se a decisão for diferente, o fluxo do passo 8.3 muda, mas
o schema do passo 8.2 continua servindo para os dois casos.

### 8.2 — Schema novo

Nova tabela `meal_logs` (registro do dia, independente de ter foto ou não):

```sql
create table public.meal_logs (
  id                uuid primary key default gen_random_uuid(),
  student_id        uuid not null references public.students(id) on delete cascade,
  plan_id           uuid references public.plans(id) on delete set null,
  meal_slot_key     text not null,        -- ver nota de identificador estável abaixo
  meal_name         text not null,        -- nome da refeição no momento do registro (histórico não quebra se o plano mudar depois)
  reference_date    date not null,
  status            text not null check (status in ('as_planned', 'substituted', 'skipped')),
  meal_photo_id     uuid references public.meal_photos(id) on delete set null,
  notes             text,
  logged_at         timestamptz not null default now(),
  unique (student_id, plan_id, meal_slot_key, reference_date)
);
```

**Identificador estável de refeição (`meal_slot_key`):** hoje `plans.content.meals[]`
não tem id. Duas opções: (i) usar o índice posicional do array como chave
(`"meal-0"`, `"meal-1"`...) — simples, mas quebra se o plano for regenerado com
refeições em ordem diferente; (ii) adicionar um `slug` estável por refeição no
momento em que o plano é gerado/importado (ex. derivado do nome:
`"cafe-da-manha"`, com desambiguação se repetir) e gravar esse slug dentro de cada
objeto de `meals[]`. **Recomendo (ii)** — é a diferença entre "histórico de
aderência sobrevive a replanejamento" e não. Isso implica uma mudança pequena em
`aiDietMealSchema` (campo `slot_key` opcional na geração, preenchido
automaticamente se ausente) e no gerador de dieta (`ai/generate.ts`) e na
importação de estratégia (`flows/strategy-import.ts`) para sempre gravar o slug.

`meal_photos` ganha uma coluna nova:
```sql
alter table public.meal_photos add column meal_log_id uuid references public.meal_logs(id) on delete set null;
```
(nullable — uma foto pode continuar existindo solta, tipo "só quero saber os macros
disso" sem estar registrando adesão a um plano; isso já é possível hoje e não deveria
deixar de ser).

### 8.3 — Fluxo conversacional

**a) Ponto de entrada por horário (proativo, reaproveita o agendador que já existe
para lembretes — `jobs/scheduler.ts`):** no horário de cada refeição do plano ativo
(`meals[].time`, quando presente) ou em horários-padrão razoáveis (quando `time`
está ausente), o bot manda: "🍽️ Hora do Almoço (frango grelhado + arroz + salada,
conforme seu plano). Como foi?" com botões `📸 Mandar foto` / `✅ Comi conforme o
plano` / `🔁 Comi outra coisa` / `❌ Não comi essa refeição`.
  - Isso é **novo território de notificação proativa** — checar se o aluno tem
    `wants_*` equivalente pra refeição (hoje só existe `wants_weight_reminder` e
    `wants_weekly_summary`) ou se cai dentro de uma preferência geral de lembretes.
    Decisão de produto a confirmar: notificação de refeição é opt-in por padrão ou
    opt-out?

**b) Ponto de entrada reativo (`/refeicao`, `menu:meal`, fluxo hoje existente):**
antes de pedir a foto, se há um plano de dieta ativo, perguntar **qual refeição**
isso é (botões com as refeições do plano de hoje que ainda não foram registradas +
"Nenhuma dessas / fora do plano"). Isso substitui o comportamento atual, que vai
direto pra "manda a foto" sem contexto nenhum.
  - Se o aluno não tem plano de dieta ativo: comportamento atual sem mudança (só
    estimativa de macro, sem `meal_log`).

**c) Depois da foto analisada** (`continueMealPhoto`, hoje): grava `meal_photos`
como já faz, e adicionalmente cria/atualiza o `meal_log` do slot escolhido em (a)
ou (b) com `status = 'as_planned'` (se os itens detectados batem razoavelmente com
o planejado — comparação best-effort, não bloqueante, só decorativa por enquanto)
ou `'substituted'` (se claramente diferente, ou se o aluno já tinha indicado "comi
outra coisa" antes de mandar a foto).

**d) Toque simples sem foto** ("✅ Comi conforme o plano" / "❌ Não comi essa
refeição"): grava `meal_log` direto, sem passar por IA nem por `meal_photos` —
zero custo de IA, resposta instantânea.

**e) Aderência por refeição vira insumo real do check-in e do relatório:**
`dietAdherencePct` do check-in diário deixa de ser só auto-reportado por botão —
quando existem `meal_logs` do dia, o check-in pode *sugerir* o percentual calculado
(refeições `as_planned` / total de refeições do dia) em vez de perguntar do zero,
com opção de o aluno ajustar. `domain/report-data.ts` (relatório semanal/mensal)
ganha uma seção de aderência por refeição (ex. "Café da manhã: 90% dos dias
conforme o plano; Jantar: 40%") — muito mais acionável para o coach/IA do que um
único número diário.

**Arquivos:**
- `db/migrations/00XX_meal_logs.sql` (novo) — tabela + coluna em `meal_photos`.
- `apps/server/src/repos/meal-logs.ts` (novo) — CRUD + agregação de aderência por
  slot.
- `apps/server/src/flows/meal-tracking.ts` — reescrever `startMealPhoto` (pergunta
  o slot antes da foto) e `continueMealPhoto` (grava o `meal_log`); novos handlers
  para os botões sem foto.
- `apps/server/src/flows/router.ts` — callbacks novos (`meal:slot:<key>`,
  `meal:status:as_planned`, etc.).
- `apps/server/src/jobs/scheduler.ts` — job novo de lembrete por horário de
  refeição (se a decisão de produto em 8.3.a for "sim, proativo").
- `apps/server/src/flows/tracking.ts` — `checkin.diet` passa a pré-preencher a
  partir de `meal_logs` do dia quando existirem.
- `apps/server/src/domain/report-data.ts`, `report-html.ts` — seção de aderência
  por refeição.
- `packages/contracts/src/index.ts` — `aiDietMealSchema` ganha `slot_key`
  opcional.
- `apps/server/src/ai/generate.ts`, `apps/server/src/flows/strategy-import.ts` —
  gerar/preencher `slot_key` ao criar/importar um plano de dieta.

**Schema:** migration nova (`meal_logs` + coluna em `meal_photos`) — detalhada em
8.2.

**Dependências:** nenhuma dura. Funciona melhor com a Etapa 6 (catálogo TBCA) porque
a comparação "bateu com o planejado" fica mais confiável quando os itens do plano e
os itens detectados na foto vêm do mesmo vocabulário de alimentos — mas pode ser
implementada antes, com a comparação em modo best-effort por nome livre.

**Critério de aceite:** `/refeicao` com plano de dieta ativo pergunta qual refeição
antes de pedir a foto; existe um caminho sem foto para marcar uma refeição como
feita/pulada; o relatório mostra aderência separada por refeição, não só um número
diário agregado.

---

## Etapa 9 — Anamnese: parar de re-perguntar identidade

**Status: ✅ implementada em 2026-08-07 (sem commit).** `/anamnese` de quem já
completou abre resumo + menu de seções (`anamnesis-edit.<sectionId>`);
`finishAnamnesisEdit` grava versão N+1 copiando a anterior e sobrescrevendo só a
seção (não toca `students` nem grava peso); identidade editável só via `/perfil`
("✏️ Editar identidade", confirmação S/N). Verificado: typecheck 0 erros, 265
testes pass.

**Estado atual:** `router.ts` trata `/anamnese`/`menu:anamnesis` de forma diferente
de `/start` — `/start` já checa `hasCompletedAnamnesis()` antes de chamar
`startAnamnesis` (`flows/onboarding.ts:26-35`), mas o handler de `/anamnese`
(`flows/router.ts:166-167`) chama `startAnamnesis(ctx, msg)` direto, sem essa
checagem. `startAnamnesis` sempre começa em `nextStep({})`, ou seja, sempre no
primeiro step (`full_name`) — isso reabre as 20+ perguntas do zero, incluindo nome,
data de nascimento e sexo, mesmo para quem já tem anamnese completa.

`ANAMNESIS_STEPS` (`flows/anamnesis.ts:120`) já separa dois grupos, via
`splitAnswers()` (`flows/anamnesis.ts:479`):
- **`STUDENT_FIELDS`** (grava direto em `students`, versão única, não deveria ser
  re-perguntado por rotina): `full_name`, `birth_date`, `sex`, `height_cm`. Mais
  quatro campos de preferência que são legitimamente editáveis a qualquer momento
  (`checkin_cadence`, `reminder_hour`, `communication_tone`,
  `wants_weight_reminder`, `wants_weekly_summary`) mas não são "identidade".
- **Tudo o resto** (grava em `anamneses`, versionado — cada `finishAnamnesis` cria
  uma linha nova com `version = anterior + 1`): `weight_kg`, `goal`,
  `activity_level`, `training_days_per_week`, `has_chronic_condition`,
  `chronic_conditions`, `takes_medication`, `medications`, `food_allergies`,
  `dietary_restrictions`, `injuries`, `is_pregnant_or_breastfeeding`,
  `has_eating_disorder_history`, `success_definition`, `has_existing_plan`,
  `existing_plan_source`, `diet_attempt_duration`, e mais (`meal_prep_minutes`,
  `primary_barrier`, confirmados na tabela viva). Isso é exatamente o que faz
  sentido reabrir para editar — alergia, lesão, preferência alimentar, objetivo,
  mudam com o tempo.

**Escopo:**
1. `/anamnese`/`menu:anamnesis` passa a checar `hasCompletedAnamnesis()` primeiro.
   - **Nunca completou** (aluno novo, ou abandonou no meio): comportamento atual
     sem mudança — wizard completo, é onboarding de verdade.
   - **Já completou**: em vez de `startAnamnesis`, mostra um resumo compacto da
     anamnese mais recente (`getLatestAnamnesis`) + um menu de **seções**
     editáveis, não das 20 perguntas soltas. Agrupamento sugerido: "🎯 Objetivo e
     rotina" (`goal`, `activity_level`, `training_days_per_week`), "🏥 Saúde"
     (`has_chronic_condition`+`chronic_conditions`, `takes_medication`+
     `medications`, `injuries`, `has_eating_disorder_history`), "🍽️ Alimentação"
     (`food_allergies`, `dietary_restrictions`), "💬 Meu compromisso"
     (`success_definition`). Peso já tem seu próprio comando (`/peso`) — não
     duplicar aqui, só mencionar no resumo.
2. Novo "modo edição": ao escolher uma seção, o aluno responde só as perguntas
   daquela seção (uma ou poucas, usando o mesmo `step.prompt`/`step.parse`/
   `step.buttons` já existentes) e volta direto pro menu de seções — não continua
   a sequência linear completa. Precisa de um novo prefixo de estado (ex.:
   `anamnesis-edit.<stepId>`) e uma variante de `continueAnamnesis` que, ao
   terminar a(s) pergunta(s) da seção, chama uma nova função (`finishAnamnesisEdit`)
   em vez de `finishAnamnesis` — grava uma nova versão em `anamneses` copiando todos
   os campos da versão anterior e sobrescrevendo só os editados, e **não** toca em
   `students` (não há `STUDENT_FIELDS` no modo edição).
3. Campos de identidade (`full_name`, `birth_date`, `sex`, `height_cm`) saem do
   fluxo de "editar anamnese" — ficam num comando separado e deliberadamente mais
   raro, ex. `/perfil`, com uma confirmação extra ("Mudar isso é raro — confirma?")
   antes de aceitar. Justificativa: erro de digitação no nome ou data de nascimento
   acontece e não deveria exigir intervenção manual no banco, mas também não deve
   ser algo que o fluxo de "quero atualizar minhas lesões" acidentalmente reabre.

**Arquivos:**
- `apps/server/src/flows/router.ts` — checagem antes de `startAnamnesis` no case de
  `/anamnese`/`menu:anamnesis`; novo case para `/perfil`.
- `apps/server/src/flows/onboarding.ts` — `startAnamnesis` continua servindo só o
  onboarding real; novas funções `startAnamnesisEdit`, `continueAnamnesisEdit`,
  `finishAnamnesisEdit`.
- `apps/server/src/flows/anamnesis.ts` — cada `AnamnesisStep` ganha metadado de
  seção (`section?: string`) para montar o menu de edição sem duplicar a lista de
  perguntas; `STUDENT_FIELDS` já serve para excluir identidade do modo edição.

**Schema:** nenhuma — `anamneses` já versiona a cada escrita, editar uma seção é só
mais uma linha com `version + 1`.

**Critério de aceite:** `/anamnese` num aluno com anamnese completa nunca mais
pergunta nome/data de nascimento/sexo; mostra um resumo + menu de seções; editar
"lesões" pergunta só isso e volta pro menu; um aluno que nunca terminou a anamnese
continua vendo o wizard completo sem mudança.

---

## Etapa 10 — Relatório: indicadores calculados faltando (TMB, TDEE, IMC, RCQ) + medidas incompletas

**Status: ✅ implementada e verificada com screenshot real em 2026-08-07 —
e a causa raiz de verdade da "mensagem de medidas insuficientes" do bug
original foi encontrada.** TMB (1.733 kcal/dia), TDEE (2.383 kcal/dia), IMC
(32,3 — obesidade grau I) e RCQ (0,95 — risco cardiometabólico elevado)
aparecem na página 1, calculados por fórmula a partir do peso/altura/idade/
sexo/cintura/quadril já registrados — nunca perguntados à IA. RCQ usa a
medição mais recente que **tenha** cintura+quadril, não literalmente a mais
recente de qualquer tipo (senão ficaria quase sempre em branco, já que
`/peso` agora também grava em `measurements`, só que sem esses campos —
achado ao testar, não previsto no plano original).

**A causa raiz real do bug de "medidas insuficientes":** não era falta de
dado (a etapa 3 do plano original já suspeitava disso e não conseguiu
reproduzir) — era um bug de tipo. Colunas `numeric` do Postgres voltam como
**string** via node-pg/drizzle (`"104.00"`, não `104`), e
`measurementPairs`/`measurementChangeSummary` (`flows/progress.ts`)
checavam `typeof raw === 'number'`, que nunca é verdadeiro pra elas — as
duas funções descartavam silenciosamente toda medida real, sempre, pra
qualquer conta. Só notei isso ao tirar screenshot da página de medidas e ver
a tabela vazia mesmo com dado de sobra no banco; grep no HTML não pega esse
tipo de bug, só inspeção visual pegou. Corrigido com uma coerção explícita
(`Number(raw)` + `Number.isFinite`) — a mesma correção também consertou um
segundo bug menor (peso aparecia rotulado "cm" em vez de "kg" quando
aparecia). Confirmado com screenshot: a página de medidas real agora mostra
cintura, quadril, tórax, braços, coxa, panturrilha e pescoço, inicial vs.
atual vs. diferença, tudo populado.

**Estado atual (antes desta implementação), verificado contra o banco real do usuário de teste:**

- `MEASUREMENT_LABELS` (`flows/progress.ts:269`, a lista que decide o que aparece
  na página de medidas do relatório) tem 11 entradas — mas **não inclui**
  `arm_left_contracted_cm`, `arm_right_contracted_cm`, `forearm_left_cm`,
  `forearm_right_cm`. Essas 4 colunas existem na tabela `measurements` e são
  coletadas normalmente pelo `/medidas` (fazem parte de `MEASURE_SEQUENCE`, em
  `flows/tracking.ts:75`) — só nunca foram adicionadas à lista separada que o
  relatório usa. As duas listas divergiram com o tempo; confirmado por leitura
  direta do código, não é suposição.
- Testei a hipótese de "medidas insuficientes" contra os dados reais do usuário: a
  tabela `measurements` tem 7 registros — 5 deles (07/07 a 04/08) com
  cintura/quadril/tórax/braços/coxa/panturrilha/pescoço todos preenchidos, o que é
  mais que suficiente para `measurementChangeSummary()` (que só precisa de ≥2
  valores não-nulos por coluna) gerar a tabela de comparação. Pelo código e pelos
  dados atuais, a mensagem "Sem histórico suficiente para comparar medidas ainda."
  **não deveria** estar disparando para esta conta hoje. Não consegui reproduzir o
  problema a partir do estado atual — a explicação mais provável é que o relatório
  visto pelo usuário foi gerado antes dos consertos desta sessão (PDF/Puppeteer,
  cadeia de billing) ou antes de existir dado suficiente. Ação recomendada: gerar
  um relatório novo depois que a Etapa 3 também estiver no ar e conferir de novo
  antes de investigar mais fundo — só voltar a cavar isso se o sintoma persistir com
  dado fresco.
- (Observação à parte, não é bug, é um padrão nos dados: em todos os 5 registros
  completos, braço esquerdo e direito — e coxa esquerda/direita, panturrilha
  esquerda/direita — têm exatamente o mesmo valor. Provavelmente o próprio usuário
  medindo só um lado e repetindo o número, o que é razoável na prática. Pode valer
  um atalho de UX futuro tipo "usar o mesmo valor pros dois lados?" — não incluído
  no escopo desta etapa.)
- **TMB e TDEE já são calculados de forma determinística** — `domain/nutrition.ts`
  (`basalMetabolicRate`, fórmula de Mifflin-St Jeor; `totalDailyEnergyExpenditure`)
  — mas hoje só alimentam a geração de dieta por IA e os guardrails
  (`ai/generate.ts`, `domain/macro-budget.ts`, `domain/guardrails.ts`). Nunca
  aparecem no relatório nem em nenhuma mensagem pro aluno. `bodyMassIndex`/
  `bmiBand` (IMC + faixa OMS), no mesmo arquivo, também já existem e também nunca
  são mostrados.
- **RCQ (relação cintura-quadril) não existe em lugar nenhum do código** — precisa
  ser criado. É simples: `waist_cm / hip_cm`, as duas colunas já são coletadas.
  Faixas de risco padrão OMS a confirmar/citar na implementação (referência comum:
  homem > 0,90 e mulher > 0,85 = risco elevado).
- **%GC (gordura corporal) já segue o princípio pedido quando vem de dobras** —
  `domain/skinfolds.ts:calculatePollock7` é uma fórmula determinística, não a IA
  "achando" um número. Só a via por foto é necessariamente uma estimativa do
  modelo de visão (não existe fórmula que extraia %GC só de uma imagem) — isso é
  uma limitação do método, não do código. O relatório hoje mostra só o valor mais
  recente entre as duas fontes (`latestBodyFat` em `flows/progress.ts`), sem
  indicar a origem nem o histórico — dá pra melhorar isso junto, é barato.

**Escopo:**
1. Corrigir `MEASUREMENT_LABELS` — trocar pela mesma fonte de `MEASURE_SEQUENCE`
   (ou uma constante compartilhada entre os dois) em vez de manter duas listas
   redigitadas à mão, para essa divergência não acontecer de novo quando um campo
   novo for adicionado no futuro.
2. Nova seção "Indicadores calculados" no relatório (encaixa bem na página 1, junto
   do resumo, ou como bloco próprio) mostrando: TMB, TDEE, IMC (+ faixa OMS), RCQ
   (+ faixa de risco) — todos calculados a partir do peso/altura/idade/sexo/
   cintura/quadril mais recentes já no banco, nunca perguntados de novo à IA.
3. Nova função `waistHipRatio(waistCm, hipCm)` + `whrRiskBand(ratio, sex)` em
   `domain/nutrition.ts`, seguindo o mesmo padrão de `bodyMassIndex`/`bmiBand`.
4. %GC: mostrar a origem (dobras vs. foto) já é feito
   (`data.page3.bodyFatSource`) — só reforçar visualmente que "dobras" é medição e
   "foto" é estimativa, se ainda não estiver claro no texto atual.

**Arquivos:**
- `apps/server/src/domain/nutrition.ts` — `waistHipRatio`, `whrRiskBand`.
- `apps/server/src/domain/report-data.ts` — monta o bloco de indicadores a partir
  do aluno + medição mais recente.
- `apps/server/src/domain/report-html.ts` — renderiza o bloco novo.
- `apps/server/src/flows/progress.ts` — corrige `MEASUREMENT_LABELS`.

**Schema:** nenhuma.

**Critério de aceite:** relatório mostra TMB, TDEE, IMC e RCQ calculados a partir de
dado real do aluno; braço contraído e antebraço aparecem na tabela de medidas
quando preenchidos; %GC continua vindo de dobras (fórmula) ou foto (estimativa de
IA) exatamente como hoje, só com a origem mais visível.

---

## Etapa 11 — Unificação da série de peso + `/perfil` com peso atual e inicial

**Status: ✅ implementada — Fixes A, B, C e D.** `showProfile` mostra peso atual
(última medição) + inicial (primeira), anamnese só como fallback; `upsertCheckin`
com `weightKg` garante medição na data (dedupe por dia); anamnese refeita grava
medição via `recordWeightOnDay`. **Fix D aplicado 2026-08-07:** `students.sex` do
Henrique corrigido `female` → `male` (confirmado pelo dono); linhas de `anamneses`
intocadas (histórico versionado).

**Estado atual (validado contra o banco real):** o peso é escrito por **5 rotas em 3
tabelas** que não se comunicam:

| Rota | Onde grava | Quem lê |
|---|---|---|
| Onboarding (1ª anamnese, `onboarding.ts:157-161`) | `recordMeasurement` → `measurements` (vira o 1º ponto da série) | — |
| `/peso` e medidas (bot, `tracking.ts`) | `recordMeasurement` → `measurements` + snapshot `student_daily_metrics` | progresso/relatório |
| Check-in API v1 (`POST /check-ins`, `repos/tracking.ts:153`) | `upsertCheckin` → **só** `checkins.weight_kg` + snapshot — **não** entra em `measurements` | progresso/relatório |
| Anamnese refeita (`PUT /anamnesis`) | **só** `anamneses.weight_kg` — não toca em mais nada | `/perfil` |
| Anamnese inicial (`getLatestAnamnesis`) | `anamneses.weight_kg` | `/perfil` |

Bug reportado: `/perfil` (`showProfile`, `flows/account.ts:40`) exibe
`anamnesis.weight_kg` — o peso do onboarding, que **nunca** é atualizado por
`/peso`. Caso real: o aluno registrou `/peso` (91 kg) e o `/perfil` continuava
mostrando 103 kg. Colaterais: check-ins com peso formam série paralela à de medidas
(no mesmo dia 06/08 havia 98,8 no check-in e 99 na medição), e anamnese refeita não
alimenta nenhuma série histórica.

**Decisão:** `measurements` vira a **série canônica** de peso. `checkins.weight_kg`
e `anamneses.weight_kg` continuam existindo (registro legítimo de outros
contextos), mas nenhuma leitura voltada ao aluno as trata mais como "peso atual".

**Escopo:**
1. `/perfil` (`showProfile`):
   - **Peso atual** = última `measurements` (mais recente por `measured_at`);
     fallback p/ `anamnesis.weight_kg` só quando não existir **nenhuma** medição.
   - **Peso inicial** = primeira medição (mais antiga por `measured_at`); sem
     medições, usa `anamnesis.weight_kg` (que no onboarding já vira a 1ª medição).
   - Exibição pedida: `Peso: 91 kg (inicial: 103 kg)`.
   - A linha "⚠️ Falta: peso" continua no ritmo da união das fontes (sem medição
     **e** sem anamnese).
2. Check-in via API com `weightKg`:
   - Quando `weightKg` vier presente, **garantir uma row de `measurements` naquela
     data** — se já existir medição no mesmo dia, não insere (série de medidas é
     do aluno; check-in é o resumo do dia). Naturalmente idempotente em reenvio.
3. Anamnese refeita com peso novo (`finishAnamnesis`/fluxo de edição): se o peso
   difere da última medição, grava `recordMeasurement` (skip se já há medição
   hoje) — espelha o onboarding e evita a duplicação no caminho de edição.
4. Fix D (dados do aluno real, Henrique): corrigir `students.sex` female→male
   (anamnese v1 e `calculatePollock7` já usam fórmula masculina); peso canônico
   atual = última medição; **não** mexer nas linhas de `anamneses` (histórico
   versionado).

**Arquivos:**
- `apps/server/src/flows/account.ts` — `showProfile`: peso atual + inicial.
- `apps/server/src/repos/tracking.ts` — write-through de `upsertCheckin` para
  `measurements` (dedupe por data); helper `latestMeasurement`/`firstMeasurement`
  (ou reuso de `listMeasurements` com limit).
- `apps/server/src/flows/anamnesis.ts`, `flows/onboarding.ts` — gravar medição ao
  re-fazer a anamnese; remover duplicação com o caminho de onboarding.

**Schema:** nenhuma migration — `measurements`, `checkins.weight_kg`,
`anamneses.weight_kg` e `student_daily_metrics` já existem.

**Critério de aceite:** `/peso 91` → `/perfil` mostra `Peso: 91 kg (inicial: 103 kg)`;
check-in de API com peso cria uma medição na data (uma por dia, sem duplicar em
reenvio); anamnese refeita gera medição nova; `/perfil` nunca mais mostra o peso da
anamnese quando houver série de medidas.

---

## UX pós-plan (2026-08-07) — menu, água, comandos Telegram, Coach

**Status: ✅ implementada e redeployada.** Pedidos do dono do produto após
testar Etapas 6–8: loop da água, menu flat demais, `/treinando`/`/refeicao`
invisíveis, Segunda opinião ≈ Coach.

| Item | Entrega |
|---|---|
| **A — Água** | Após registrar: `+X · total de hoje` + botões de soma + **✅ Pronto** (`menu:cat:today`). Copy deixa de ser só “Quanto você quer adicionar?”. |
| **C — Menu** | `mainMenu` = hub 4 botões; `categoryMenu` + `menu:cat:*` no router. `/menu` e `menu:main` abrem o hub. |
| **D — Telegram `/`** | `registerTelegramCommands()` (`setMyCommands`) no boot junto com o webhook; 12 comandos curtos incl. `treinando`, `refeicao`, `coach`. |
| **B — Coach** | `startCoach` / `continueCoach`: Revisar \| Propor ajuste → dieta/treino. `/segundaopiniao` e `/ajustar` são aliases; menu Plano tem um único **🧠 Coach**. |

**Arquivos:** `flows/tracking.ts`, `flows/menu.ts`, `flows/router.ts`,
`flows/strategy.ts`, `messaging/telegram.ts`, `index.ts`; docs
`docs/comandos-aluno.md`, `docs/SETUP.md`, `docs/ESCOPO.md`.

**Critério de aceite:** `/agua` → adicionar → Pronto sai do fluxo; `/menu`
mostra 4 categorias com Estou treinando / Registrar refeição em Hoje; lista `/`
do Telegram lista treino/refeição/coach; `/coach` distingue Revisar (não muda
plano) de Propor ajuste (gera proposta).

---

## Riscos e decisões (estado atual)

1. **Etapa 2** — ✅ retomada via estado de conversa (não persistência passo a passo).
2. **Etapa 3** — ✅ investigação: barras "malucas" eram dado real de teste, não bug
   de merge; gráfico unificado em produção.
3. **Etapa 7** — ✅ **bloquear** sessão `/treinando` sem plano ativo; lote = N writes
   sequenciais (sem `set_batch` no contrato).
4. **Etapa 8** — ✅ toque simples sem foto **e** foto opcional; lembrete de
   refeição **opt-in**.
5. **Licença TBCA** (Etapa 6) — ⏳ confirmar citação/uso comercial se expandir seed.
6. **Coach** — ✅ unificado em `/coach` (Revisar + Propor); aliases mantidos.
7. **Etapa 9** — ✅ seções editáveis + identidade só via `/perfil`.
8. **Etapa 10** — ✅ causa raiz era `typeof raw === 'number'` com numeric-as-string
   do Postgres; RCQ/TMB/TDEE/IMC no relatório.
9. **Etapa 11 (Fix D)** — ✅ aplicado (`sex=male` no Henrique).
10. **Etapa 5** — ✅ escopo confirmado: 66 curados, sem vídeo, rota no namespace do
   aluno; E2E + redeploy feitos.

---

## Ajustes futuros (07/08/2026) — pendências desta série encaminhadas a outro plano

Pendências da Etapa 1 saindo deste doc para o **`docs/operacional/PLANO_ACAO_BOT_2026-08.md`**:

1. **Editar o status → resultado final** (`editMessageText` na mesma mensagem,
   em vez de mandar mensagem nova) — ainda **pendente** na Etapa 1.
2. **Streaming do Coach IA / macro advisor** — primeira resposta visível < 3s e
   edição incremental do texto (nova Fase 4).
3. **Escore da leitura de estado por mensagem** (`getState` + `getLastMenuMessageId`
   numa query só) e demais itens de velocidade — Fase 8 (Apêndice A).
4. `/codigo`, PDFs de treino/dieta, feedback pós-envio, anamnese "agora não",
   inline queries — fases B/C/5/6/7 do mesmo plano.

---

## O que este documento não cobre (fora de escopo, registrado para não esquecer)

- Sugestão automática de progressão de carga (Etapa 7 só guarda histórico, não
  sugere).
- Integração com dispositivo/app externo para contagem de passos — passos continua
  como entrada manual até essa decisão ser tomada separadamente.
- Geração automática de imagens de exercício (Fase pós-MVP do
  `PLANO_CATALOGO_EXERCICIOS.md`, já registrada lá).
