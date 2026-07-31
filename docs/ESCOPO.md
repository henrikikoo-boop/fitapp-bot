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
| 134 testes automatizados, incluindo integração com banco real | ✅ |

**Como conferir:** `npm test` — a suíte roda em cerca de 1 segundo e valida
regras de segurança da IA, cálculos nutricionais, validação de respostas,
agendamento por fuso horário e assinatura dos webhooks.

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
| Convite por código: aluno entra na carteira de um coach | ✅ |
| Coach usa o bot: ver quem sumiu e o que falta revisar | ✅ |
| Lembretes automáticos de check-in, no fuso de cada aluno | ✅ |
| Exclusão de dados a pedido do aluno (LGPD), incluindo as fotos | ✅ |

**A regra central, implementada e testada:** o aluno com professor **consulta**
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
| Produtos configurados (Básico R$ 29,90 · IA R$ 49,90 · Coach) | ✅ |

Os valores no arquivo de configuração são sugestões — mude à vontade.

---

### Etapa 6 — Segunda plataforma e entrega 🔶 pronta, aguardando ativação

| Entregável | Situação |
|---|---|
| Bot no Telegram | ✅ pronto |
| Bot no WhatsApp (API oficial da Meta) | ✅ código pronto |
| Validação de assinatura dos webhooks | ✅ |
| Tratamento da janela de 24h do WhatsApp | ✅ |
| Publicação em servidor com HTTPS automático | ✅ |
| Manual de uso | ✅ |
| **Ativação do WhatsApp com número real** | 🔶 depende da aprovação da Meta |

O WhatsApp está implementado e só precisa das credenciais da Meta. O processo
de aprovação da conta Business é do lado deles e costuma levar de alguns dias a
duas semanas — é o único item do projeto cujo prazo não está nas nossas mãos.

**Por isso a recomendação de começar pelo Telegram:** ele entra no ar hoje, você
valida o produto com alunos reais, e o WhatsApp entra depois sem nenhuma
reescrita. O código de regras de negócio é o mesmo para os dois; só o "tradutor"
de cada plataforma muda.

---

## O que você precisa disponibilizar

| Item | Custo | Situação |
|---|---|---|
| VPS (Hostinger) | já contratado | ✅ você tem |
| Supabase (banco de dados) | grátis para começar | ✅ você tem |
| Bot do Telegram | grátis | ✅ criado |
| Chave de IA (OpenRouter) | pago por uso, ~US$ 5/mês no início | ✅ você tem |
| Stripe verificado | taxa por transação | ✅ você tem |
| Domínio | ~R$ 40/ano | pendente |
| WhatsApp Business API | por conversa | pendente (aprovação Meta) |

**Sobre o Vercel:** não é mais necessário. O painel roda no próprio VPS junto
com o resto do sistema, com HTTPS automático. Isso resolve a limitação de plano
que você mencionou e ainda reduz uma dependência externa — um serviço a menos
para dar problema, e uma conta a menos para pagar.

---

## O que ainda falta para entrar no ar

Automatizei o máximo possível para que sobrasse quase nada de trabalho manual.
O que era "clicar em quatro painéis e copiar identificadores" virou isto:

```bash
node scripts/setup.mjs        # faz tudo pela API
node scripts/create-coach.mjs "Seu Nome" seu@email.com "Nutricionista" "CRN 123"
node scripts/doctor.mjs       # confere e diz o que falta
```

O `setup.mjs` sozinho: aplica o banco, cria o bucket das fotos, **cria os
produtos e preços na Stripe**, **cria o endpoint de webhook**, e registra o
webhook e o menu de comandos do Telegram. Pode rodar quantas vezes quiser —
nada é duplicado.

Sobra apenas:

1. **Apontar um domínio** para o IP do VPS (feito no painel do registrador).
2. **Subir o sistema**: `docker compose up -d --build`.
3. **Colar o `whsec_`** que o setup imprime, e reiniciar.

Se algo não funcionar, `node scripts/doctor.mjs` testa cada credencial de
verdade e diz a causa provável e o comando que resolve — em vez de deixar
alguém adivinhando por que o bot não responde.

O passo a passo detalhado está em [SETUP.md](SETUP.md).

---

## Uma observação importante sobre as credenciais

As senhas e chaves trocadas na conversa do projeto (VPS, Supabase, Stripe, token
do bot, chave da OpenRouter) circularam em texto aberto num chat. Recomendo
trocar todas antes de entrar em produção, e usar chaves de API com permissão
limitada em vez de senha de conta. O detalhamento está em
[SEGURANCA.md](SEGURANCA.md).

Não é alarmismo: a chave da OpenRouter é cobrada por uso e o Stripe movimenta
dinheiro de verdade. Trocar leva dez minutos e elimina o risco.
