# Plano de refatoração e desenvolvimento mobile

**Status:** proposta de execução completa

**Objetivo principal:** refatorar a base atual, estabilizar contratos e testes
e, imediatamente depois, iniciar o desenvolvimento de um aplicativo único para
Android e iOS.

## 1. Contexto e problema arquitetural

O Cadia possui um backend único para Telegram, WhatsApp e painel web. A base
atual já tem separações importantes: domínio sem dependência de canal,
adapters de mensageria, migrações PostgreSQL incrementais com RLS e testes
próximos aos módulos.

O desenvolvimento mobile muda a prioridade arquitetural. O aplicativo não
deve ser um sistema paralelo: será mais um canal para os mesmos alunos, planos,
check-ins, medidas, mensagens, notificações e recursos de IA. Para isso, o
backend precisa ter contratos estáveis, web e mobile precisam consumir o mesmo
SDK, e o aplicativo precisa funcionar com conectividade intermitente sem
transformar SQLite em uma segunda fonte de verdade.

### Problemas atuais

- A API está concentrada em
  [`apps/server/src/api/routes.ts`](../apps/server/src/api/routes.ts).
- Existiam dois caminhos de cliente de IA (`client.ts` e
  `client-updated.ts`); o caminho obsoleto foi **removido** na Fase 2
  (ver §18.2) — hoje há um único [`apps/server/src/ai/client.ts`](../apps/server/src/ai/client.ts).
- Os fluxos conversacionais estão concentrados em
  [`apps/server/src/flows/router.ts`](../apps/server/src/flows/router.ts) e
  [`apps/server/src/flows/anamnesis.ts`](../apps/server/src/flows/anamnesis.ts).
- Contratos HTTP ainda não são um pacote comum ao backend, web e mobile.
- O web usa chamadas locais em [`apps/web/lib/api.ts`](../apps/web/lib/api.ts),
  sem um SDK compartilhado.
- O scheduler em
  [`apps/server/src/jobs/scheduler.ts`](../apps/server/src/jobs/scheduler.ts)
  funciona para o volume atual, mas push, sincronização e retries exigem fila
  distribuída e observabilidade específica.

## 2. Objetivos

1. Refatorar o backend como monólito modular, preservando o comportamento atual.
2. Criar contratos versionados e um SDK TypeScript compartilhado.
3. Adotar ORM tipado sem abandonar as migrações SQL já aplicadas.
4. Introduzir Redis para cache, rate limiting, locks efêmeros e jobs.
5. Criar um aplicativo mobile único para Android e iOS.
6. Usar TanStack Query para estado remoto, cache, mutations e invalidação.
7. Usar SQLite local com Drizzle ORM para offline, cache durável e outbox.
8. Implementar sincronização idempotente, retomável e observável.
9. Compartilhar domínio, contratos, SDK, tokens e validações quando isso
   reduzir duplicação real.
10. Entregar uma base preparada para publicação e operação nas duas lojas.

## 3. Não objetivos

- Criar microserviços durante a primeira refatoração.
- Expor PostgreSQL diretamente ao aplicativo mobile.
- Usar SQLite como fonte autoritativa de identidade, billing ou dados clínicos.
- Reescrever regras clínicas, comerciais ou de cobrança sem requisito de
  produto.
- Criar sincronização genérica para todas as entidades antes de validar os
  primeiros fluxos offline.
- Adicionar WebSocket, wearables ou chat em tempo real antes de estabilizar
  autenticação, contratos, sync e notificações básicas.

## 4. Restrições, premissas e critérios de sucesso

### Restrições

- Fastify permanece como API e serviços backend; Next.js permanece como web.
- Supabase Auth e PostgreSQL permanecem como autenticação e persistência
  principais.
- Android e iOS usam a mesma base de código, com módulos nativos apenas quando
  necessários.
- Migrações em [`db/migrations/`](../db/migrations/) não devem ser editadas.
- **Migrações `0026`–`0028` são `PINNED` (nunca aplicadas em produção).**
  Política definida em 07/08/2026 (plano do bot, decisão 1): o modelo
  "aluno × professor" foi descontinuado no código, mas a base mantém as
  tabelas legadas (`coaches`, `invite_codes`, `agenda_*`, `sync_*`,
  `billing_connected_accounts`) **somente para leitura/reporting — sem
  migração destrutiva**. O guardião é `scripts/db-push.mjs` (conjunto
  `PINNED`). Antes de reverter essa política: confirmar com o dono do
  produto e atualizar este documento.
- Dados de saúde, tokens e segredos não podem aparecer em logs.
- O app deve continuar funcional online mesmo se o modo offline for
  temporariamente desativado.

### Premissas

- O monorepo continua usando npm workspaces na primeira etapa.
- O aplicativo mobile é inicialmente direcionado ao aluno; o painel web segue
  como experiência principal do coach.
- Backend e worker podem ser implantados no mesmo ambiente inicialmente.
- Redis estará disponível em desenvolvimento, staging e produção antes de
  ativar jobs distribuídos.
- Expo Application Services será usado para builds, credenciais, submissão e
  atualizações OTA compatíveis com o binário instalado.

### Critérios de sucesso

| Área | Evidência esperada |
|---|---|
| Backend | API modular, typecheck, build e testes sem regressão dos canais atuais. |
| Contratos | Web e mobile usam o SDK; nenhum importa repositório interno do backend. |
| ORM | Queries novas são tipadas e testadas; SQL existente continua reproduzível. |
| Mobile | Um projeto gera builds Android e iOS com auth, navegação e logout. |
| Offline | Anamnese, check-in e medidas podem ser iniciados sem rede e sincronizados depois. |
| Sync | Retry não duplica mutations; conflitos possuem regra explícita. |
| Segurança | Tokens ficam em storage seguro; RLS e autorização são testados. |
| Operação | API, jobs, sync, push e IA possuem logs correlacionados e métricas. |
| Release | Staging reproduzível, builds assinados e checklist de loja concluído. |

## 5. Arquitetura recomendada

### 5.1 Princípios

1. **Servidor como fonte de verdade:** PostgreSQL/Supabase é autoritativo para
   identidade, vínculo coach-aluno, planos, medidas, billing e auditoria.
2. **Mobile local-first controlado:** SQLite guarda projeção local, cache e
   operações pendentes; não confirma efeitos financeiros sozinho.
3. **Contrato antes do consumidor:** auth, erros, paginação, cursor e sync são
   definidos antes das telas que dependem deles.
4. **Uma regra, vários canais:** cálculos e validações compartilháveis ficam em
   pacotes puros ou no backend; telas não duplicam regra clínica.
5. **Idempotência por padrão:** toda mutation mobile, webhook e job externo tem
   identificador reutilizável em retries.
6. **Segurança fail-closed:** falha de auth, quota, sync ou validação não
   concede acesso nem aplica efeito parcial.

