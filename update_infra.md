# update_infra.md — Plano de escala dos bots (Telegram + WhatsApp) para >5000 usuários

> Baseado na revisão de `/home/deploy/bot.md` e leitura do código real em
> `apps/server/src`. Este plano cobre **infraestrutura de bots** (Telegram e
> WhatsApp) — não cobre o painel web (`apps/web`) exceto onde compartilha
> processo/infra com o bot.
>
> **Fora de escopo nesta fase**: templates aprovados do WhatsApp Cloud API
> (HSM) para reengajamento fora da janela de 24h. A Fase 1 foca só em
> Telegram — WhatsApp continua funcionando no modo atual (freeform dentro da
> janela de 24h) e só entra em jogo de forma mais séria a partir da Fase 3.

## Como usar este documento

Cada sprint tem: objetivo, tarefas com arquivos-alvo, critério de aceite e
riscos/rollback. Sprints são de **2 semanas**, pensados para 1 dev
full-time (ajustar se houver mais gente). A ordem importa: cada sprint
depende de infraestrutura entregue no anterior.

Antes de iniciar qualquer sprint, confirmar em `.env`/Vault que
`BULLMQ_ENABLED`, `REDIS_URL` (ou equivalente) e o profile `queue` do
`docker-compose.yml` podem ser ativados no ambiente de staging sem impacto
em produção.

---

## Sprint 0 — Baseline e observabilidade (pré-requisito)

**Objetivo**: ter números reais antes de mexer em qualquer coisa, e uma
rede de segurança para medir o impacto de cada sprint seguinte.

**Tarefas**

1. Instrumentar `server.ts` (`processInBackground`) com métricas Prometheus
   já existentes em `observability/metrics.ts`: latência ponta-a-ponta do
   webhook (recebimento → última resposta enviada), contagem de mensagens
   em processamento simultânea, contagem de erros por tipo (rate limit,
   timeout de IA, erro de provider).
2. Adicionar métrica de profundidade de fila para quando `jobs/queue.ts`
   entrar em uso (Sprint 1) — preparar o nome/label agora para não quebrar
   dashboards depois.
3. Criar dashboard (Grafana ou equivalente já usado no projeto) com:
   volume de mensagens/min por canal (Telegram vs WhatsApp), p50/p95/p99 de
   latência de resposta, taxa de erro, uso de memória do processo `server`.
4. Rodar teste de carga sintético (ex.: `k6` ou script simples) simulando
   500, 1000 e 3000 webhooks/min do Telegram contra staging, registrar
   ponto de saturação atual (CPU, memória, latência) como baseline.

**Critério de aceite**: dashboard publicado + relatório de baseline
(latência/erro por volume) documentado em `docs/`.

**Risco**: nenhum — é só observação, sem mudança de comportamento.

---

## Sprint 1 — Conectar a fila BullMQ ao caminho de mensagens recebidas (Telegram primeiro)

**Objetivo**: parar de processar mensagens inline no processo do webhook.
Essa é a mudança de maior impacto e a fundação de quase tudo depois.
Foco em **Telegram** nesta fase; WhatsApp entra no Sprint 2 reaproveitando
a mesma fila.

**Tarefas**

1. Revisar `jobs/queue.ts` e `jobs/operational.ts` (worker já existe com
   `concurrency: 5`) — decidir se reaproveita essa fila ou cria uma fila
   dedicada `inbound-messages` (recomendado: fila separada, concorrência e
   prioridade diferentes de jobs operacionais).
2. Em `server.ts`, na rota do webhook do Telegram: trocar
   `void processInBackground(msg)` por `await queue.enqueue('inbound-telegram', msg)`
   — o handler HTTP só valida assinatura/token, deduplica (manter
   `shouldProcessWebhook`) e enfileira. Resposta 200 continua imediata.
3. Criar processo worker separado (novo entrypoint, ex.
   `apps/server/src/worker.ts`) que só consome a fila `inbound-telegram` e
   chama `handleMessage` — **não** sobe Fastify/HTTP. Isso permite escalar
   worker e webhook receiver independentemente mais tarde (Sprint 6).
4. Definir concorrência do worker (`concurrency`) com base no baseline do
   Sprint 0 — começar conservador (ex. 10) e ajustar com dados reais.
5. Adicionar tratamento de job falho: retries automáticos do BullMQ
   (`attempts`, `backoff: { type: 'exponential', delay: ... }`) para erros
   transitórios (timeout de IA, 5xx de provider) — isso também resolve
   parte do item B.3 do relatório (nenhuma chamada tinha retry).
6. Dockerfile/docker-compose: adicionar serviço `worker` (mesma imagem do
   `server`, comando diferente), remover `profiles: ['queue']` do `redis`
   (deixa de ser opcional — vira dependência obrigatória do bot).
