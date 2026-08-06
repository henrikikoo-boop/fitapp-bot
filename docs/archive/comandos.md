# Comandos dos bots

Inventário validado exclusivamente no código TypeScript do servidor. Os dois
canais usam o mesmo roteador de negócio: depois que Telegram e WhatsApp
normalizam a mensagem, ela chega ao [`handleMessage()`](../apps/server/src/flows/router.ts:39),
que decide o comando e o fluxo correspondente. Portanto, os comandos abaixo
valem para Telegram e WhatsApp, salvo as limitações de transporte indicadas ao
final.

## Comandos do aluno

Os comandos são comparados após `trim()`. As formas com barra são
case-insensitive quando o roteador usa `lowerCase`; os comandos com argumentos
aceitam o formato indicado.

| Comando | Argumentos/aliases | Ação implementada |
|---|---|---|
| `/start` | `/comecar`, `/começar` | Exibe as boas-vindas, o aviso de saúde e o aceite inicial. |
| `/menu` | — | Exibe o menu principal com check-in, peso, medidas, dieta, treino e progresso. |
| `/ajuda` | `/help` | Exibe a lista de comandos do perfil do aluno. |
| `/anamnese` | — | Inicia ou refaz o questionário de anamnese. |
| `/peso` | — | Inicia o registro somente do peso do dia. |
| `/medidas` | — | Abre a escolha entre medidas antropométricas ou dobras subcutâneas Pollock 7. O wizard antropométrico coleta peito, cintura, quadril, braços, antebraços, quadríceps e panturrilhas bilaterais; cada medida pode ser pulada por botão. |
| `/checkin` | — | Inicia o check-in diário de dieta, treino, energia e observações. |
| `/dieta` | — | Exibe a dieta ativa; sem plano, informa a situação conforme o perfil. |
| `/treino` | — | Exibe o treino ativo; sem plano, informa a situação conforme o perfil. |
| `/progresso` | — | Exibe o resumo dos últimos 30 dias e, quando disponível, oferece leitura por IA. |
| `/resumo` | — | Gera a leitura do progresso por IA. Requer o recurso de IA configurado e disponível. |
| `/perfil` | — | Exibe nome, nascimento, sexo, altura, peso, perfil e dados faltantes. |
| `/planos` | — | Lista os planos disponíveis e inicia a assinatura escolhida. Para aluno acompanhado, informa que a assinatura é do professor. |
| `/assinatura` | — | Gera o link do portal de cobrança para faturas, cartão e cancelamento; para aluno acompanhado, informa que a assinatura é gerida pelo professor. |
| `/convite CODIGO` | código de convite de aluno | Vincula o aluno a um professor. O código precisa ser válido, do tipo `student_invite` e ainda não utilizado. |
| `/apagar` | — | Exibe a confirmação para excluir os dados do aluno. A exclusão só ocorre após confirmação. |
| `/cancelar` | também aceita `cancelar` sem barra | Cancela imediatamente o fluxo de anamnese, medidas ou check-in em andamento. |

O despacho desses comandos está concentrado no `switch` de
[`route()`](../apps/server/src/flows/router.ts:81), incluindo os aliases e os
fluxos de aluno. A confirmação de exclusão é uma segunda ação, não uma
variação de `/apagar`.

## Comandos de profissional

### `/vincular CODIGO`

Conecta o chat ao perfil de profissional usando um convite do tipo
`coach_link`. O código é consumido uma única vez. Esse comando é tratado antes
da criação automática de aluno, no fluxo de cadastro sem vínculo, em
[`handleMessage()`](../apps/server/src/flows/router.ts:42).

O comando exige o código. Sem ele, o bot responde com o formato esperado; com
código inválido ou já utilizado, pede a geração de outro código no painel.
Depois do vínculo, o profissional pode usar:

| Comando | Ação implementada |
|---|---|
| `/alunos` | Lista os alunos e destaca os alunos ativos sem check-in há pelo menos três dias. |
| `/pendentes` | Lista os rascunhos de IA aguardando revisão no painel. |

Esses comandos só entram em [`handleCoachMessage()`](../apps/server/src/flows/router.ts:298),
quando o chat já está vinculado a um coach. O menu textual do profissional e o
despacho dos dois comandos estão no mesmo bloco de código
([`router.ts`](../apps/server/src/flows/router.ts:311)).