### 5.2 Stack

| Tecnologia | Responsabilidade |
|---|---|
| Fastify | API HTTP, webhooks, auth de request e rotas modulares. |
| Supabase Auth | Identidade, sessão, refresh e recuperação de conta. |
| PostgreSQL/Supabase | Fonte de verdade, RLS, transações e auditoria. |
| Drizzle ORM | Queries tipadas em PostgreSQL e SQLite; adoção gradual. |
| SQL migrations | Histórico operacional do banco e políticas RLS. |
| Redis | Cache curto, rate limit, locks efêmeros e transporte de jobs. |
| BullMQ | Retries, backoff, dead-letter e execução assíncrona. |
| Next.js | Painel web do coach. |
| React Native + Expo | Aplicativo único Android/iOS. |
| Expo Router | Navegação, grupos de auth e deep links. |
| TanStack Query | Estado remoto, cache, mutations e invalidação. |
| SQLite | Cache durável, dados offline e outbox local. |
| Expo SecureStore | Access/refresh tokens e segredos da sessão. |
| Expo Notifications | Push via APNs/FCM e tokens de dispositivo. |
| Maestro | E2E cross-platform de fluxos críticos. |

### 5.3 Pacotes compartilhados

- [`packages/contracts/`](../packages/contracts/) — schemas Zod, tipos de
  request/response, erros, paginação, sync e eventos públicos.
- [`packages/domain-core/`](../packages/domain-core/) — cálculos puros de
  nutrição, composição corporal, progresso e validações portáveis.
- [`packages/sdk/`](../packages/sdk/) — cliente HTTP tipado para web e mobile,
  com auth adapter, retry, timeout e erros normalizados.
- [`packages/db-postgres/`](../packages/db-postgres/) — schema Drizzle para
  PostgreSQL e helpers de consulta; repositórios continuam controlando tenant.
- [`packages/db-mobile/`](../packages/db-mobile/) — schema Drizzle para
  SQLite, migrations locais e queries do dispositivo.
- [`packages/ui-tokens/`](../packages/ui-tokens/) — cor, tipografia,
  espaçamento e estados; UI de plataforma permanece em cada app.

Não compartilhar componentes React Native com Next.js por padrão. Compartilhar
tokens, contratos e regras puras é preferível; compartilhar UI só depois de
medir o custo de manutenção.

## 6. Estrutura de pastas-alvo

> **Nota (06/08/2026):** na implementação, a pasta única `apps/mobile/` abaixo
> foi dividida em **`apps/mobile-student/`** e **`apps/mobile-coach/`**, com o
> núcleo compartilhado em `packages/mobile-core/` (auth, api, offline, theme,
> componentes). O restante da estrutura-alvo segue válido.

### Aplicações

- [`apps/server/`](../apps/server/)
  - [`src/api/index.ts`](../apps/server/src/api/index.ts) — composição da API.
  - [`src/api/middleware/`](../apps/server/src/api/middleware/) — auth, tenant,
    rate limit e request context.
  - [`src/api/routes/`](../apps/server/src/api/routes/) — rotas por recurso.
  - [`src/api/schemas/`](../apps/server/src/api/schemas/) — schemas durante a
    transição para [`packages/contracts/`](../packages/contracts/).
  - [`src/application/`](../apps/server/src/application/) — casos de uso.
  - [`src/domain/`](../apps/server/src/domain/) — regras puras atuais.
  - [`src/flows/`](../apps/server/src/flows/) — engine e definições de fluxo.
  - [`src/integrations/`](../apps/server/src/integrations/) — Stripe, canais,
    OpenRouter e Whisper.
  - [`src/jobs/`](../apps/server/src/jobs/) — producers, workers e handlers.
  - [`src/repos/`](../apps/server/src/repos/) — persistência com tenant.
  - [`src/observability/`](../apps/server/src/observability/) — logs, métricas
    e redaction.
- [`apps/web/`](../apps/web/) — painel do coach consumindo o SDK.
- [`apps/mobile/`](../apps/mobile/)
  - [`app/`](../apps/mobile/app/) — rotas Expo Router e grupos auth/app.
  - [`src/features/`](../apps/mobile/src/features/) — funcionalidades por
    domínio.
  - [`src/components/`](../apps/mobile/src/components/) — componentes mobile.
  - [`src/db/`](../apps/mobile/src/db/) — inicialização e adapters SQLite.
  - [`src/sync/`](../apps/mobile/src/sync/) — outbox, pull, push e conflitos.
  - [`src/auth/`](../apps/mobile/src/auth/) — sessão e SecureStore.
  - [`src/notifications/`](../apps/mobile/src/notifications/) — push e prefs.
  - [`app.json`](../apps/mobile/app.json) — IDs e configuração Expo.
  - [`eas.json`](../apps/mobile/eas.json) — perfis de build e distribuição.

### Infraestrutura e banco

- [`packages/`](../packages/) — bibliotecas internas compartilhadas.
- [`db/migrations/`](../db/migrations/) — migrações SQL PostgreSQL imutáveis.
- [`db/seed.sql`](../db/seed.sql) — dados de desenvolvimento.
- [`infra/redis/`](../infra/redis/) — Redis local e documentação operacional.
- [`infra/monitoring/`](../infra/monitoring/) — dashboards e alertas.

Os diretórios novos só devem ser criados quando a fase correspondente começar;
a estrutura-alvo não autoriza abstrações vazias antecipadas.

## 7. Fronteiras de responsabilidade

| Camada | Pode depender de | Não pode depender de |
|---|---|---|
| `domain-core` | Tipos próprios e bibliotecas puras. | Fastify, Supabase, Redis, SQLite, React ou ambiente. |
| `contracts` | Zod e tipos de transporte. | Repositórios, SQL, UI ou secrets. |
| `sdk` | `contracts` e fetch adapter. | SQL, service role ou UI. |
| Mobile features | `sdk`, `domain-core`, queries locais e componentes. | Service role ou PostgreSQL direto. |
| API/application | `contracts`, domínio, repos e integrações. | Componentes web/mobile. |
| Repositórios | ORM, conexão e tenant context. | Canais, componentes ou prompts. |
| Jobs | Casos de uso, Redis/BullMQ e observabilidade. | Efeitos não idempotentes. |

## 8. Contratos e sincronização

### API versionada

Novas rotas usam `/v1`. Rotas existentes permanecem compatíveis durante a
transição e chamam os mesmos casos de uso. O SDK encapsula URLs e impede que
telas espalhem detalhes de transporte.

Cada contrato define autenticação, escopo, request, response, erros, paginação,
`request_id`, `operation_id`, retry e comportamento de campos ausentes.

### Mutation offline

