# Escopo e entregáveis

Documento para acompanhamento do projeto. Sem termos técnicos: cada etapa
descreve **o que você vai conseguir ver e testar** ao final dela.

---

## Como o sistema é montado

Um único sistema central alimenta as três pontas ao mesmo tempo:

```
                    ┌──────────────────────┐
   Telegram ───────▶│                      │
                    │   Sistema central    │──────▶ Banco de dados
   WhatsApp ───────▶│  (alunos, dietas,    │        (Supabase)
                    │  treinos, cobranças) │
   Painel web ─────▶│                      │──────▶ IA (OpenRouter)
   App aluno ──────▶│                      │
   App coach ──────▶│                      │
                    └──────────────────────┘
                                │
                                └──────────▶ Stripe (pagamentos)
```

Isso importa por um motivo prático: quando o coach publica uma dieta no painel,
o aluno recebe no chat **na hora**. Não existe "sistema do bot" e "sistema do
site" para sincronizar depois.

---

## Etapas e entregáveis

### Etapa 1 — Base ✅ concluída

O alicerce sobre o qual todo o resto é construído.

| Entregável | Situação |
|---|---|
| Estrutura do banco de dados (alunos, dietas, treinos, medidas, cobranças) | ✅ |
| Separação de acesso: cada coach enxerga só os próprios alunos | ✅ |
| Fluxo de conversa do bot desenhado e implementado | ✅ |
| Ambiente de testes que sobe com um comando | ✅ |
| Instalação automatizada por script (setup + doctor) | ✅ |
| Criação do primeiro coach por um comando só | ✅ |
| 229 testes automatizados (54 suítes), incluindo integração com banco real | ✅ |

**Como conferir:** `npm test` — a suíte valida regras de segurança da IA,
cálculos nutricionais, validação de respostas, agendamento por fuso horário e
assinatura dos webhooks.

---

### Etapa 2 — Bot com gestão de alunos ✅ concluída

| Entregável | Situação |
|---|---|
| Cadastro automático do aluno na primeira mensagem | ✅ |
| Aceite de termos e aviso de saúde antes de qualquer coisa | ✅ |
| Anamnese completa — 16 perguntas, com perguntas condicionais | ✅ |
| Registro de peso | ✅ |
| Registro de medidas (cintura, quadril, peito, braço, coxa) | ✅ |
| Check-in diário (dieta, treino, energia, observações) | ✅ |
| Fotos de progresso, guardadas em bucket privado | ✅ |
| Consulta de dieta e treino pelo chat | ✅ |
| Resumo de progresso com sequência de dias e variação de peso | ✅ |
| Perfis separados: aluno avulso × aluno com professor | ✅ |
| Convite por código: aluno entra na carteira de um coach | ⛔ descontinuado (08/2026) — fim do modelo aluno × professor |
| Coach usa o bot: ver quem sumiu e o que falta revisar | ⛔ descontinuado (08/2026) — mesmo modelo |
| Lembretes automáticos de check-in, no fuso de cada aluno | ✅ |
| Exclusão de dados a pedido do aluno (LGPD), incluindo as fotos | ✅ |

**A regra central que valia, implementada e testada:** o aluno com professor **consulta**
prescrições e faz check-in — nunca cria nem edita. Quem prescreve é o
profissional.

---

### Etapa 3 — Painel web do coach ✅ concluída

| Entregável | Situação |
|---|---|
| Login seguro | ✅ |
| Visão geral: quem está sumido, quantos alunos ativos, receita do mês | ✅ |
| Lista de alunos com busca | ✅ |
| Ficha do aluno: gráfico de peso, anamnese, histórico de check-ins | ✅ |
| Alertas clínicos em destaque (alergias, medicação, lesões) | ✅ |
| Criação e edição de dietas e treinos | ✅ |
| Publicar plano → aluno recebe no chat imediatamente | ✅ |
| Geração de convites para alunos | ✅ |
| Funciona no celular | ✅ |
| Tema claro e escuro | ✅ |

---

### Etapa 4 — Inteligência artificial ✅ concluída

