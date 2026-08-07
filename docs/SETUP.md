# Instalação e publicação

---

## Caminho rápido (recomendado)

Se você já tem as chaves de API no `.env`, três comandos resolvem tudo. Não é
preciso clicar em painel nenhum:

```bash
node scripts/setup.mjs        # migrações, seed, bucket, produtos e webhooks
node scripts/create-coach.mjs "Ana Souza" ana@clinica.com "Nutricionista" "CRN-3 12345"
node scripts/doctor.mjs       # confere tudo e diz o que ainda falta
```

O `setup.mjs`:

- aplica as migrações e o seed;
- cria o bucket **privado** das fotos de progresso;
- cria os produtos e preços na Stripe e grava os `price_id` no banco;
- cria o endpoint de webhook da Stripe e imprime o `whsec_` para você colar;
- registra o webhook do Telegram e o menu de comandos do bot.

É seguro rodar quantas vezes quiser: nada é duplicado. Use `--dry-run` para ver
o que ele faria antes de aplicar.

O `doctor.mjs` testa cada credencial de verdade — não só se a variável existe —
e, para cada falha, diz a causa provável e o comando que resolve.

> As seções abaixo explicam onde obter cada chave e o que cada serviço faz.
> Leia se algo der errado ou se quiser entender o que está acontecendo; para
> instalar, os três comandos acima bastam.

---

## 1. Rodar na sua máquina

```bash
npm install
cp .env.example .env
```

Preencha no mínimo estas quatro variáveis no `.env`:

```
PUBLIC_URL=https://seu-tunel.ngrok.app
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...
DATABASE_URL=postgresql://postgres:SENHA@db.xxxx.supabase.co:5432/postgres
```

Aplique o banco:

```bash
npm run db:seed     # cria as tabelas e os produtos iniciais
```

Suba:

```bash
npm run dev         # backend  → http://localhost:3000
npm run dev:web     # painel   → http://localhost:3001
```

Confira: `curl http://localhost:3000/health` deve responder `{"status":"ok",...}`.
O campo `features` mostra o que está ativo — cada integração liga sozinha
quando as variáveis dela aparecem no `.env`.

### Testar o bot localmente

O Telegram precisa de uma URL pública para entregar as mensagens. Use um túnel:

```bash
npx ngrok http 3000
```

Cole a URL `https://...` gerada em `PUBLIC_URL` e reinicie. O webhook é
registrado sozinho na partida.

---

## 2. Configurar cada serviço

### Supabase

1. **Project Settings → API** → copie `URL` e `service_role key`.
2. **Project Settings → Database** → copie a *Connection string* (URI).
3. **Authentication → Providers** → deixe **Email** habilitado.
4. Rode `npm run db:seed`.

Criar o primeiro coach — um comando, que já cria o login e faz o vínculo:

```bash
node scripts/create-coach.mjs "Ana Souza" ana@clinica.com "Nutricionista" "CRN-3 12345"
```

O script imprime uma senha temporária. Entregue por canal seguro e peça a troca
no primeiro acesso.

> **Por que um script e não SQL na mão:** o campo `auth_user_id` é o que liga o
> login ao perfil de coach. Esquecer esse vínculo faz o painel responder
> "usuário sem perfil de coach" sem explicar o motivo — era o erro mais fácil
> de cometer em toda a instalação.

### Telegram