1. Validar o input com contrato compartilhado.
2. Gerar um `operation_id` no dispositivo.
3. Gravar alteração local e outbox na mesma transação SQLite.
4. Atualizar a interface otimisticamente apenas quando permitido.
5. Enviar pendências quando houver rede.
6. Confirmar a operação idempotentemente no servidor.
7. Marcar sucesso ou erro recuperável na outbox.
8. Fazer pull incremental e reconciliar a projeção local.

### Elementos do sync

| Elemento | Responsabilidade |
|---|---|
| `device_id` | Identifica instalação, não substitui identidade do usuário. |
| `operation_id` | Deduplica uma mutation em retries. |
| `sync_cursor` | Marca a última alteração recebida. |
| `outbox` | Payload validado, tentativas e estado local. |
| `change_log` | Pull ordenado e incremental no servidor. |
| `version` | Detecta edição concorrente. |
| `conflict_policy` | Define merge, rejeição ou revisão manual. |

### Política inicial

| Entidade | Offline | Conflito |
|---|---:|---|
| Anamnese em preenchimento | Sim | Última versão do aluno, com versão e revisão de campos. |
| Check-in | Sim | Append-only por data; duplicata por chave natural. |
| Medição | Sim | Append-only; nova medição, sem sobrescrita silenciosa. |
| Plano publicado | Leitura | Servidor vence; cache é invalidado. |
| Cobrança/assinatura | Não | Servidor vence; nenhuma confirmação offline. |
| Prescrição clínica | Não para edição do aluno | Leitura e confirmação explícita. |

### TanStack Query e SQLite

TanStack Query é dono do estado remoto em memória: cache, stale time,
mutations, retries e invalidação. SQLite é a projeção durável para entidades
offline e outbox. O cache TanStack é descartável; o servidor é autoritativo.

Queries online usam SDK e podem ser persistidas para bootstrap. Mutations
offline escrevem primeiro na outbox e depois reconciliam a query. O sync
manager centraliza conectividade, backoff e conflitos para evitar lógica
duplicada em cada tela.

## 9. ORM, Redis e segurança

### ORM

Adotar Drizzle gradualmente em [`packages/db-postgres/`](../packages/db-postgres/)
e [`packages/db-mobile/`](../packages/db-mobile/). SQL continua sendo a fonte
do histórico PostgreSQL em [`db/migrations/`](../db/migrations/). Não fazer
dual-write entre Supabase client e Drizzle sem transação ou reconciliação.

SQLite não armazena service role key, secrets ou dados financeiros
desnecessários. Tokens ficam em SecureStore. Como SQLite padrão não é
criptografado, a fase mobile deve decidir entre minimização de dados, SQLCipher
via módulo nativo ou restrição de offline conforme o threat model.

### Redis e BullMQ

Redis terá usos controlados:

1. Rate limiting distribuído.
2. BullMQ para push, IA, Whisper, lembretes e webhooks.
3. Locks curtos com timeout.
4. Cache não sensível e de baixa volatilidade.

PostgreSQL continua sendo a fonte de verdade para quota, billing, auditoria,
sync confirmado e operações de negócio. Todo job tem payload validado, chave
idempotente, backoff, limite de tentativas e dead-letter.

### Segurança mobile

- Supabase Auth fornece sessão; o SDK injeta o token sem expor detalhes do
  backend às telas.
- Access/refresh tokens ficam em SecureStore e são removidos no logout,
  expiração ou revogação.
- Deep links usam domínio controlado e tokens de uso único; nunca dados de
  saúde na URL.
- Push contém apenas referência genérica; conteúdo clínico exige autenticação.
- Analytics não envia nome, medidas, anamnese, fotos, mensagens ou texto de IA.
- Mídia usa bucket privado e URL temporária.
- Logs redigem token, payload clínico e resposta completa de IA.
- RLS e autorização no backend continuam obrigatórios mesmo com sync local.

## 10. Fases de implementação

As fases 0 a 4 acontecem antes do desenvolvimento de funcionalidades mobile.
Ao final da Fase 4 existe um gate obrigatório: contratos, SDK, auth, testes de
integração e builds vazios Android/iOS precisam estar estáveis.

### Fase 0 — Descoberta mobile, baseline e dados

**Entregáveis:** jornada do aluno, backlog do MVP, matriz online/offline,
classificação de dados, threat model, inventário de rotas/jobs/webhooks,
baseline de testes e definição de bundle ID, package name e ambientes.

**Saída:** requisitos do MVP e riscos de privacidade/publicação aprovados.

**Rollback:** documental; nenhuma mudança de produção.

### Fase 1 — Monorepo e fronteiras de pacotes

**Entregáveis:** workspaces para server/web/mobile; criação de
[`packages/contracts/`](../packages/contracts/),
[`packages/domain-core/`](../packages/domain-core/),
[`packages/sdk/`](../packages/sdk/),
[`packages/db-postgres/`](../packages/db-postgres/),
[`packages/db-mobile/`](../packages/db-mobile/) e
[`packages/ui-tokens/`](../packages/ui-tokens/); regras anti-circular; CI por
workspace; migração dos cálculos puros estáveis.

**Saída:** três apps compilam separadamente e packages não dependem de secrets
ou de implementação privada de uma aplicação.

**Rollback:** reverter imports para os módulos atuais; manter pacotes novos sem
consumidores até nova tentativa.

### Fase 2 — Backend modular, ORM e infraestrutura base

**Entregáveis:** rotas por recurso, casos de uso, cliente IA único, Drizzle em
um módulo de baixo risco, Redis em dev/staging, primeiro worker BullMQ,
request ID, logs redacted e testes de autorização/contrato.

**Saída:** API, webhooks, banco e worker operam em staging sem query fora de
repositório, tenant ou contrato.

**Rollback:** feature flag por rota/job; implementação anterior permanece até
encerrar a observação.

### Fase 3 — Contratos versionados e SDK

**Entregáveis:** schemas Zod para auth, perfil, planos, tracking, mídia,
notificações, erros e sync; prefixo `/v1`; paginação por cursor; SDK com auth,
refresh, timeout, retry seguro, erros tipados e ambientes; web migrado para o
SDK; testes contra Fastify e mock.

**Saída:** SDK autentica, consulta e envia mutation idempotente sem importar
código do servidor.

**Rollback:** adapters antigos do web permanecem; contratos são aditivos.

### Fase 4 — Qualidade, segurança e gate mobile

**Entregáveis:** testes unitários, integração PostgreSQL/RLS, Redis, worker e
auth; testes negativos de tenancy; retry/idempotência; smoke E2E web/bots; CI
com `npm test`, `npm run typecheck`, `npm run build`; checklist LGPD, backups,
logs e incidentes.

**Gate:** somente iniciar features mobile depois de a fase passar e os builds
vazios Android/iOS serem gerados.

### Fase 5 — Fundação Android e iOS