| Entregável | Situação |
|---|---|
| Sugestão de dieta a partir da anamnese | ✅ |
| Sugestão de treino a partir da anamnese | ✅ |
| Resumo de progresso escrito em linguagem natural | ✅ |
| Guardrails de segurança | ✅ |
| Disclaimers obrigatórios | ✅ |
| Fila de revisão: nada vai ao aluno sem aprovação do profissional | ✅ |
| Registro de auditoria de toda geração | ✅ |
| Teto de gasto diário com IA | ✅ |

**Sobre os guardrails.** Você pediu disclaimers pesados e a anamnese como base.
Foi assim que ficou — a IA **se recusa a gerar plano** nestes casos:

- menor de 18 anos
- gestante ou lactante
- histórico de transtorno alimentar
- doença crônica declarada (diabetes, hipertensão, tireoide…)
- uso contínuo de medicamento
- IMC abaixo de 17 ou acima de 35
- anamnese incompleta
- termos não aceitos

Em todos esses casos o bot encaminha a um profissional e **continua** registrando
peso, medidas e check-ins normalmente. Alergias e restrições nunca bloqueiam,
mas são tratadas como proibição absoluta dentro do plano.

E há uma segunda camada: mesmo quando a IA responde, o sistema **confere a
resposta** antes de mostrar. Plano abaixo de 1200 kcal, muito distante do alvo
calculado, com menos de 3 refeições ou com volume de treino absurdo é sinalizado.
As calorias e macros são calculados por fórmula (Mifflin-St Jeor), não pela IA —
modelo de linguagem erra conta, e essa parte não pode errar.

---

### Etapa 5 — Pagamentos ✅ concluída

| Entregável | Situação |
|---|---|
| Integração com Stripe | ✅ |
| Checkout de assinatura, direto pelo chat (`/planos`) | ✅ |
| Liberação automática de acesso ao pagar | ✅ |
| Bloqueio automático ao cancelar ou falhar cobrança | ✅ |
| Assinatura conferida a cada uso da IA, não só no perfil | ✅ |
| Área financeira no painel (recebido no mês, no total, falhas) | ✅ |
| Histórico de cobranças com link para o recibo | ✅ |
| Proteção contra cobrança processada em duplicidade | ✅ |
| Catálogo comercial no painel (aluno × profissional, com limites de uso) | ✅ |

Valores atuais do catálogo (em `apps/server/src/billing/catalog.ts`):

| Plano | Preço | Para quem |
|---|---|---|
| Aluno Starter | R$ 19,90/mês | aluno avulso, sem IA |
| Aluno Full | R$ 29,90/mês | aluno avulso com IA (7 dias grátis) |
| Aluno PRO | R$ 0 (legado) | aluno com professor — sem IA; mantido por compatibilidade |
| Profissional Starter | R$ 49,90/mês | coach com 10 gerações de IA por aluno |
| Profissional Growth | R$ 119,90/mês | coach com mais limites (600 min áudio) |
| Profissional TOP | R$ 189,90/mês | coach completo (7 dias grátis) |

> Os valores são sugestões — mude à vontade. O bot `/planos` ainda usa a tabela
> `products` (preços legados do seed); a unificação do catálogo é pendência do
> `docs/operacional/PLANO_ACAO.md` (Fase 2.8).

---

### Etapa 6 — Segunda plataforma e entrega ✅ no ar

| Entregável | Situação |
|---|---|
| Bot no Telegram | ✅ **no ar** (webhook ativo em produção) |
| Bot no WhatsApp (API oficial da Meta) | ✅ código pronto |
| WhatsApp via Evolution API (Docker) | ✅ **no ar** (`evolution:true` verificado em 06/08) |
| Validação de assinatura dos webhooks | ✅ |
| Tratamento da janela de 24h do WhatsApp | ✅ |
| Publicação em servidor com HTTPS automático | ✅ (`app.rafiqueai.com.br`) |
| Manuals de uso (aluno e coach) | ✅ `docs/comandos-aluno.md` e `docs/comandos-coach.md` |

O WhatsApp está implementado nos dois caminhos (Meta e Evolution) e **ativo**
via Evolution API. O caminho oficial da Meta continua disponível para o futuro
(trocar `WHATSAPP_PROVIDER` e preencher as credenciais da Meta). O código de
regras de negócio é o mesmo para os dois; só o "tradutor" de cada plataforma
muda.

---

### Etapa 7 — IA expandida, voz e apps móveis ✅ concluída (núcleo)