7. Atualizar `config.ts`: a flag `features.queue` deixa de ser
   liga/desliga opcional e vira validação obrigatória (falha o boot se
   `REDIS_URL` ausente em produção).

**Critério de aceite**: no teste de carga do Sprint 0 repetido, o processo
`server` (webhook receiver) mantém latência de resposta HTTP estável
(<100ms) mesmo em pico de 3000 msg/min, porque só enfileira. O worker
absorve o processamento e a fila drena sem erro.

**Riscos / rollback**: se o worker cair, mensagens ficam na fila (não se
perdem) — melhor que o comportamento atual. Rollback: manter
`processInBackground` inline como fallback behind a flag até confiança
alta em staging; remover o fallback só depois de 1 semana estável em
produção.

---

## Sprint 2 — Fila de envio com rate-limit por provider (Telegram)

**Objetivo**: parar de estourar os limites do Telegram Bot API (30 msg/s
global, 1 msg/s por chat) e preparar o mesmo mecanismo para WhatsApp mais
tarde.

**Tarefas**

1. Criar fila de saída `outbound-telegram` no BullMQ com `limiter: { max: 30, duration: 1000 }`
   (limite global) — configurar em `jobs/queue.ts`.
2. Para o limite por chat (1 msg/s), usar `jobId`/grouping por `chat_id`
   com delay incremental, ou um limiter secundário por chave (BullMQ Pro
   tem group rate limit; se não disponível, implementar throttle manual
   simples por `chat_id` com Redis — `SET NX PX 1000`).
3. Alterar `messaging/telegram.ts` (`callApi`/`send`) para enfileirar em
   vez de chamar a API diretamente. Manter a interface `ChannelAdapter`
   (`send`) igual para não quebrar `flows/router.ts` — a fila fica
   encapsulada dentro do adapter.
4. Implementar tratamento de `429`/`Retry-After` do Telegram: capturar o
   header, reagendar o job na fila com o delay indicado em vez de falhar
   definitivamente.
5. Resolver o problema de **envio sequencial com perda parcial** (achado
   B.2 do relatório): em `server.ts`, o loop `for (const reply of replies)`
   que envia múltiplas mensagens de uma resposta deve enfileirar todas
   as réplicas atomicamente (mesmo grupo/lote) — se uma falhar, as
   seguintes continuam na fila para retry, não são descartadas.
6. Adicionar `logMessage` (repos/conversation.ts) como parte do job de
   envio, não do handler síncrono — garante que log e envio fiquem
   consistentes mesmo se o processo cair no meio.

**Critério de aceite**: teste de carga simulando broadcast de 5000
mensagens simultâneas ao Telegram não gera nenhum erro 429 não tratado; a
fila absorve e escoa respeitando o rate limit, com todas as mensagens
efetivamente entregues (validar contagem enviados vs. confirmados).

**Riscos**: latência de entrega individual aumenta ligeiramente em picos
(mensagens esperam na fila) — aceitável e esperado, comunicar como
trade-off consciente.

---

## Sprint 3 — Redis para estado de conversa (lock) e dedup de webhook

**Objetivo**: eliminar a race condition do wizard (achado B.1) e remover o
fallback frágil de deduplicação em memória de processo (achado A.6) — pré-requisito para múltiplas réplicas (Sprint 6).

**Tarefas**

1. `repos/conversation.ts`: antes de `getState` + processar + `setState`,
   adquirir lock distribuído por `external_id` no Redis (`SET NX PX <ttl>`,
   TTL curto, ex. 5-10s — tempo suficiente para processar uma mensagem).
   Se não conseguir o lock (outra mensagem do mesmo usuário em
   processamento), enfileirar novamente com pequeno delay em vez de
   processar em paralelo.
2. Escrever teste de integração que dispara dois "webhooks" concorrentes
   para o mesmo `external_id` em um fluxo multi-etapa (ex. medições) e
   valida que o estado final reflete as duas respostas em sequência, não a
   última sobrescrevendo a primeira.
3. Deduplicação de webhook (`server.ts`, `shouldProcessWebhook`): garantir
   que a migração da RPC/constraint Postgres (`repos/phase4.ts`) seja
   **obrigatória** no boot — falhar o startup se a RPC não existir, em vez
   de cair silenciosamente no `Set` em memória. Isso já resolve o risco de
   duplicação entre réplicas sem precisar de Redis para esse ponto
   especificamente (a fonte de verdade já é o Postgres); Redis fica restrito
   ao lock de estado de conversa.