**Entregáveis:** Expo + React Native + TypeScript em
[`apps/mobile/`](../apps/mobile/), Expo Router, [`app.json`](../apps/mobile/app.json),
[`eas.json`](../apps/mobile/eas.json), auth Supabase, SecureStore, TanStack
Query Provider, error boundary, tokens, acessibilidade, tema, permissões e
builds development Android/iOS no EAS.

**Saída:** instalar, autenticar, fechar/reabrir, sair e lidar com erro de rede
nos dois sistemas.

### Fase 6 — SQLite, Drizzle mobile e sync offline

**Entregáveis:** SQLite em [`apps/mobile/src/db/`](../apps/mobile/src/db/),
schema em [`packages/db-mobile/`](../packages/db-mobile/), `sync_state`,
outbox, cursor, push/pull, backoff, conflitos, migrations e testes de restart,
perda de rede, retry, sessão expirada e concorrência.

**Saída:** operação offline permitida é persistida antes de confirmar a tela,
sincroniza após reconexão e não duplica no servidor.

### Fase 7 — MVP mobile do aluno

Implementar na ordem: perfil/onboarding; anamnese retomável; plano de dieta e
treino em leitura; check-in offline-first; peso, medidas e progresso; fotos
seguras; histórico de mensagens; notificações básicas; assinatura somente
leitura.

Cada feature precisa de tela, query TanStack, mutation SDK, modelo local quando
necessário, estados de loading/error/empty/offline, testes e E2E.

**Saída:** jornada prioritária do aluno funciona nos dois sistemas e mantém
paridade com bot e web após sincronização.

### Fase 8 — Push, mídia e recursos nativos

Implementar registro de device token, preferências, APNs/FCM via Expo
Notifications, deep links, upload resumível para bucket privado, permissões de
câmera/galeria/microfone e Whisper assíncrono quando aprovado pelo produto e
billing.

**Saída:** push duplicado é evitado, token inválido é removido, permissões
negadas não quebram o app e uploads podem ser retomados.

### Fase 9 — Beta, lojas e operação contínua

Executar E2E Maestro em dispositivos representativos; testes de rede lenta,
background/foreground, atualização e armazenamento; acessibilidade, cold start,
bateria e performance; beta interno/fechado via Play Console e TestFlight;
política de privacidade, exclusão de conta, dashboards e runbook de release,
hotfix, rollback e OTA.

**Saída:** crash-free sessions, login success, sync success, latência e falha
de push atingem os limites definidos no beta.

## 11. Testes por camada

| Camada | Abordagem | Validar |
|---|---|---|
| Domínio | Testes TypeScript e `domain-core` | Cálculos, guardrails e invariantes. |
| Contrato | Zod + Fastify + SDK | Payload, erros, paginação e compatibilidade. |
| Backend | Integração | PostgreSQL, RLS, Drizzle, Redis, jobs e webhooks. |
| SDK | Mock de transporte e servidor | Refresh, retry, timeout, idempotência e erros. |
| SQLite | Migrations e repositories | Upgrade, outbox e cursor. |
| Mobile | React Native Testing Library | Componentes, hooks, auth, queries e offline. |
| E2E | Maestro Android/iOS | Login, anamnese, check-in, sync, push e logout. |
| Release | EAS preview/beta | Assinatura, deep links e permissões. |

Nenhuma feature está pronta apenas porque funciona online. Deve provar erro,
sessão expirada, request repetida e conectividade intermitente quando aplicável.

## 12. Decisões difíceis de reverter e alternativas

| Decisão | Recomendação | Alternativa e impacto |
|---|---|---|
| App mobile | Expo + React Native | Bare React Native dá controle nativo, mas aumenta custo de CI e upgrades. |
| Identidade | Bundle ID/package name definidos na Fase 0 | Trocar depois afeta lojas, deep links, push e credenciais. |
| ORM | Drizzle em PostgreSQL e SQLite | Prisma tem boa DX backend, mas não atende mobile SQLite com o mesmo runtime. |
| Local storage | SQLite + Drizzle | WatermelonDB/PowerSync reduzem parte do sync, mas adicionam lock-in e custo. |
| Estado remoto | TanStack Query | Não usar como banco offline; manter SQLite para projeção durável. |
| Sync | REST + outbox + cursor próprio | Replicação gerenciada é mais rápida no início, mas aumenta dependência externa. |
| Fila | BullMQ + Redis | pg-boss reduz infraestrutura, mas não atende tão bem rate limit e jobs de alta taxa. |
| UI compartilhada | Tokens compartilhados, componentes separados | UI universal pode gerar acoplamento e piorar evolução de plataformas. |

Recomendação: começar com sync próprio para as entidades que realmente precisam
de offline. Reavaliar PowerSync/WatermelonDB após medir volume, conflitos e
custo de manutenção, não antes.

## 13. Rollout, rollback e banco

1. Cada fase possui branch, checklist, evidência de testes e release própria.
2. Alterações de schema usam expand-and-contract: adicionar, preencher,
   observar, trocar consumidores e remover em release posterior.
3. Migrations PostgreSQL e SQLite são executadas em CI contra banco limpo e
   banco atualizado.
4. O servidor aceita ao menos uma versão anterior do SDK durante a atualização
   gradual dos aplicativos instalados.
5. Payload incompatível de sync retorna erro recuperável e nunca apaga a conta.
6. Feature flags desligam offline, push, upload ou fluxo sem remover dados
   remotos.
7. OTA só altera JavaScript compatível com o binário; mudança nativa exige
   novo build e submissão às lojas.
8. Rollback de aplicação não desfaz migration aplicada; cria-se migration
   corretiva.

## 14. Observabilidade e métricas

### Backend

- latência e erro por endpoint, versão e consumidor;
- jobs pendentes, idade, retries, dead-letter e duração;
- Redis hit/miss, memória, latência e bloqueios de rate limit;
- sync push/pull, cursor atrasado, conflitos e rejeições;
- custo, latência e erro por operação de IA;
- webhooks recebidos, deduplicados, processados e falhos.

### Mobile

- crash-free sessions e erros não tratados;
- sucesso de login, refresh, logout e deep link;
- cold start, tempo até conteúdo, memória e bateria;
- tamanho da outbox, taxa/idade de sync e conflitos;
- permissão e sucesso de push;
- versão do app, plataforma, ambiente e versão do contrato.

Os eventos têm correlação por request ou operação, mas nunca incluem token,
anamnese, medida, foto, mensagem ou resposta completa de IA.

## 15. Segurança de release e lojas

- Contas Apple Developer e Google Play pertencem à organização.
- Certificados, keystore, App Store credentials, EAS tokens e secrets ficam em
  secret manager/CI.
- Development, preview, staging e production têm endpoints e identificadores
  separados quando necessário.
