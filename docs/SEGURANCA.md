# Segurança e privacidade

Este sistema guarda dados de saúde de pessoas reais e movimenta pagamentos.
Duas categorias que merecem cuidado acima do normal.

---

## Credenciais que precisam ser trocadas

Durante a negociação do projeto, estas credenciais foram enviadas em texto aberto
numa conversa de plataforma freelance:

| Credencial | Ação recomendada |
|---|---|
| Senha root do VPS | trocar; desabilitar login por senha, usar chave SSH |
| Senha da conta Supabase | trocar; reativar MFA |
| Senha da conta Stripe | trocar; **reativar MFA** |
| Token do bot do Telegram | revogar no @BotFather (`/revoke`) e gerar novo |
| Chave da OpenRouter | revogar no painel e gerar nova |

**Por que isso importa, sem drama:** mensagem de chat fica armazenada no servidor
da plataforma, aparece em backup, e pode ser lida por qualquer pessoa com acesso
àquela conta — hoje ou daqui a dois anos. A mesma senha (`D4k1sh1m3t@`) foi usada
em VPS, Supabase e Stripe, então uma única exposição alcança os três.

A chave da OpenRouter é cobrada por uso: se vazar, a conta paga pelo uso de
terceiros. E o Stripe movimenta dinheiro de verdade — é a última conta do mundo
onde vale a pena deixar o MFA desligado.

Trocar tudo leva uns dez minutos e encerra o assunto.

## Como dar acesso a um desenvolvedor, sem entregar a conta

Senha de conta dá acesso total e não tem como ser limitada nem auditada. O
caminho correto é chave com escopo:

| Serviço | Em vez de senha, forneça |
|---|---|
| Supabase | convite de membro no projeto (Settings → Team), ou `service_role key` |
| Stripe | chave restrita (Developers → API keys → Restricted key) |
| VPS | usuário próprio + chave SSH pública, sem root |
| Telegram | apenas o token do bot |
| OpenRouter | chave separada, com limite de gasto configurado |

A vantagem prática: cada acesso é revogável isoladamente e aparece no log de
auditoria. Se algo der errado, dá para saber qual chave foi usada e desligar só
aquela — sem trocar a senha da conta inteira e derrubar o resto junto.

---

## Proteções implementadas no sistema

### Acesso a dados

- **Row Level Security** ativa em todas as tabelas. Um coach só enxerga os
  próprios alunos, imposto pelo banco — não por um `if` na aplicação, que
  alguém pode esquecer de escrever numa rota nova.
- Tabelas internas do bot (`messages`, `conversation_states`, `scheduled_jobs`,
  `stripe_events`) ficam com RLS ligada e **nenhuma** política: são inalcançáveis
  por qualquer sessão de usuário.
- A `service_role key` existe só no servidor. Nunca é embarcada no painel.
- Toda rota da API que recebe um id de aluno confirma o vínculo com o coach
  logado antes de responder.

### Webhooks

Os três endpoints públicos validam origem antes de processar:

| Endpoint | Validação |
|---|---|
| `/webhooks/telegram` | header secreto comparado com `TELEGRAM_WEBHOOK_SECRET` |
| `/webhooks/whatsapp` | HMAC SHA-256 (`X-Hub-Signature-256`) com `timingSafeEqual` |
| `/webhooks/stripe` | assinatura verificada pelo SDK oficial |

Sem isso, qualquer pessoa que descobrisse a URL poderia forjar mensagens em nome
de qualquer aluno — ou simular um pagamento aprovado.

### Pagamentos

- Eventos do Stripe são registrados por id antes de serem processados. Um evento
  reenviado colide na chave primária e é ignorado, então cobrança duplicada não
  vira acesso duplicado.
- Falha ao processar devolve 500 de propósito: a Stripe reenvia, e a idempotência
  cobre a repetição.
- O sistema nunca vê número de cartão. Todo o pagamento acontece no checkout
  hospedado pela Stripe.

### Inteligência artificial

- A IA se recusa a prescrever para menores, gestantes, pessoas com histórico de
  transtorno alimentar, doença crônica, medicação contínua ou IMC extremo.
- Nenhum plano gerado por IA entra em vigor sozinho: ou o profissional aprova,
  ou o aluno avulso aceita explicitamente o disclaimer. As duas situações ficam
  registradas com data e autor.
- Toda chamada ao modelo é gravada com prompt, resposta, custo e latência — é o
  que permite responder "por que a IA sugeriu isso?" meses depois.
- Calorias e macros são calculados por fórmula, não pelo modelo.
- Teto de gasto diário configurável.

### Log

Tokens, chaves, senhas e cookies são redigidos antes de qualquer coisa ir para o
log. Objetos de erro de bibliotecas HTTP carregam headers inteiros com
frequência, e log costuma acabar em disco ou num agregador de terceiros.

---

## Privacidade dos alunos (LGPD)

O sistema guarda dados de saúde, que a LGPD trata como **dado pessoal sensível**
(art. 5º, II) e exige base legal específica.

Já implementado:

- Consentimento explícito registrado com data antes de qualquer coleta
  (`terms_accepted_at`, `health_disclaimer_ack_at`).
- Finalidade declarada ao aluno na primeira mensagem.
- Exclusão em cascata: apagar o aluno apaga anamnese, medidas, check-ins, planos
  e mensagens.
- `/apagar` implementado de ponta a ponta: confirmação em duas etapas no bot,
  remoção das fotos do bucket privado e RPC `delete_student_data` que apaga os
  dados de saúde e anonimiza o histórico financeiro (guarda fiscal preservada).

Recomendado antes de operar comercialmente:

- [ ] Política de privacidade publicada, com link no fluxo de aceite do bot
- [ ] Definir e aplicar prazo de retenção para ex-alunos
- [ ] Rotina de backup do Supabase com restauração testada
- [ ] Se houver equipe, contrato de operador com quem acessar os dados

> Não sou advogado e isto não é orientação jurídica. Para um produto que lida
> com dados de saúde de terceiros, vale uma consulta com quem é da área — o
> custo é pequeno perto do risco.

---

## Antes de abrir para alunos reais

- [ ] Todas as credenciais da tabela acima rotacionadas
- [ ] MFA reativado no Stripe e no Supabase
- [ ] SSH por chave, login por senha desabilitado, root sem acesso direto
- [ ] Firewall liberando só 22, 80 e 443
- [ ] `.env` com permissão `600` e fora do controle de versão
- [ ] HTTPS funcionando (o Caddy resolve, mas confirme)
- [ ] Backup automático do banco ativado
- [ ] `AI_DAILY_BUDGET_CENTS` configurado
- [ ] Webhook do Stripe testado com `stripe trigger`
- [ ] Política de privacidade publicada