4. Remover (ou isolar atrás de flag explícita de "modo degradado, avisa
   time de infra") o fallback `volatileWebhookIds` — hoje ele mascara
   silenciosamente um ambiente mal configurado.

**Critério de aceite**: teste de concorrência do item 2 passa
consistentemente (rodar 100x em CI sem flake). Boot falha de forma clara e
com log explícito se a RPC de dedup não estiver disponível.

**Riscos**: lock mal dimensionado pode gerar timeout percebido pelo
usuário se TTL for longo demais — calibrar com base no p95 de
`handleMessage` medido no Sprint 0.

---

## Sprint 4 — Migração do hot path de `supabase-js` (REST) para Drizzle/pool Postgres

**Objetivo**: a infraestrutura (`db/drizzle/client.ts` com `pg.Pool`) já
existe e não é usada — este sprint conecta essa peça, que é o maior ganho
de throughput por esforço relativo (achado A.5).

**Tarefas**

1. Levantar `createDrizzleConnection` em `db/drizzle/client.ts` como
   conexão viva do processo (server + worker), com pool dimensionado (ex.
   `max: 20` inicialmente, ajustar com dados de produção).
2. Migrar, **um repo por vez, começando pelo mais chamado por mensagem**:
   - `repos/students.ts` (`findStudentByChannel`, `touchChannel`,
     `touchStudentSeen`) — chamado em toda mensagem recebida.
   - `repos/conversation.ts` (`getState`/`setState`/`logMessage`) —
     chamado em toda mensagem.
   - `repos/tracking.ts`, `repos/plans.ts` — chamados nos fluxos mais
     usados (check-in, peso, planos).
   - Repos de menor tráfego (`ai-audit.ts`, `phase4.ts`, `student-mvp.ts`)
     ficam para depois ou continuam em `supabase-js` se o volume não
     justificar o esforço.
3. Cada migração de repo: manter a assinatura pública da função igual
   (troca só a implementação interna), rodar os testes existentes
   (`*.test.ts` de cada repo) e adicionar teste de regressão se a
   cobertura for baixa.
4. Manter `supabase-js` apenas para Storage (fotos, `repos/media.ts`) e
   Auth do painel web — não há necessidade de migrar isso agora.
5. Medir no Sprint 0 dashboard: número de requisições HTTP/s ao PostgREST
   antes/depois da migração de cada repo, para confirmar a queda real.

**Critério de aceite**: repos do hot path (students, conversation,
tracking, plans) rodando via Drizzle/pool; teste de carga do Sprint 0
repetido mostra redução mensurável de latência p95 do `handleMessage` e
queda de requisições HTTP ao Supabase REST.

**Riscos**: mudança de biblioteca de acesso a dados é a mais arriscada
tecnicamente deste plano — migrar repo por repo, atrás de testes, com
possibilidade de reverter um repo isoladamente se algo quebrar (não é
tudo-ou-nada).

---

## Sprint 5 — Scheduler: throughput e paralelização

**Objetivo**: resolver o teto de ~3000 lembretes/hora (achado A.3),
aproveitando a fila de saída já construída no Sprint 2.

**Tarefas**

1. `jobs/scheduler.ts`: em vez de enviar sequencialmente dentro do lote de
   50 por tick, o scheduler passa a **enfileirar** os lembretes na fila
   `outbound-telegram` (Sprint 2) em vez de chamar `adapter.send`
   diretamente — o rate-limit e a paralelização já ficam garantidos pela
   fila, o scheduler só precisa ler do Postgres e empurrar para a fila.
2. Aumentar `BATCH_SIZE` (hoje 50) já que o gargalo deixa de ser o envio
   síncrono e passa a ser só leitura/paginação do Postgres — pode ler
   lotes de centenas ou milhares por tick sem travar nada, pois quem
   absorve o rate limit é a fila.
3. Avaliar (não obrigatório neste sprint, decisão pode ficar para depois)
   migrar de polling (`TICK_MS = 60_000`) para jobs agendados nativos do
   BullMQ (`repeat`/`delay` por aluno) — reduz carga de query repetida no
   Postgres. Documentar prós/contras no PR mesmo que a decisão seja adiar.
4. Distribuir horário de lembretes: em vez de todo mundo com
   `hourLocal = 19` cravado, considerar leve jitter (ex. ±10 min
   aleatório por aluno) para não gerar pico artificial de 5000 lembretes
   no mesmo minuto — mitiga mesmo depois da fila absorver o throughput.

**Critério de aceite**: simulação de 5000 alunos com lembrete configurado
para o mesmo horário — todos recebem a mensagem em até ~5 minutos do
horário configurado (vs. +100 min hoje).

**Riscos**: nenhum estrutural — depende do Sprint 2 estar completo antes
de iniciar este.

---

## Sprint 6 — Múltiplas réplicas do processo Fastify (webhook receiver)

**Objetivo**: só depois de dedup cross-processo (Sprint 3) e fila
desacoplando processamento (Sprint 1) ser seguro escalar horizontalmente.

**Tarefas**

1. `docker-compose.yml`: permitir múltiplas instâncias do serviço
   `server` (`deploy.replicas` ou serviços nomeados `server-1`/`server-2`
   dependendo do orquestrador usado) atrás do Caddy já existente,
   configurando `upstream` com múltiplos backends no `Caddyfile`.
2. Confirmar que nada no processo `server` depende de estado em memória
   não compartilhado — checklist: dedup de webhook (Postgres, Sprint 3 ✅),
   estado de conversa (Redis lock, Sprint 3 ✅), sessões/rate limit local
   (nenhum deve existir nesse ponto).
3. Worker(s) da fila (Sprint 1) também podem ganhar réplicas
   independentemente do webhook receiver — dimensionar separadamente
   (webhook receiver é leve/rápido; worker é quem processa IA e pode
   precisar de mais réplicas).
4. Teste de carga final: repetir o cenário do Sprint 0 (3000 msg/min) e
   subir para 8000-10000 msg/min com 2-3 réplicas de `server` + N réplicas
   de `worker`, validar que não há duplicação de processamento nem perda
   de mensagem.

**Critério de aceite**: sistema sustenta o volume-alvo (>5000 usuários
ativos/dia, picos de milhares de mensagens/min) com réplicas, sem
duplicação nem perda, com latência p95 dentro do SLA definido no Sprint 0.

**Riscos**: custo de infraestrutura aumenta (mais processos rodando) —
dimensionar réplicas com base em dados reais de carga, não achismo.

---

## Sprint 7 — Robustez complementar e mídia

**Objetivo**: fechar os riscos de robustez e o gargalo de memória em
upload de mídia que não bloqueiam os sprints anteriores, mas são
relevantes em produção com volume alto.

**Tarefas**

1. `repos/media.ts` (`downloadFromTelegram`/`downloadFromWhatsApp`):
   checar `Content-Length` do header de resposta e rejeitar cedo antes de
   materializar o buffer inteiro, se acima do limite (`MAX_BYTES`). Se a
   lib de HTTP usada suportar, processar por stream em vez de
   `arrayBuffer()` completo.
2. Retry com backoff exponencial nas chamadas HTTP restantes que ainda
   não passaram por fila (ex. chamadas de leitura a providers, se
   houver) — a maior parte já foi coberta pelos Sprints 1-2 via BullMQ
   `attempts`/`backoff`, mas revisar `lib/http.ts` (`fetchIpv4`) para
   garantir que timeouts/5xx transitórios tenham pelo menos 1-2
   tentativas antes de propagar erro ao usuário.
3. Auditoria de idempotência: garantir que reprocessar um job de fila
   (após crash/retry) não duplica efeitos colaterais (ex. gravar
   check-in duas vezes, descontar cota de IA duas vezes) — usar
   `operation-id.ts` (já existe para IA) como padrão a replicar em outras
   operações sensíveis a duplicação.

**Critério de aceite**: teste de upload concorrente de fotos grandes não
gera pico de memória acima do esperado (medir contra baseline); teste de
"matar o worker no meio de um job" e reiniciar não duplica efeitos
colaterais.

**Riscos**: baixo — são endurecimentos pontuais, não mudanças
estruturais.

---

## Resumo de dependências entre sprints

```
Sprint 0 (baseline/observabilidade)
   │
   ▼
Sprint 1 (fila de entrada — Telegram)
   │
   ├──► Sprint 2 (fila de saída + rate limit — Telegram)
   │        │
   │        ▼
   │    Sprint 5 (scheduler usa fila de saída)
   │
   ▼
Sprint 3 (Redis: lock de estado + dedup obrigatório)
   │
   ▼
Sprint 6 (múltiplas réplicas — depende de 1 e 3)

Sprint 4 (migração Drizzle) — pode rodar em paralelo a partir do Sprint 1,
não bloqueia nem é bloqueado pelos demais.

Sprint 7 (robustez/mídia) — pode rodar em paralelo a qualquer momento,
prioridade mais baixa.
```

## Notas sobre WhatsApp nesta fase

WhatsApp continua usando os adapters existentes (`messaging/whatsapp.ts`,
Cloud API + Evolution) sem mudança de comportamento de negócio na Fase 1.
Os Sprints 1 e 3 (fila de entrada, lock de estado, dedup) já cobrem
WhatsApp automaticamente porque essas peças são por canal apenas na borda
(`server.ts` roteia por webhook), não na lógica central. O Sprint 2 (fila
de saída com rate-limit) deve, ao ser desenhado, já prever um limiter
separado para `outbound-whatsapp` (throughput por número é diferente do
Telegram) mesmo que a ativação em produção para WhatsApp fique para depois
do Telegram estar validado — assim não se reescreve a mesma peça duas
vezes.

Templates aprovados (HSM) ficam **fora deste plano** por decisão explícita
de foco — revisitar em um documento separado quando a Fase 1 (Telegram)
estiver validada em produção.