- Builds de release são reproduzíveis a partir de commit e lockfile.
- O app implementa exclusão de conta, privacidade e consentimento conforme
  produto e LGPD.
- O review de loja não recebe credenciais ou dados de saúde reais.

## 16. Checklist de conclusão por fase

- [ ] Escopo, dependências e riscos registrados.
- [ ] Contratos e migrations definidos antes dos consumidores.
- [ ] Testes de sucesso, erro, retry e autorização adicionados.
- [ ] `npm test`, `npm run typecheck` e `npm run build` aprovados.
- [ ] Testes Android/iOS executados quando houver código mobile.
- [ ] Logs e métricas não expõem dados sensíveis.
- [ ] Rollback e feature flag documentados.
- [ ] Migrações aplicadas não foram editadas.
- [ ] Staging validado antes do beta.
- [ ] Critério de saída evidenciado no release.

## 17. Recomendação final e ordem executiva

Executar **Fases 0 → 1 → 2 → 3 → 4** antes de construir features mobile. O
desenvolvimento Android/iOS começa formalmente na **Fase 5**, mas a Fase 0 já
deve capturar requisitos de dispositivo, offline, privacidade e publicação.

A stack final recomendada é Expo + React Native + Expo Router; TanStack Query;
SQLite + Drizzle ORM; Drizzle gradual no PostgreSQL mantendo SQL migrations;
Redis + BullMQ; `packages/contracts` + `packages/sdk`; Supabase Auth;
PostgreSQL como autoridade; e EAS para builds, beta e publicação.

O primeiro release mobile deve priorizar autenticação, anamnese, planos em
leitura, check-in, medidas, progresso e sincronização confiável. Push, mídia,
Whisper, chat em tempo real e wearables entram depois que o núcleo offline e a
operação de produção estiverem comprovados.

---

## 18. Registro de execução das fases 0–4

**Atualizado em:** 2026-08-03  
**Escopo desta execução:** iniciar as fases 0–4 sem interromper os containers
existentes, sem editar migrations e sem ativar infraestrutura que não estava
confirmada.

### 18.1 Auditoria factual antes da implementação

- O workspace inicial tinha somente [`apps/server/`](../apps/server/) e
  [`apps/web/`](../apps/web/). Não havia diretórios `packages/`, `apps/mobile/`,
  Drizzle, BullMQ ou dependência Node de Redis.
- O backend já tinha adapters Telegram e WhatsApp em
  [`apps/server/src/messaging/`](../apps/server/src/messaging/), e o código já
  continha um caminho Evolution API e um serviço opcional no
  [`docker-compose.yml`](../docker-compose.yml). Portanto, a Evolution não foi
  inventada nesta execução, mas estava sem validação de runtime.
- O cliente de IA efetivamente usado era
  [`apps/server/src/ai/client.ts`](../apps/server/src/ai/client.ts). O arquivo
  [`apps/server/src/ai/client-updated.ts`](../apps/server/src/ai/client-updated.ts)
  está vazio e não possui consumidores. A consolidação segura realizada foi
  remover os modelos hard-coded do cliente efetivo e usar `AI_MODEL` e
  `AI_FALLBACK_MODEL` da configuração existente.
- A autenticação existente continua sendo Supabase Auth com verificação de
  coach e checagem explícita de ownership em
  [`apps/server/src/api/auth.ts`](../apps/server/src/api/auth.ts). Não foi feita
  troca de provider nem alteração de migration.
- No shell do workspace, [`.env`](../.env) existe, mas não possui os segredos de
  Telegram, WhatsApp, Evolution, OpenRouter ou Stripe. O container de produção
  possui configuração diferente, carregada pelo ambiente/secret manager; os
  valores não foram impressos.
- O Docker Engine está instalado, mas o plugin `docker compose` não está
  disponível neste host. Os containers já existentes foram apenas observados;
  nenhum foi reiniciado ou alterado.

### 18.2 Implementado

| Fase | Trabalho concluído | Limite consciente |
|---|---|---|
| 0 | Inventário de apps, rotas, adapters, IA, configuração, migrations, processos e containers; matriz factual de Telegram/Evolution/Redis; baseline de testes registrado. | Jornada mobile, threat model LGPD completo, bundle IDs e backlog de produto continuam pendentes. |
| 1 | Workspaces [`packages/contracts/`](../packages/contracts/), [`packages/domain-core/`](../packages/domain-core/) e [`packages/sdk/`](../packages/sdk/), com TypeScript, Zod, testes e fronteiras sem secrets/I/O. | `db-postgres`, `db-mobile`, `ui-tokens` e `apps/mobile` não foram criados como placeholders. (Depois criados como `apps/mobile-student` + `apps/mobile-coach` + `packages/mobile-core`, 04/08.) |
| 2 | API extraída para módulos de perfil, alunos, planos, convites, billing, agenda, relatórios e financeiro, composta por [`apps/server/src/api/routes.ts`](../apps/server/src/api/routes.ts) e mantendo o prefixo `/api`; o cliente efetivo de IA continua em [`apps/server/src/ai/client.ts`](../apps/server/src/ai/client.ts) e o caminho vazio obsoleto foi removido após verificação de imports e testes; [`apps/server/src/db/drizzle/`](../apps/server/src/db/drizzle/) fornece schema/client tipados para `students` sem assumir runtime; [`apps/server/src/jobs/queue.ts`](../apps/server/src/jobs/queue.ts) e [`apps/server/src/jobs/non-critical.ts`](../apps/server/src/jobs/non-critical.ts) fornecem BullMQ/Redis opt-in, fallback desabilitado e adapter não crítico; package-lock, Docker Compose e `.env.example` foram atualizados. | Nenhuma rota foi migrada para `/v1`; Drizzle ainda não substitui o Supabase runtime nem executa migrations; BullMQ não tem worker registrado nem é inicializado no boot; Evolution continua validada somente com mocks quando credenciais/instância reais não estão disponíveis. |
| 3 | Contratos públicos Zod em [`packages/contracts/src/index.ts`](../packages/contracts/src/index.ts) para perfil, alunos, tracking/check-in, erros, paginação, idempotência e sync; superfície aditiva `/v1` em [`apps/server/src/api/v1.ts`](../apps/server/src/api/v1.ts) para health, `/me`, leitura de alunos, tracking e check-in; SDK com métodos tipados, refresh após 401, timeout, retry seguro, `X-Operation-Id`/`X-Idempotency-Key`; o web usa `apiV1.listStudents()` em [`apps/web/app/page.tsx`](../apps/web/app/page.tsx), mantendo os demais consumidores em `/api`. | A paginação de alunos usa o repositório existente e pagina em memória nesta primeira versão; sync, mídia, notificações, planos e autenticação própria de aluno ainda não têm endpoints `/v1`; a mutation de check-in é naturalmente idempotente pela chave `(student_id, kind, reference_date)`, mas não há tabela nova de operações por decisão de não alterar migrations. |
| 4 | Testes de contrato, Fastify e SDK cobrem schemas, superfície `/v1`, 401, refresh, retry, timeout/erro normalizado e mutation idempotente; testes existentes de domínio, Telegram e Evolution mockada permanecem verdes; autorização continua exigindo coach e ownership do aluno. | Integração real PostgreSQL/RLS concorrente, Redis/worker, auth externo, E2E web/bot/mobile e prova de idempotência transacional sob concorrência continuam pendentes. |

