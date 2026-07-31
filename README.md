# FitApp BR

Bot multifuncional para **Telegram e WhatsApp** com painel web, feito para
coaches — nutricionistas, personal trainers e profissionais de acompanhamento.

Um único backend em Node.js alimenta os dois bots e o site ao mesmo tempo.
Quando o coach publica uma dieta no painel, o aluno recebe no chat na hora.

---

## O que o sistema faz

**Para o aluno, no chat**
Anamnese guiada · registro de peso e medidas · check-in diário com sequência ·
consulta de dieta e treino · resumo de progresso · fotos de progresso ·
assinatura pelo `/planos` · lembretes no fuso certo · exclusão dos próprios dados

**Para o coach, no painel**
Lista de alunos e quem está sumido · ficha completa com gráfico de peso e
alertas clínicos · criação e publicação de dietas e treinos · convites por
código · fila de revisão dos rascunhos de IA · área financeira

**Para o coach, no chat**
`/alunos` mostra quem sumiu · `/pendentes` lista rascunhos de IA a revisar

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
`students_profile_coach_consistency` impede que um aluno de professor exista sem
professor, ou que um aluno avulso tenha um.

O vínculo acontece por código de convite gerado no painel: o aluno manda
`/convite CODIGO` no bot e passa a ser "com professor". Quem chega sem código
vira avulso.

---

## Estrutura

```
apps/server/          backend — bots, API, IA, pagamentos
  src/domain/           regras puras: cálculos, guardrails, formatação
  src/flows/            conversa do bot (roteador e anamnese)
  src/messaging/        adapters de Telegram e WhatsApp
  src/repos/            acesso ao banco
  src/ai/               prompts, chamadas e auditoria de IA
  src/billing/          Stripe
  src/api/              REST consumido pelo painel
apps/web/             painel do coach (Next.js)
db/migrations/        esquema e políticas de acesso
docs/                 escopo, instalação e segurança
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
npm test          # 117 testes de lógica (134 com TEST_DATABASE_URL)
npm run typecheck # verificação de tipos nos dois projetos
npm run build     # build de produção
npm run db:push   # aplica migrações pendentes

node scripts/setup.mjs        # configura tudo pela API (idempotente)
node scripts/doctor.mjs       # diagnostica cada integração
node scripts/create-coach.mjs "Nome" email@dominio.com "Nutricionista" "CRN-3 123"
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