| Entregável | Situação |
|---|---|
| Avaliação corporal por foto (`/avaliacao`) | ✅ |
| Registro de refeição ligado ao plano (`/refeicao`, toque ou foto) | ✅ |
| Coach unificado: revisar ou propor ajuste (`/coach`; aliases `/segundaopiniao`, `/ajustar`) | ✅ |
| Menu do aluno por categorias (`/menu`: Hoje · Plano · Progresso · Conta) | ✅ |
| Registro de treino por série (`/treinando`) | ✅ |
| Hábitos e sequências (`/habitos`) | ✅ |
| Relatório em PDF (`/relatorio`) | ✅ |
| Mensagens de voz transcritas com Whisper (OpenRouter `openai/whisper-1`) | ✅ |
| App móvel do aluno (Ascenda, Expo) | ✅ núcleo entregue |
| App móvel do coach (Ascenda Coach, Expo) | ✅ núcleo entregue |
| Painel web: custos de IA, revisão de rascunhos, agenda e inbox | ✅ |

Os apps móveis não estão publicados nas lojas ainda (ver
`docs/archive/RELEASE_READINESS.md`); o produto opera hoje pelos bots e painel.

---

## O que você precisa disponibilizar

| Item | Custo | Situação |
|---|---|---|
| VPS (Hostinger) | já contratado | ✅ você tem |
| Supabase (banco de dados) | grátis para começar | ✅ você tem |
| Bot do Telegram | grátis | ✅ criado e ativo |
| Chave de IA (OpenRouter) | pago por uso, ~US$ 5/mês no início | ✅ você tem |
| Stripe verificado | taxa por transação | ✅ você tem |
| Domínio | ~R$ 40/ano | ✅ `app.rafiqueai.com.br` ativo |
| WhatsApp via Evolution API (Docker) | grátis | ✅ ativo |
| WhatsApp Business API (Meta) | por conversa | opcional (aprovação Meta) |

**Sobre o Vercel:** não é mais necessário. O painel roda no próprio VPS junto
com o resto do sistema, com HTTPS automático. Isso resolve a limitação de plano
que você mencionou e ainda reduz uma dependência externa — um serviço a menos
para dar problema, e uma conta a menos para pagar.

---

## O que ainda falta para entrar no ar

O sistema está **no ar** em `app.rafiqueai.com.br`: Telegram, WhatsApp
(Evolution), IA (OpenRouter) e Stripe ativos. Restam as pendências do
[`docs/operacional/PLANO_ACAO.md`](docs/operacional/PLANO_ACAO.md):

1. **Unificar o catálogo de planos** entre o bot (`products`) e o painel
   (`billing_plans`) — Fase 2.8 (agora também Fase 9 do
   [`docs/operacional/PLANO_ACAO_BOT_2026-08.md`](docs/operacional/PLANO_ACAO_BOT_2026-08.md)).
2. **Rotacionar credenciais** trocadas em texto aberto (token do Telegram,
   chaves Stripe/OpenRouter, service role) — Fase 6.
3. **Testes com número real de WhatsApp** (Meta) quando aprovado.
4. **Publicação dos apps móveis** nas lojas (EAS) — planejado, não bloqueia o
   uso pelos bots/painel.
5. **Próximas features do bot** (a partir de 08/2026): `/codigo` (promoções,
   trial, influencers), streaming do Coach IA, PDFs de dieta/treino,
   feedback pós-envio, anamnese com "agora não" e inline queries — ver
   `PLANO_ACAO_BOT_2026-08.md`.

O `setup.mjs` e o `doctor.mjs` continuam sendo os atalhos para configurar e
diagnosticar qualquer integração.

---

## Uma observação importante sobre as credenciais

As senhas e chaves trocadas na conversa do projeto (VPS, Supabase, Stripe, token
do bot, chave da OpenRouter) circularam em texto aberto num chat. Recomendo
trocar todas antes de entrar em produção, e usar chaves de API com permissão
limitada em vez de senha de conta. O detalhamento está em
[SEGURANCA.md](SEGURANCA.md).

Não é alarmismo: a chave da OpenRouter é cobrada por uso e o Stripe movimenta
dinheiro de verdade. Trocar leva dez minutos e elimina o risco.