### 18.3 Next.js atualizado

O painel foi atualizado de Next 14 para **Next 16.3.0**, com React 19.2.8,
React DOM 19.2.8 e tipos React 19. O build confirmou Turbopack e todas as rotas
atuais foram geradas. A configuração permite transpilar os packages internos
usados pelo SDK em [`apps/web/next.config.mjs`](../apps/web/next.config.mjs).

### 18.4 Evidência de comandos

Baseline observado antes das alterações desta execução:

- `npm test`: **155 testes, 153 pass, 0 fail, 2 skipped**.
- `npm run typecheck`: concluído sem erro no backend/web existentes.
- O primeiro build de baseline foi iniciado em um workspace com processo Next já
  ativo e não teve o código de saída capturado; o resultado conclusivo abaixo é
  o build completo após as alterações.

Resultado após a implementação:

- `npm test`: runner de workspaces, exit 0; contracts **2/2**, domain-core
  **2/2**, sdk **2/2** e server **165 testes, 163 pass, 0 fail, 2 skipped**.
  Total calculado dos relatórios: **171 testes, 169 pass, 0 fail, 2 skipped**.
- `npm run typecheck`: contracts, domain-core, sdk, server e web, exit 0.
- `npm run build`: packages, server e web; Next **16.3.0** gerou as 12 rotas,
  exit 0.
- `npm install` para Drizzle/BullMQ atualizou o lockfile; o npm reportou **4 high**
  na auditoria. Não foi executado `npm audit fix --force`, pois poderia
  introduzir upgrade destrutivo sem revisão.

Validação adicional da Fase 2 nesta execução:

- `npm run typecheck`: **exit 0** para contracts, domain-core, sdk, server e web.
- `npm run build`: **exit 0** para os workspaces; o Next gerou as 12 rotas
  existentes e o server compilou o novo schema Drizzle e os adapters de fila.
- `npm test` do server: **165 testes, 163 pass, 0 fail, 2 skipped**, exit 0.
- Teste focado de rotas, Drizzle, fallback BullMQ, Telegram e Evolution: **33/33
  pass**, exit 0. O teste de composição de rotas confirmou URLs `/api` e
  resposta 401 sem credencial.
- `docker build -f apps/server/Dockerfile -t fitapp-server-phase2-check .` foi
  concluído com sucesso; a imagem de verificação foi criada sem tocar nos
  containers de produção. O primeiro uso de `--progress` não foi suportado pelo
  Docker legacy builder e foi repetido sem essa opção.
- Nenhuma migration em [`db/migrations/`](../db/migrations/) foi editada, e
  nenhum container foi reiniciado por esta execução.

### 18.5 Status operacional dos canais

#### Telegram

- O container existente [`fitapp_server_1`](../docker-compose.yml) está healthy.
- O endpoint interno `/health` retornou HTTP 200 com `telegram: true`, `ai: true`
  e `stripe: true`.
- Um POST de teste sem segredo para `/webhooks/telegram` retornou HTTP 401 e o
  mesmo endpoint, com o segredo correto e um update vazio, retornou HTTP 200;
  isso confirma o bloqueio fail-closed e o caminho autenticado sem processar nem
  enviar uma mensagem de usuário.
- As chamadas externas somente leitura `getMe` e `getWebhookInfo` do Telegram
  retornaram HTTP 200 com `ok=true`; o webhook está registrado, há zero updates
  pendentes e não há erro reportado pela API.
- O processo/container existente não foi reiniciado. Não foi enviada mensagem
  real a um chat, portanto esta é uma confirmação operacional de credencial,
  API, webhook e autenticação, não um E2E de conversa com usuário.

#### WhatsApp / Evolution API

- A configuração é explícita em [`.env.example`](../.env.example):
  `WHATSAPP_PROVIDER`, `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`,
  `EVOLUTION_INSTANCE` e `EVOLUTION_WEBHOOK_SECRET`.
- O adapter normaliza texto, JID de telefone e ID de mensagem; envia por
  `message/sendText`, valida a `apikey` do envelope Evolution ou um segredo
  customizado por header, e rejeita grupos/status broadcasts. Mídia só é
  encaminhada quando o webhook fornece uma URL utilizável; o download
  autenticado/base64 específico da Evolution ainda é pendência. O payload
  Evolution não oferece callback equivalente ao botão interativo da Meta; essa
  extensão permanece pendente.
- Os testes em [`apps/server/src/messaging/whatsapp.test.ts`](../apps/server/src/messaging/whatsapp.test.ts)
  usam HTTP mockado para envio, erro, parsing, autenticação e filtragem.
- No runtime observado, `/health` retornou `evolution: false`, não havia
  container Evolution em execução e a inspeção redigida não encontrou o conjunto
  completo de `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` e `EVOLUTION_INSTANCE`.
  Logo, o blocker exato para um health check real é a ausência de URL, chave e
  instância configuradas em conjunto; a Evolution está **implementada e testada
  localmente com mock, mas não validada contra uma instância real**.
- A validação final executou os testes direcionados de Telegram/Evolution:
  28/28 passaram, incluindo os testes mockados de parsing, autenticação e
  adapter `sendText` da Evolution; o typecheck do servidor também terminou sem
  erro.
- O serviço opcional no compose usa o profile `evolution`, mas a ativação requer
  `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE`, `EVOLUTION_DATABASE_URL`, uma
  instância configurada e um plugin Compose funcional. Nenhum desses passos foi
  fabricado nesta execução.

### 18.6 Migrations, rollback e pendências

- Nenhum arquivo em [`db/migrations/`](../db/migrations/) foi editado. As migrations
  `0014` e `0015` já estavam como arquivos não rastreados no workspace antes das
  alterações e foram deixadas intactas.
- O rollback do SDK web é voltar o import de [`apps/web/lib/api.ts`](../apps/web/lib/api.ts)
  para o transporte local; as rotas `/api` não foram removidas.
- O rollback do adapter Evolution é definir `WHATSAPP_PROVIDER=official` ou
  remover os três segredos Evolution; Telegram não depende desse caminho.
