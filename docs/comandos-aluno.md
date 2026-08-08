# Comandos do bot — Aluno

Comandos válidos nos dois canais: **Telegram** e **WhatsApp**. No Telegram os
botões aparecem clicáveis; no WhatsApp o bot envia listas numeradas — digite o
número correspondente (ex.: `1`).

## Menu por categorias (`/menu`)

O menu principal não lista tudo de uma vez. Abre um **hub com 4 categorias**:

| Categoria | O que entra |
|---|---|
| **📅 Hoje** | Check-in, peso, água, estou treinando, registrar refeição |
| **📋 Plano** | Minha dieta, meu treino, Coach, importar plano |
| **📈 Progresso** | Progresso, hábitos, resumo semanal, relatório PDF, avaliação por foto, medidas |
| **👤 Conta** | Perfil, anamnese, planos, assinatura, ajuda |

Cada categoria tem **⬅️ Voltar** para o hub. Os comandos abaixo continuam
funcionando digitados (não dependem do menu).

No Telegram, a lista `/` do app mostra um subconjunto curto (registrado no boot
via `setMyCommands`): menu, checkin, peso, agua, treinando, refeicao, dieta,
treino, progresso, coach, perfil, ajuda.

| Comando | O que faz |
|---|---|
| `/start` (ou `/comecar` / `/começar`) | Boas-vindas, aviso de saúde e aceite dos termos para começar. |
| `/menu` | Abre o hub de categorias (Hoje · Plano · Progresso · Conta). |
| `/checkin` | Check-in diário: dieta, treino, energia, água, sono e observações. |
| **Voz** | Mande um áudio com qualquer comando (ex.: "checkin") — o bot transcreve e executa. |
| `/peso` | Registra o peso do dia. |
| `/agua` (ou `/água`) | Registra água do dia (+250 ml / +500 ml / +1 L / outro). Confirma o total e pergunta se quer adicionar mais ou **Pronto**. |
| `/treinando` | Registra as séries do treino de hoje (carga × reps). Precisa de treino **ativo**. |
| `/refeicao` | Registra refeição do plano (toque sem foto ou foto opcional). Sem plano ativo, só estima macros da foto. |
| `/medidas` | Registra medidas corporais (antropométricas ou dobras cutâneas Pollock 7). |
| `/avaliacao` | Avaliação corporal por foto (4 fotos). 1 rodada por semana no plano Full. |
| `/coach` | Hub do Coach: **Revisar** plano atual (não muda nada) ou **Propor ajuste** (gera nova dieta/treino para você aprovar). |
| `/segundaopiniao` | Atalho: abre o Coach já em modo **Revisar** (até 2 revisões/mês no Full). |
| `/ajustar` | Atalho: abre o Coach já em modo **Propor ajuste**. Só vira plano ativo após você aceitar. |
| `/importar` | Importa um plano que você já segue (texto, foto ou PDF). |
| `/dieta` | Mostra a dieta ativa. |
| `/treino` | Mostra o treino ativo (visualizar plano — para registrar séries use `/treinando`). |
| `/progresso` | Resumo dos últimos 30 dias (peso, check-ins e fotos). |
| `/relatorio` | Relatório em PDF (peso, medidas, % gordura, aderência por refeição quando houver registros). |
| `/resumosemanal` | Resumo da semana. |
| `/habitos` | Sequências de check-in, treino e água. |
| `/resumo` | Leitura do progresso por IA em linguagem natural. |
| `/anamnese` | Ver e editar anamnese (por seções, se já completa). |
| `/perfil` | Dados cadastrais e o que falta preencher. |
| `/planos` | Planos disponíveis e assinatura (aluno sem professor). |
| `/assinatura` | Faturas, cartão e cancelamento. |
| `/convite CODIGO` | ⛔ **Removido** (08/2026): o vínculo aluno × professor foi encerrado. |
| `/codigo` *(em breve)* | Aplica um código promocional na assinatura: desconto, trial, promoção ou benefício de influenciador (ex.: `/codigo ABC123`). Plano: `docs/operacional/PLANO_ACAO_BOT_2026-08.md` (Fase B). |
| `/ajuda` (ou `/help`) | Lista de comandos. |
| `/cancelar` | Sai de qualquer fluxo em andamento. |
| `/apagar` | Exclui todos os seus dados (com confirmação). |

## Coach (revisar × propor)

São **dois modos do mesmo fluxo** (`/coach`), não dois produtos diferentes:

| Modo | O que faz | Muda o plano? |
|---|---|---|
| **Revisar** (`/segundaopiniao`) | Opinião sobre dieta ou treino ativo (pontos fortes, alertas, sugestões) | Não |
| **Propor ajuste** (`/ajustar`) | Gera nova proposta com base nos seus registros | Só depois do “Li e aceito” |

## Dicas

- **Foto sem legenda** = foto de progresso. Basta enviar a foto que ela é
  guardada no seu acompanhamento.
- **Água**: você pode somar várias vezes no dia; use **Pronto** quando terminar.
- **Escrever livremente** durante um fluxo (ex.: anamnese) continua o
  questionário; use `/cancelar` se quiser interromper.
- **Assinatura**: quem está no plano Assistente com IA usa IA; sem assinatura ativa, o acesso a IA bloqueia no perfil.
- **Seus dados** são privados e usados só para seu acompanhamento; você pode
  pedir exclusão a qualquer momento com `/apagar`.