1. Fale com [@BotFather](https://t.me/BotFather) → `/newbot`.
2. Copie o token para `TELEGRAM_BOT_TOKEN`.
3. Gere um segredo de webhook e coloque em `TELEGRAM_WEBHOOK_SECRET`:
   ```bash
   openssl rand -hex 32
   ```
4. Reinicie. O webhook e o **menu de comandos `/`** se registram sozinhos
   (`setWebhook` + `setMyCommands` no boot — ver `messaging/telegram.ts`).

Lista registrada automaticamente (curta, para caber no app Telegram):

```
menu - Menu por categorias
checkin - Check-in do dia
peso - Registrar peso
agua - Registrar água
treinando - Registrar séries do treino
refeicao - Registrar refeição
dieta - Ver dieta
treino - Ver treino
progresso - Resumo de progresso
coach - Coach: revisar ou ajustar plano
perfil - Seus dados
ajuda - Lista de comandos
```

Os demais comandos (`/medidas`, `/anamnese`, `/relatorio`, aliases
`/segundaopiniao` / `/ajustar`, etc.) continuam válidos se digitados; a lista
completa está em [`comandos-aluno.md`](comandos-aluno.md) e no `/ajuda` do bot.

> Se preferir manter o BotFather à mão: `/setcommands` com a lista acima. Após
> cada deploy com `setMyCommands`, a API do Telegram sobrescreve o que estiver
> no BotFather para o escopo padrão do bot.

### Vincular coaches e alunos

O sistema tem três perfis, e dois deles dependem de um código de convite gerado
no painel (**Alunos → Convites**):

| Quem | Comando no bot | O que acontece |
|---|---|---|
| Coach | `/vincular CODIGO` | conecta o chat do profissional ao perfil dele |
| Aluno | `/convite CODIGO` | entra na carteira do coach e vira perfil "com professor" |

Códigos valem 7 dias e são de uso único. Um convite de aluno só é gerado se
houver vaga no plano do coach — o limite é conferido na geração, não no resgate,
para o aluno não levar erro no chat.

Aluno que chega sem código vira **avulso** (perfil básico) e pode assinar pelo
`/planos`.

### OpenRouter (IA)

1. Crie a chave em [openrouter.ai/keys](https://openrouter.ai/keys) → `OPENROUTER_API_KEY`.
2. Escolha o modelo em `AI_MODEL`. Trocar aqui não exige mexer em código.
3. Ajuste `AI_DAILY_BUDGET_CENTS` — teto de gasto diário, em centavos de dólar.

Sugestões de modelo (padrões do repositório — troque em `AI_MODEL`,
`AI_FALLBACK_MODEL` e `AI_PHOTO_MODEL`):

| Modelo | Perfil |
|---|---|
| `tencent/hy3-preview` | padrão atual do produto (texto) |
| `deepseek/deepseek-v4-pro` | fallback automático quando o primário falha |
| `openai/gpt-4o-mini` | visão — avaliação corporal por foto |
| `openai/whisper-1` | transcrição de voz (`WHISPER_MODEL`) |

> **Deixe `AI_DAILY_BUDGET_CENTS` sempre configurado.** É o que impede um laço
> de retry mal comportado de queimar a chave inteira numa madrugada.

### Stripe

Os **produtos e preços são criados automaticamente** pelo `setup.mjs` (lê o
catálogo do banco — `products` legado e `billing_plans` — e sincroniza com a
Stripe usando `lookup_key`). Nada para cadastrar na mão.

1. **Developers → Webhooks → Add endpoint**
   - URL: `https://seudominio.com.br/webhooks/stripe`
   - Eventos: `checkout.session.completed`, `customer.subscription.created`,
     `customer.subscription.updated`, `customer.subscription.deleted`,
     `invoice.paid`, `invoice.payment_failed`
2. Copie o *Signing secret* (`whsec_...`) para `STRIPE_WEBHOOK_SECRET`.

Teste antes de ir para produção:

```bash
stripe listen --forward-to localhost:3000/webhooks/stripe
stripe trigger checkout.session.completed
```

### WhatsApp (Meta Cloud API)

1. [developers.facebook.com](https://developers.facebook.com) → novo app tipo **Business**.
2. Adicione o produto **WhatsApp** e pegue o `Phone number ID`.
3. Gere um token permanente (System User com permissão `whatsapp_business_messaging`).
4. Preencha:
   ```
   WHATSAPP_PHONE_NUMBER_ID=...
   WHATSAPP_ACCESS_TOKEN=...
   WHATSAPP_VERIFY_TOKEN=um-texto-que-voce-inventa
   WHATSAPP_APP_SECRET=...        # App Settings → Basic → App Secret
   ```
5. **WhatsApp → Configuration → Webhook**
   - URL: `https://seudominio.com.br/webhooks/whatsapp`
   - Verify token: o mesmo de `WHATSAPP_VERIFY_TOKEN`
   - Assine o campo `messages`.

> **Janela de 24 horas.** A Meta só permite mensagem livre até 24h após a última
> mensagem do aluno. Fora disso, apenas *templates* aprovados. O sistema já
> respeita esse limite e não envia o que seria rejeitado — mas para lembretes
> fora da janela é preciso cadastrar e aprovar um template na Meta.

### WhatsApp (Evolution API — via Docker)

Alternativa ao provedor oficial da Meta, sem aprovação: roda a Evolution API em
container com o WhatsApp Web do número. É o caminho usado na produção atual
(antes das credenciais Meta). Depende do perfil `evolution` do Compose:

```bash
docker compose --profile evolution up -d --build   # sobe evolution + postgres-evolution
```

Variáveis no `.env`:

```
WHATSAPP_PROVIDER=evolution
EVOLUTION_API_URL=http://evolution:8080
EVOLUTION_API_KEY=...
EVOLUTION_INSTANCE=ascenda
EVOLUTION_SERVER_URL=https://seudominio.com.br
EVOLUTION_DATABASE_URL=postgresql://evolution:SENHA@postgres-evolution:5432/evolution
EVOLUTION_WEBHOOK_SECRET=...
```

Depois de subir, criar a instância, parear o QR do WhatsApp Web e apontar o
webhook da instância para `https://seudominio.com.br/webhooks/evolution`
(aceita o `apikey` do envelope ou o `EVOLUTION_WEBHOOK_SECRET` custom). O passo
a passo completo está em `docs/operacional/PLANO_ACAO.md` (Fase 3).

> **Estado atual:** na produção o WhatsApp está **ativo** via Evolution
> (`evolution:true` no boot, verificado em 06/08). A API oficial da Meta segue
> disponível como alternativa.

---

## 3. Publicar no VPS

Requisitos: Docker e Docker Compose instalados, e um domínio apontando para o IP.

```bash
git clone <seu-repositorio> fitapp && cd fitapp
cp .env.example .env
nano .env                          # preencha tudo, incluindo DOMAIN e ACME_EMAIL
docker compose up -d --build
```

O Caddy pede o certificado HTTPS sozinho na primeira subida. Confira:

```bash
curl https://seudominio.com.br/health
docker compose logs -f server
```

Aplicar as migrações em produção:

```bash
docker compose exec server node scripts/db-push.mjs
```

Atualizar depois de uma mudança:

```bash
git pull && docker compose up -d --build
```

### Recomendações de servidor

```bash
# Firewall: só 80, 443 e SSH
ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable

# SSH por chave, sem senha e sem root direto
# Em /etc/ssh/sshd_config:
#   PermitRootLogin no
#   PasswordAuthentication no
systemctl reload sshd
```

---

## 4. Verificação automática do banco

Antes de testar na mão, dá para validar o esquema inteiro contra um Postgres
de verdade. Estes testes aplicam as 25 migrações do zero e conferem o que mais
importa: as restrições de integridade, as políticas de acesso e a função de
exclusão de dados.

```bash
# Contra um Postgres local (qualquer um serve — é descartável)
TEST_DATABASE_URL=postgres://usuario@127.0.0.1:5432/fitapp_test npm test
```

O que é verificado, e por que cada item importa:

| Verificação | O que quebraria sem ela |
|---|---|
| Aluno "com professor" exige coach | aluno sem professor entraria no perfil errado |
| Aluno avulso não pode ter professor | perfil e vínculo divergiriam silenciosamente |
| Um só plano ativo por tipo | aluno com duas dietas ativas ao mesmo tempo |
| Plano de IA ativo exige auditoria | prescrição automática sem rastro de origem |
| Um check-in por dia | série de aderência corrompida |
| Código de convite é único e de uso único | dois alunos usando o mesmo convite |
| **Coach só enxerga os próprios alunos** | vazamento de dados de saúde entre carteiras |
| **Coach não consegue roubar aluno alheio** | sequestro de carteira por requisição forjada |
| Tabelas internas do bot inacessíveis | histórico de conversa exposto no painel |
| Sessão sem login não lê nada | dados abertos a qualquer requisição |
| Exclusão apaga saúde e anonimiza financeiro | violação de LGPD ou de guarda fiscal |

Sem `TEST_DATABASE_URL` a suíte pula essa parte e roda só os testes de lógica —
`npm test` continua funcionando numa máquina sem banco.

> Rodar isto contra o Supabase de produção **não** é recomendado: o teste
> recria o schema `public` do zero. Use um banco descartável.

---

## 5. Testar de ponta a ponta

Checklist antes de liberar para alunos reais:

- [ ] `/health` responde e mostra as integrações esperadas em `features`
- [ ] `/start` no bot cria o aluno e mostra os termos
- [ ] Aceitar os termos inicia a anamnese
- [ ] A anamnese completa marca o aluno como ativo
- [ ] `/peso` registra e compara com o anterior
- [ ] `/checkin` completo grava e mostra a sequência
- [ ] Login no painel funciona e lista o aluno de teste
- [ ] Publicar uma dieta pelo painel → chega no chat na hora
- [ ] `/vincular CODIGO` conecta o chat do coach; `/alunos` responde no bot
- [ ] `/convite CODIGO` vincula um aluno e muda o perfil para "com professor"
- [ ] Um aluno com professor **não** recebe oferta de gerar plano por IA
- [ ] A IA recusa gerar para um perfil com condição de saúde declarada
- [ ] `/planos` lista os produtos e abre o checkout do Stripe
- [ ] Um pagamento de teste no Stripe libera o perfil com IA
- [ ] `/apagar` pede confirmação e remove os dados do aluno
- [ ] Um lembrete de check-in fica agendado após o primeiro check-in
      (`select * from scheduled_jobs where completed_at is null`)

---

---

## Problemas comuns

**O bot não responde.** Verifique se `PUBLIC_URL` está com `https://` e acessível
de fora. Confirme em `https://api.telegram.org/bot<TOKEN>/getWebhookInfo` — o
campo `last_error_message` costuma dizer exatamente o que está errado.

**"Configuração inválida (.env)".** O servidor lista quais variáveis faltam e
para de propósito, em vez de subir quebrado e falhar dentro de um webhook.

**Painel diz "usuário sem perfil de coach".** Falta a linha em `coaches` com o
`auth_user_id` correto. Veja a seção do Supabase acima.

**Webhook do Stripe com 400.** Quase sempre é o `STRIPE_WEBHOOK_SECRET` de outro
endpoint. Cada endpoint tem o seu.

**IA responde "limite diário atingido".** `AI_DAILY_BUDGET_CENTS` foi alcançado.
Aumente o valor ou espere 24 horas.