- Pendências após a Fase 3: trocar a paginação em memória por cursor no
  repositório/consulta tipada, implementar change log e endpoints de sync,
  adicionar contratos de planos/mídia/notificações, definir autenticação e
  vínculo de aluno para o app mobile, testar auth negativa contra tenant real,
  provar idempotência transacional concorrente, migrar consultas selecionadas
  para Drizzle com integração PostgreSQL/RLS isolada, registrar worker BullMQ
  somente após Redis de produção/staging, e executar smoke E2E externo.
  A Evolution API ainda requer URL, chave, instância e credenciais controladas
  para validação real; os testes atuais são mocks e nenhuma validação real foi
  fabricada.
- O desenvolvimento mobile continua bloqueado pelo gate: não há `apps/mobile`,
  SQLite/Drizzle mobile, builds Android/iOS, EAS ou credenciais de lojas.

### 18.7 Status verificado da Fase 3

Nesta atualização, os contratos e rotas foram adicionados sem editar
[`db/migrations/`](../db/migrations/) e sem alterar os handlers de Telegram,
WhatsApp oficial ou Evolution. A API versionada continua usando a autenticação
de coach existente e checa ownership antes de ler ou gravar tracking; a resposta
de perfil não inclui `auth_user_id`, `stripe_customer_id`, service-role key ou
detalhes de banco.

Comandos executados após a implementação:

- `npm test`: **exit 0**; contracts **3/3**, domain-core **2/2**, SDK **4/4** e
  server **166 testes, 164 pass, 0 fail, 2 skipped**; total **175 testes,
  173 pass, 0 fail, 2 skipped**.
- `npm run typecheck`: **exit 0** nos cinco `tsconfig.json` de contracts,
  domain-core, SDK, server e web; a verificação direta confirmou também
  `server_typecheck_exit:0`, `domain_typecheck_exit:0`, `sdk_typecheck_exit:0` e
  `web_typecheck_exit:0`.
- `npm run build`: **exit 0**; os packages e server foram compilados com
  `tsc`, e o build web confirmou Next **16.3.0**, TypeScript concluído e as 12
  rotas geradas (`web_build_exit:0`).

Gaps restantes da Fase 3 e gate da Fase 4: não existe endpoint de sync porque o
schema de change log não está presente nas migrations; não há deduplicação
durável por `operation_id` além da chave natural do check-in; a leitura de
alunos ainda materializa a lista antes de aplicar o cursor; faltam testes de
integração com PostgreSQL/RLS, tenant negativo real, Redis/BullMQ, refresh contra
Supabase real, concorrência, E2E e auditoria operacional. A Fase 4 não está
concluída e o gate mobile permanece fechado.

### 18.8 Status verificado da Fase 4 — execução atual

A Fase 4 recebeu uma implementação aditiva e segura para rollout. O arquivo
[`db/migrations/0016_phase4_operations_sync.sql`](../db/migrations/0016_phase4_operations_sync.sql)
não altera migrations anteriores e só usa tabelas/relacionamentos já presentes:

- `operation_records` deduplica por `(coach_id, operation_id)`, guarda hash da
  entrada e resposta sanitizada; `apply_checkin_sync_operation` aplica o
  check-in, versão, operação e change-log na mesma transação PostgreSQL.
- `webhook_receipts` deduplica Telegram, WhatsApp e Evolution por provedor e
  ID externo, rejeitando reutilização com payload diferente. Se a migration ainda
  não estiver instalada, os webhooks preservam o comportamento legado e usam
  apenas uma deduplicação volátil limitada; a indisponibilidade é registrada sem
  expor payload ou segredo.
- `sync_changes`, `sync_entity_versions` e `checkins.sync_version` sustentam
  pull incremental e conflitos por versão. [`/v1/sync/push`](../apps/server/src/api/v1.ts)
  e [`/v1/sync/pull`](../apps/server/src/api/v1.ts) validam contrato, autenticação,
  tenant, cursor e `operation_id`. Apenas check-in está habilitado para escrita
  nesta fase; medição e anamnese retornam `unsupported_entity`, sem efeito
  parcial. Pull/push respondem `503 service_unavailable` quando a dependência
  PostgreSQL/change-log não está disponível.
- O SDK ganhou `syncPush` e `syncPull`; check-in mantém compatibilidade com
  `/api` e com a rota `/v1` existente. Uma base anterior à migration 0016 continua
  aceitando o check-in legado, mas não é anunciada como duravelmente idempotente.
- Requests expõem `X-Request-Id`, têm métricas de contagem/duração e logs de
  conclusão sem corpo. Jobs in-process e BullMQ contabilizam claim, sucesso,
  falha, duração, enqueue e skip. O endpoint `/metrics` é um exporter Prometheus
  pequeno e sem dependência adicional; headers, tokens, chaves, segredos e
  bodies são redigidos pelo logger.

#### Evidência executada e skips

- `npm test --workspace apps/server`: **exit 0**, **170 testes, 168 pass, 0
  fail, 2 skipped**. O smoke composto de health, metrics, auth e credenciais
  inválidas de Telegram/Evolution passou; o skip restante é a integração
  PostgreSQL sem `TEST_DATABASE_URL`, que também cobre RLS/tenant e a migration
  0016 quando configurado.
- `npm test`: **exit 0** nesta execução, com os mesmos **170/168/0/2** reportados
  pela workspace do servidor. Os contratos, domain-core e SDK foram compilados
  e verificados separadamente durante a mesma execução.
- Typecheck direto e por workspace: contracts, domain-core, SDK, server e web
  terminaram com **exit 0** (`server_typecheck_exit=0`, `domain_typecheck_exit=0`,
  `sdk_typecheck_exit=0`, `web_typecheck_exit=0`).
- Builds: contracts, domain-core, SDK, server e web terminaram com **exit 0**;
  o Next **16.3.0** compilou e gerou as 12 rotas existentes.
- O teste PostgreSQL/RLS foi estendido para a migration 0016, idempotência do
  check-in, colisão de `operation_id`, deduplicação de webhook e isolamento do
  change-log entre coaches. Ele foi **skipped**, não falsamente marcado como
  aprovado, porque `TEST_DATABASE_URL` não estava presente. Nenhuma migration
  foi aplicada a produção e nenhum container de produção foi reiniciado.
- Smoke de auth, `/v1`, Telegram e Evolution está disponível no teste composto e
  passou nesta execução com a configuração de teste existente. Parsing,
  assinatura, mock HTTP da Evolution e caminhos de erro continuam cobertos pelos
  testes unitários. Não houve validação real da Evolution: não foram usadas
  credenciais/URL/instância reais controladas.

#### Blockers e gate final

- A evidência PostgreSQL/RLS concorrente precisa ser repetida em um banco de
  teste isolado com `TEST_DATABASE_URL`; a migration não foi executada apenas
  para produzir uma aprovação artificial.
- O smoke autenticado completo precisa de um ambiente Supabase de teste com
  usuário/coach e segredos de webhook controlados. O smoke não usa nem simula
  credenciais de produção.
