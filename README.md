# Ascenda

Plataforma de acompanhamento para **Telegram, WhatsApp, web e aplicativos
móveis**, feita para coaches — nutricionistas, personal trainers e profissionais
de acompanhamento.

Os aplicativos publicados são **Ascenda**, para alunos, e **Ascenda Coach**, para
profissionais. O painel web continua sendo o cockpit de criação e operação
avançada do profissional. A política de transição de nomes está em
[`docs/BRANDING.md`](docs/BRANDING.md:1).

Um único backend em Node.js alimenta os dois bots e o site ao mesmo tempo.
Quando o coach publica uma dieta no painel, o aluno recebe no chat na hora.

> **Estado atual (verificado em 2026-08-06):** produção em
> `app.rafiqueai.com.br` com IA (`ai:true`), **Telegram** (webhook ativo),
> **Stripe** e **WhatsApp** ativos (via Evolution API, `evolution:true`).
> Detalhes operacionais em
> [`docs/operacional/PLANO_ACAO.md`](docs/operacional/PLANO_ACAO.md).

---

## O que o sistema faz

**Para o aluno, no chat**
Anamnese guiada · registro de peso e medidas · check-in diário com sequência ·
consulta de dieta e treino · resumo de progresso · fotos de progresso ·
avaliação corporal por foto · análise de refeição por foto · segunda opinião da
IA · mensagens de voz (transcrição Whisper) · hábitos · relatório em PDF ·
assinatura pelo `/planos` · lembretes no fuso certo · exclusão dos próprios dados

**Para o coach, no painel**
Lista de alunos e quem está sumido · ficha completa com gráfico de peso e
alertas clínicos · criação e publicação de dietas e treinos · fila de
revisão dos rascunhos de IA · área financeira

> ⛔ **Fim do modelo aluno × professor (08/2026)**: os convites por código
> foram descontinuados. Novos vínculos não são criados; cadastros existentes
> seguem somente leitura. Em seu lugar, o bot ganha `/codigo` (códigos
> promocionais/trial/influencers) — ver `docs/operacional/PLANO_ACAO_BOT_2026-08.md`.

**Para o coach, no chat**
⚠️ descontinuado (08/2026) — vínculo aluno × professor encerrado

**Com IA (opcional)**
Sugestão de dieta e treino a partir da anamnese · resumo de progresso em
linguagem natural — sempre com guardrails, disclaimer e validação profissional

---

## Perfis de aluno

| Perfil | Quem é | O que pode fazer |
|---|---|---|
| **Básico** | avulso, sem professor | anamnese, peso, medidas, check-in, consultar planos |
| **Com IA** | avulso, assinante | tudo do básico + sugestões de dieta e treino por IA |
| **Com professor** | vinculado a um coach | consulta prescrições e faz check-in — **não cria nem edita** |

A separação é imposta pelo banco de dados, não só pela interface: a restrição
`students_profile_coach_consistency` impede que um aluno de professor exista
sem professor, ou que um aluno avulso tenha um.

> **⚠️ Desde 08/2026** o modelo "com professor" foi descontinuado: o
> `/convite` e o vínculo aluno × coach não recebem mais funcionalidades nem
> novos cadastros (ver plano em `docs/operacional/PLANO_ACAO_BOT_2026-08.md`).

---

## Estrutura

```
apps/server/          backend — bots, API, IA, pagamentos
  src/domain/           regras puras: cálculos, guardrails, formatação
  src/flows/            conversa do bot (roteador e anamnese)
  src/messaging/        adapters de Telegram e WhatsApp
  src/repos/            acesso ao banco
  src/ai/               prompts, chamadas e auditoria de IA
  src/billing/          Stripe e catálogo de planos
  src/api/              REST consumido pelo painel
apps/web/             painel do coach (Next.js)
apps/mobile-student/  app Ascenda — aluno (Expo)
apps/mobile-coach/    app Ascenda Coach — profissional (Expo)
packages/             domain-core, contracts, sdk e mobile-core (compartilhados)
db/migrations/        esquema e políticas de acesso
docs/                 escopo, instalação, segurança e comandos
```

O código de regras de negócio não sabe se a mensagem veio do Telegram ou do
WhatsApp — ele trabalha com um formato normalizado. É por isso que suportar a
segunda plataforma custa um adapter, e não uma segunda implementação.

---

## Começando

```bash
npm install
cp .env.example .env    # preencha Supabase, Telegram e IA
node scripts/setup.mjs  # migrações, seed, bucket, Stripe e webhooks
npm run dev             # backend  → localhost:3000
npm run dev:web         # painel   → localhost:3001
```

Passo a passo completo, incluindo publicação no VPS: **[docs/SETUP.md](docs/SETUP.md)**

---

## Comandos

```bash
npm test          # 229 testes (54 suítes) — integração de banco com TEST_DATABASE_URL
npm run typecheck # verificação de tipos em todos os workspaces
npm run build     # build de produção
npm run db:push   # aplica migrações pendentes

node scripts/setup.mjs        # configura tudo pela API (idempotente)
node scripts/doctor.mjs       # diagnostica cada integração
node scripts/create-admin.mjs "Nome" email@dominio.com operations   # bootstrap da Admin API
```

---

## Segurança da IA

A IA sugere, o profissional valida. Nunca o contrário.

Geração **bloqueada** para: menores de 18 anos, gestantes e lactantes, histórico
de transtorno alimentar, doença crônica declarada, medicação de uso contínuo,
IMC fora da faixa 17–35, anamnese incompleta.

Nesses casos o bot encaminha a um profissional e continua registrando peso,
medidas e check-ins normalmente.

Além disso: calorias e macros são calculados por fórmula (Mifflin-St Jeor), não
pelo modelo; toda saída da IA passa por validação antes de ser exibida; nenhum
plano gerado entra em vigor sem aprovação registrada; toda chamada é auditada
com prompt, resposta e custo.

Detalhes em **[docs/SEGURANCA.md](docs/SEGURANCA.md)**.

---

## Documentação

| Documento | Para quê |
|---|---|
| [docs/ESCOPO.md](docs/ESCOPO.md) | etapas, entregáveis e o que falta — sem termos técnicos |
| [docs/SETUP.md](docs/SETUP.md) | instalação, configuração de cada serviço e publicação |
| [docs/SEGURANCA.md](docs/SEGURANCA.md) | proteções, rotação de credenciais e LGPD |
| [docs/comandos-aluno.md](docs/comandos-aluno.md) | comandos do bot para o aluno (Telegram/WhatsApp), menu por categorias e Coach |
| [docs/comandos-coach.md](docs/comandos-coach.md) | comandos do bot para o coach/profissional |
| [docs/ESTRUTURA_PASTAS.md](docs/ESTRUTURA_PASTAS.md) | estrutura geral das pastas e organização do repositório |
| [docs/newfeatures.md](docs/newfeatures.md) | visão e backlog de features com IA |
| [docs/operacional/PLANO_ACAO.md](docs/operacional/PLANO_ACAO.md) | plano de ação atual (bots/Stripe no ar) |
| [docs/operacional/PLANO_SPRINTS.md](docs/operacional/PLANO_SPRINTS.md) | plano de sprints (features novas + cotas/custos IA) |
