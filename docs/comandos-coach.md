# Comandos do bot — Coach / Profissional

> ⛔ **Descontinuado em 08/2026** — fim do modelo aluno × professor. O
> `/vincular`, `/convite`, `/alunos` e `/pendentes` não recebem mais
> funcionalidades; cadastros existentes seguem apenas em modo leitura.
> Documento mantido como registro histórico. Ver o novo roteiro de
> crescimento em `docs/operacional/PLANO_ACAO_BOT_2026-08.md` (foco em
> aluno avulso + `/codigo`).

Mesmo número/bot dos alunos: o roteador identifica o perfil pelo vínculo do
chat. Válido em **Telegram** e **WhatsApp** (no WhatsApp a resposta vem como
lista numerada — digite o número correspondente).

## Primeiro passo: vincular o seu chat

| Comando | O que faz |
|---|---|
| `/vincular CODIGO` | Conecta este chat ao seu perfil de profissional usando o código de vínculo (ex.: `/vincular XYZ987`). O código é de uso único. |

Depois do vínculo, esse chat passa a ser **o seu canal de profissional**: você
recebe aqui os avisos dos seus alunos (por exemplo, check-ins atrasados).

## Comandos

| Comando | O que faz |
|---|---|
| `/alunos` | Lista seus alunos e destaca quem está **sem check-in há 3+ dias**. |
| `/pendentes` | Lista os rascunhos de IA (dietas e treinos) aguardando sua revisão. |

## Fluxo de trabalho recomendado

1. **Vincular o chat:** gere o seu código de vínculo no painel (área de
   convites/profissional) e envie `/vincular CODIGO` para este bot.
2. **Convidar alunos:** no painel, em **Alunos → Convidar aluno**, gere um
   código por aluno e envie para a pessoa, que usa `/convite CODIGO`.
3. **Acompanhar:** use `/alunos` para ver quem está sem check-in e
   `/pendentes` para saber quantos rascunhos de IA aguardam revisão. A
   aprovação/publicação final acontece no painel, em *Revisão de IA*.

## Observações

- **Prescrever dietas e treinos é trabalho do painel**; pelo chat você
  acompanha e reage. Os avisos chegam neste chat automaticamente.
- No WhatsApp, há uma janela de 24h a partir da última mensagem recebida para
  envio de mensagens livres; lembre isso se um aviso não aparecer na hora.