# Comandos do bot — Aluno

Comandos válidos nos dois canais: **Telegram** e **WhatsApp**. No Telegram os
botões aparecem clicáveis; no WhatsApp o bot envia listas numeradas — digite o
número correspondente (ex.: `1`).

| Comando | O que faz |
|---|---|
| `/start` (ou `/comecar` / `/começar`) | Boas-vindas, aviso de saúde e aceite dos termos para começar. |
| `/menu` | Abre o menu principal: check-in, peso, medidas, avaliação por foto, dieta, treino e progresso. |
| `/checkin` | Check-in diário: dieta, treino, energia e observações. |
| **Voz** | Mande um áudio com qualquer comando (ex.: "checkin") — o bot transcreve e executa. |
| `/avaliacao` | Avaliação corporal por foto (4 fotos: frente, costas, lateral esquerda e lateral direita, braços abaixados). 1 rodada por semana no plano Full. |
| `/refeicao` | Análise de refeição por foto: estima kcal e macros em faixas. Até 3 fotos por dia no plano Full. |
| `/segundaopiniao` | Segunda opinião de IA sobre sua dieta ou treino ativo. Até 2 por mês no plano Full. |
| `/ajustar` | Coach IA: nova proposta de dieta ou treino ajustada aos seus últimos registros (check-ins, peso e plano atual). Só vale após você aceitar. |
| `/peso` | Registra o peso do dia. |
| `/medidas` | Registra medidas corporais (antropométricas ou dobras cutâneas Pollock 7). |
| `/dieta` | Mostra a dieta ativa (prescrita pelo seu professor). |
| `/treino` | Mostra o treino ativo (prescrito pelo seu professor). |
| `/progresso` | Resumo dos últimos 30 dias (peso, check-ins e fotos). |
| `/relatorio` | Gera um relatório em PDF com seu progresso (peso, medidas, % gordura e streaks). |
| `/habitos` | Suas sequências de check-in, treino e água (gamificação). |
| `/resumo` | Gera a leitura do progresso por IA em linguagem natural. |
| `/anamnese` | Inicia ou refaz o questionário de anamnese. |
| `/perfil` | Mostra seus dados cadastrais e o que falta preencher. |
| `/planos` | Vê os planos disponíveis e assina (aluno sem professor). |
| `/assinatura` | Faturas, cartão e cancelamento da assinatura (aluno sem professor). |
| `/convite CODIGO` | Entra com o código de convite do seu professor (ex.: `/convite ABC123`). |
| `/ajuda` (ou `/help`) | Mostra a lista de comandos. |
| `/cancelar` | Sai de qualquer fluxo em andamento (anamnese, medidas, check-in). |
| `/apagar` | Exclui todos os seus dados (com confirmação). |

## Dicas

- **Foto sem legenda** = foto de progresso. Basta enviar a foto que ela é
  guardada no seu acompanhamento.
- **Escrever livremente** durante um fluxo (ex.: anamnese) continua o
  questionário; use `/cancelar` se quiser interromper.
- **Assinatura**: quem já é acompanhado por um professor não precisa assinar —
  o plano é do professor.
- **Seus dados** são privados e usados só para seu acompanhamento; você pode
  pedir exclusão a qualquer momento com `/apagar`.