- Redis/BullMQ permanece opcional e sem Redis real nesta execução; o adapter
  desabilitado foi preservado e testado. A validação real da Evolution permanece
  explicitamente bloqueada por ausência de credenciais/instância.
- O gate mobile continua **FECHADO**: não existem `apps/mobile`, builds
  Android/iOS, EAS ou credenciais de loja. A Fase 4 de backend está implementada
  e validada no que o ambiente permite, mas o gate obrigatório da seção 10 não
  pode ser declarado verde até os skips acima e os builds móveis serem resolvidos.

### 18.9 Verificação final das Fases 0–4 — 2026-08-03

Esta seção é o registro final desta execução e prevalece sobre os snapshots
anteriores desta seção. O escopo foi somente verificação e correção de regressão
concreta; nenhum container foi reiniciado e nenhuma migration foi aplicada em
produção.

#### Status explícito

| Fase | Status final | Evidência e limite |
|---|---|---|
| 0 | **CONCLUÍDA no escopo de baseline backend** | Inventário, riscos, canais, configuração, migrations, testes e gate mobile foram registrados. A descoberta de produto mobile e os builds continuam fora deste escopo. |
| 1 | **CONCLUÍDA no escopo entregue** | Workspaces [`packages/contracts/`](../packages/contracts/), [`packages/domain-core/`](../packages/domain-core/) e [`packages/sdk/`](../packages/sdk/) compilam e passam seus testes; não foram criados placeholders mobile. |
| 2 | **CONCLUÍDA no escopo entregue** | API modular, Drizzle foundation, auth/ownership, métricas, redaction, scheduler e BullMQ/Redis opt-in foram verificados; Redis real não foi ativado. |
| 3 | **CONCLUÍDA no escopo entregue** | Contratos `/v1`, SDK, paginação, erros, refresh, retry seguro e `operation_id` foram verificados por testes e typecheck. |
| 4 | **CONCLUÍDA para o backend; gate mobile FECHADO** | Migration 0016, sync, idempotência, webhooks, métricas, fallback e smoke checks estão implementados e cobertos. O teste PostgreSQL/RLS permanece skipped sem `TEST_DATABASE_URL`; não há validação real da Evolution sem credenciais. |

**Conclusão:** as Fases 0–4 do backend estão completas para o escopo
implementado e validado neste ambiente. Isso **não** autoriza iniciar a Fase 5:
o gate mobile obrigatório está **FECHADO**, pois [`apps/`](../apps/) contém
somente server e web; não existem [`apps/mobile/`](../apps/mobile/), projeto
Expo, `app.json`, `eas.json`, builds Android/iOS ou credenciais EAS/lojas.

> **Atualização (06/08/2026):** desde 04/08 o gate mobile foi **atravessado** —
> nasceram [`apps/mobile-student/`](../apps/mobile-student/) (Ascenda — aluno) e
> [`apps/mobile-coach/`](../apps/mobile-coach/) (Ascenda Coach), ambos Expo/RN,
> com o núcleo compartilhado em [`packages/mobile-core/`](../packages/mobile-core/)
> (auth + SecureStore, API client/hooks, outbox offline, theme, componentes).
> A estrutura-alvo da §6 (um único `apps/mobile`) evoluiu para **duas apps** que
> compartilham `mobile-core`. A publicação nas lojas segue pendente (ver
> `docs/archive/RELEASE_READINESS.md`).

#### Evidência automatizada final

- `npm test`: exit 0; **170 testes, 168 pass, 0 fail, 2 skipped**. Os skips são
  validações dependentes de ambiente externo/banco de teste, não falhas
  convertidas em sucesso.
- Testes focados de API, `/v1`, Telegram, WhatsApp oficial, Evolution mockada e
  smoke: **30/30 pass**, exit 0. A suíte cobre parsing, assinatura,
  autenticação de webhook, fallback de Markdown, adapter `sendText`, erros sem
  vazamento de chave, métricas e envelopes de auth.
- `npm run typecheck`: contracts, domain-core, SDK, server e web, exit 0.
- `npm run build`: contracts, domain-core, SDK, server e web, exit 0; o build
  web concluiu com Next 16.3.0.
- O teste PostgreSQL/RLS da migration 0016 continua **skipped** por ausência de
  `TEST_DATABASE_URL`. Não foi usada migration de produção para fabricar essa
  evidência.

#### Evidência operacional segura

- O endpoint público [`/health`](../apps/server/src/api/health.ts) retornou HTTP
  200 e informou `telegram: true`, `ai: true`, `stripe: true`,
  `whatsappOfficial: false` e `evolution: false` no deployment observado.
- Um POST público sem segredo válido em
  [`/webhooks/telegram`](../apps/server/src/server.ts) retornou HTTP 401 e
  `{"ok":false}`. Nenhuma mensagem foi enviada. Não foi reivindicado `getMe`
  ou `getWebhookInfo`: o workspace não possui o token e o container obtém o
  segredo via Vault, fora do ambiente redigido desta verificação.
- O endpoint público `/metrics` e [`/v1/health`](../apps/server/src/api/v1.ts)
  retornaram a página 404 do Next.js. A causa confirmada foi a ausência desses
  paths no proxy [`Caddyfile`](../Caddyfile); eles caíam no handler web em vez
  de chegar ao server.
- A correção mínima foi adicionar handlers de proxy para `/metrics` e `/v1/*`
  em [`Caddyfile`](../Caddyfile). `caddy validate` no container retornou
  `Valid configuration`. A configuração **não foi recarregada em produção**;
  portanto o HTTP público pós-deploy ainda precisa ser verificado pelo
  operador após uma janela normal de rollout.
- O serviço real da Evolution não foi validado. O blocker exato é a ausência
  conjunta de `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` e `EVOLUTION_INSTANCE`;
  o health observado informa `evolution: false`. Os testes usam somente
  transporte mockado em [`apps/server/src/messaging/whatsapp.test.ts`](../apps/server/src/messaging/whatsapp.test.ts).
- Redis/BullMQ continua opcional e sem validação contra Redis real; o fallback
  desabilitado e suas métricas foram testados.

#### Correção e risco residual

- **Causa:** o proxy Caddy tinha handlers somente para `/webhooks/*`, `/api/*`
  e `/health`; rotas públicas novas `/v1` e `/metrics` eram encaminhadas ao
  Next.js.
- **Mudança:** roteamento aditivo de `/v1/*` e `/metrics` para `server:3000` em
  [`Caddyfile`](../Caddyfile). Nenhuma regra de auth, RLS, migration ou canal foi
  removida.
- **Validação:** configuração Caddy válida, suíte completa, typechecks e builds
  passaram novamente. O risco residual é operacional: sem reload/deploy, o
  container atual conserva a configuração anterior e os dois paths continuam
  sem prova pública pós-correção.