## Ações de botões (não são comandos digitados)

Telegram envia essas ações como `callback_query.data` e WhatsApp como o id de
um botão/lista. Os adapters preservam o valor em `callbackData`, que tem
prioridade sobre o texto no início de [`handleMessage()`](../apps/server/src/flows/router.ts:39).
Elas também foram conferidas no código porque são caminhos funcionais do bot:

| Identificador | Ação |
|---|---|
| `accept:terms` | Aceita os termos e inicia a anamnese. |
| `menu:main` | Abre o menu principal. |
| `menu:anamnesis` | Inicia a anamnese. |
| `menu:weight` | Inicia o registro de peso. |
| `menu:measures` | Inicia o registro de medidas. |
| `menu:checkin` | Inicia o check-in. |
| `menu:diet` / `menu:workout` | Consulta dieta ou treino. |
| `menu:progress` / `menu:summary` | Consulta progresso ou gera o resumo por IA. |
| `menu:profile` | Exibe o perfil. |
| `menu:products` / `menu:subscription` | Exibe planos ou abre a gestão da assinatura. |
| `menu:delete` / `delete:confirm` | Abre e confirma a exclusão de dados. |
| `menu:help` | Exibe a ajuda. |
| `ai:diet` / `ai:workout` | Solicita geração de dieta ou treino por IA. |
| `plan:accept:<planId>` | Aceita uma sugestão de plano gerada por IA. |
| `buy:<productCode>` | Gera o checkout do produto escolhido. |
| `measure:skinfolds:<measurementId>` | Inicia a coleta opcional das sete dobras cutâneas Pollock vinculada à coleta corporal. |
| `measure:anthropometric` | Inicia o wizard de medidas antropométricas. |
| `coach:students` / `coach:review` | Abre a visão de alunos ou pendências do coach. |

O tratamento desses identificadores está em
[`route()`](../apps/server/src/flows/router.ts:108) e
[`handleCoachMessage()`](../apps/server/src/flows/router.ts:311). As respostas
dos questionários também usam botões para valores como `ans:sim`, `100`,
`sim`, `descanso`, `1` a `5` e `pular`; esses valores são respostas de etapa,
não comandos independentes.

## Validações e limitações observadas no código

- Entrada textual e callbacks do Telegram são convertidos por
  [`parseTelegramUpdate()`](../apps/server/src/messaging/telegram.ts:117).
- Entrada textual e callbacks do WhatsApp são convertidos por
  [`parseWhatsAppWebhook()`](../apps/server/src/messaging/whatsapp.ts:195).
- Para mensagens de usuário existente, o roteador grava a entrada e então
  processa o comando. Se houver um fluxo em andamento, respostas sem `/`
  continuam esse fluxo antes do despacho normal, conforme
  [`route()`](../apps/server/src/flows/router.ts:103).
- `/cancelar` tem prioridade sobre qualquer fluxo em andamento.
- `/vincular` e `/convite` aceitam argumentos; os demais comandos listados são
  comparações exatas, portanto texto adicional não é aceito como argumento.
- Uma mensagem de um chat ainda não cadastrado cria um aluno e retorna as
  boas-vindas; a exceção é `/vincular`, que é verificado antes da criação. Na
  prática, o primeiro `/convite CODIGO` não resgata o convite: ele cai no
  cadastro inicial e o convite deve ser enviado novamente depois.
- No WhatsApp, o envio de mensagens livres depende de uma mensagem recebida
  nas últimas 24 horas; fora dessa janela o adapter não envia a resposta,
  embora o parsing dos comandos continue implementado. Essa regra está em
  [`whatsappAdapter.send()`](../apps/server/src/messaging/whatsapp.ts:119) e
  [`canSendFreeform()`](../apps/server/src/messaging/whatsapp.ts:155).
- `/resumo`, `/comecar`, `/começar` e `/vincular` estão implementados no
  TypeScript mesmo quando não aparecem na lista exibida por `/ajuda` para o
  aluno. Eles foram mantidos neste inventário por serem rotas funcionais do
  código.

Não foram incluídas rotas HTTP, exemplos em documentação, testes ou comandos
mencionados apenas em arquivos de planejamento; o inventário acima foi montado
a partir dos handlers TypeScript efetivamente usados pelos adapters dos bots.
