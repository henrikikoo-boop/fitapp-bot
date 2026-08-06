# Plano estratégico e técnico de evolução do Cadia

**Documento:** `docs/PLANO_EVOLUCAO_CADIA.md`  
**Data da inspeção:** 31/07/2026  
**Escopo:** evolução do monorepo remoto `/home/deploy/fitapp`, sem alteração de código de produção, migrations, dependências, serviços ou infraestrutura nesta tarefa.

> **Nota de segurança:** este plano não contém tokens, chaves, senhas, URLs privadas de serviço ou valores de `.env`. Qualquer implementação derivada deste documento exige revisão rigorosa de desenvolvedor sênior, especialmente em RLS, pagamentos, LGPD, integrações de mensagens e lógica clínica.

---

## 1. Resumo executivo

O Cadia já possui uma base coerente de produto: um backend Node.js/Fastify alimenta Telegram, WhatsApp e o painel Next.js; Supabase/PostgreSQL é a persistência; Stripe já tem checkout, portal e deduplicação por evento; e a IA é tratada como rascunho sujeito à revisão profissional. A evidência mínima atualizada está em [`README.md`](../README.md:1), [`package.json`](../package.json:1), [`apps/server/package.json`](../apps/server/package.json:1), [`apps/web/package.json`](../apps/web/package.json:1), [`apps/server/src/billing/plans.ts`](../apps/server/src/billing/plans.ts:18), [`apps/server/src/billing/stripe.ts`](../apps/server/src/billing/stripe.ts:97) e [`apps/web/components/Shell.tsx`](../apps/web/components/Shell.tsx:8).

O próximo estágio não deve começar por microserviços. A recomendação é um **monólito modular com contratos explícitos**, acompanhado por workers assíncronos e uma fila durável. O Fastify continua sendo a borda síncrona; Redis/BullMQ (ou uma fila PostgreSQL temporária se Redis não puder ser adotado) assume jobs, webhooks pesados, mídia, Whisper, notificações e relatórios. Supabase permanece como fonte de verdade transacional e RLS; Edge Functions só entram para casos de proximidade com Supabase, cron protegido ou operações que não devam expor credenciais ao app.

A prioridade de negócio é transformar o Cadia em uma plataforma de acompanhamento com três motores:

1. **Adesão e cuidado:** check-ins, evolução, lembretes, guardrails e comunicação omnicanal.
2. **Operação profissional:** carteira de alunos, prescrições, revisão, agenda, cobrança e relatórios.
3. **Monetização controlável:** entitlements server-side, metering, Stripe idempotente e planos sem ambiguidade comercial.

### Resultado esperado após 90 dias

- Web Cadia redesenhada para profissional, com leitura clara de operação diária, alunos, prescrições, revisão, financeiro e configurações.
- Web/API/bot consumindo a mesma decisão de entitlement server-side; esconder botão não é controle de acesso.
- Webhooks recebidos, autenticados, persistidos e processados por fila com retry, dead-letter e chave idempotente.
- Scheduler confiável, observável e horizontalmente seguro.
- WhatsApp reativável somente após assinatura fail-closed, idempotência e replay testados.
- Whisper, relatórios HTML e notificações com limites de uso e custo por plano.
- Guardrails determinísticos impedindo a IA de publicar dieta ou treino sem validação profissional.

---

## 2. Premissas, escopo e evidências da inspeção

### 2.1 Premissas adotadas

- O produto mantém Brasil como mercado inicial, preços em BRL e Stripe como processador inicial.
- O aluno é titular do consentimento LGPD. O profissional só acessa dados necessários enquanto houver vínculo e consentimento ativo.
- O banco é fonte de verdade para estado de negócio e entitlements; Redis é transporte/cache, nunca fonte exclusiva de autorização.
- Telegram permanece canal ativo. WhatsApp está funcional no source, mas só deve ser ativado após os critérios deste documento.
- O logo mencionado pelo solicitante existe apenas em `C:\Users\henri\Downloads\Recorte exclusi (2).png`; não se presume cópia na VPS.
- Os limites de profissionais contam somente alunos ativos; pausados, encerrados e sem vínculo ativo não consomem capacidade.
- O plano é deliberadamente executável sem bloquear as decisões abertas: quando uma regra comercial não foi definida, o sistema deve aplicar uma política conservadora, auditável e temporariamente configurável.

### 2.2 Evidências relevantes

- O repositório se identifica como Cadia e descreve Telegram, WhatsApp, painel web, planos, revisão de IA e área financeira em [`README.md`](../README.md:1).
- O monorepo tem workspaces de servidor e web, Node >=20.9, scripts de build/typecheck/test e apenas OpenAI no manifesto raiz em [`package.json`](../package.json:1).
- O servidor usa Fastify, Supabase, PostgreSQL, Pino, Stripe e Zod em [`apps/server/package.json`](../apps/server/package.json:1); o web usa Next 14, React 18 e Supabase SSR em [`apps/web/package.json`](../apps/web/package.json:1).
- A estrutura web atual contém visão geral, alunos, aluno individual, revisão, financeiro, assinatura e componentes básicos em [`apps/web/components/Shell.tsx`](../apps/web/components/Shell.tsx:8) e na árvore `apps/web/app` auditada remotamente.
- A casca web tem navegação linear para Visão geral, Alunos, Revisão de IA e Financeiro, autenticação client-side, loading simples e marca textual Cadia em [`apps/web/components/Shell.tsx`](../apps/web/components/Shell.tsx:20).
- A visão geral carrega alunos, financeiro e fila de revisão em paralelo em [`apps/web/app/page.tsx`](../apps/web/app/page.tsx:18), mas ainda usa estados de carregamento/erro pouco diferenciados.
- A API web envia o token Supabase por requisição, usa `cache: no-store` e converte erros genericamente em [`apps/web/lib/api.ts`](../apps/web/lib/api.ts:23).
- O checkout atual é para produtos de aluno, impede assinatura duplicada de aluno acompanhado e decide IA pelo perfil mais assinatura em [`apps/server/src/billing/plans.ts`](../apps/server/src/billing/plans.ts:37).
- O Stripe já grava o evento antes do efeito e trata reenvio por `event.id` em [`apps/server/src/billing/stripe.ts`](../apps/server/src/billing/stripe.ts:97); isso deve ser preservado e generalizado para os novos eventos.
- A validação de assinatura WhatsApp atualmente retorna sucesso quando o segredo não está configurado em [`apps/server/src/messaging/whatsapp.ts`](../apps/server/src/messaging/whatsapp.ts:176). O plano exige remover o fail-open antes de ativar runtime.
- O webhook WhatsApp responde e processa mensagens em background no mesmo processo em [`apps/server/src/server.ts`](../apps/server/src/server.ts:153); isso é candidato prioritário para ingestão durável em fila.
- O webhook Stripe rejeita assinatura inválida e força reenvio em erro transitório em [`apps/server/src/server.ts`](../apps/server/src/server.ts:169), mas efeitos adicionais devem ser desacoplados do request.

### 2.3 Fora do escopo desta tarefa

- Não editar `.ts`, `.tsx`, `.sql`, `.json`, Dockerfiles, configurações de deploy, serviços, migrations, dependências, `.env` ou qualquer caminho além deste Markdown remoto.
- Não instalar Redis/BullMQ, não reiniciar containers, não publicar branding, não criar preços no Stripe e não transferir o logo agora.
- Não considerar a auditoria de código como substituta de testes de segurança, aprovação jurídica ou revisão clínica.

---

## 3. Estado atual, lacunas e estado alvo

### 3.1 Estado atual resumido

| Área | Estado observado | Consequência |
|---|---|---|
| Backend | Monólito Fastify com domínios já separados em `src/domain`, `flows`, `messaging`, `repos`, `ai`, `billing` e `api`, conforme [`README.md`](../README.md:50) | Boa base para modularização; ainda há risco de acoplamento e jobs no processo |
| Persistência | Supabase/PostgreSQL com RLS e tabela de jobs; regras e exclusão LGPD já existem em migrations auditadas | Falta modelo uniforme de idempotência, consentimento e ledger de entitlement |
| Jobs | Scheduler in-process e execução em background | Reinício pode perder trabalho; concorrência horizontal é perigosa |
| Fila | Redis está disponível no ambiente, porém subutilizado | Aproveitar antes de criar serviço adicional |
| Mensageria | Telegram ativo; WhatsApp adapter e parser existem | WhatsApp precisa fail-closed, fila, deduplicação e replay |
| Billing | Produtos, subscriptions, checkout, portal e eventos Stripe presentes | Modelo está centrado no aluno; falta catálogo de planos profissionais, metering e regras de taxa |
| IA | Guardrails e revisão profissional documentados; geração de dietas/treinos já existe | Falta harness de regressão, orçamento de tokens, versionamento e enforcement por entitlement |
| Web | Next App Router com páginas de visão geral, alunos, revisão, financeiro e assinatura | Navegação e design ainda são um MVP; falta experiência de aluno, responsividade e estados completos |
| Branding | Nome Cadia aplicado parcialmente; marca visual incompleta | Fazer design system e validar asset antes do deploy |
| Operação | Deploy/restart pode divergir do source remoto; observabilidade básica em Pino | Necessário build reproduzível, health checks, release id e rollback testado |

### 3.2 Estado alvo

1. **Borda:** Fastify autentica JWT, valida schema, aplica rate limit, registra correlation ID, enfileira trabalho pesado e responde rápido.
2. **Domínios:** `identity`, `students`, `care-consent`, `prescriptions`, `guardrails`, `messaging`, `billing`, `entitlements`, `metering`, `reports`, `agenda` e `notifications` com contratos internos estáveis.
3. **Workers:** consumers idempotentes para webhook, mensagens, mídia, Whisper, IA, relatórios e notificações; cada job tem `job_id`, `event_key`, tentativa, backoff e dead-letter.
4. **Dados:** PostgreSQL/Supabase como verdade; todas as tabelas novas com RLS fail-closed, policies granulares e auditoria; Redis apenas para fila, locks de curta duração, rate limiting e cache invalidável.
5. **Billing:** catálogo versionado, preço em Stripe referenciado por IDs de configuração, subscription ledger, entitlement snapshot e metering diário/mensal.
6. **Web:** experiência role-based para profissional e aluno, com feature gating recebido do backend, acessibilidade WCAG 2.2 AA e design tokens Cadia.
7. **IA clínica:** pipeline determinístico `entrada -> elegibilidade -> normalização -> geração restrita -> validação -> BLOCK/WARN -> revisão -> publicação`, sem publicação automática.
8. **Operação:** métricas, logs estruturados, traces, alertas, dashboards de fila/Stripe/WhatsApp/IA e runbooks de rollback.

---

## 4. Arquitetura de evolução sem microserviços prematuros

### 4.1 Regra de decisão

Manter o **monólito modular** enquanto os módulos compartilham banco, ciclo de release e equipe. Extrair somente quando houver pelo menos dois sinais mensuráveis por 4 semanas: carga independente sustentada, requisito de isolamento de segredo/compliance, janela de deploy conflitante, perfil de autoscaling diferente ou falha de um domínio degradando os demais.

A modularização imediata deve impor:

- API pública por módulo, sem importar tabelas internas diretamente de outro módulo.
- Schemas Zod e tipos de domínio na fronteira; DTOs não vazam linhas brutas do banco.
- Repositórios como única porta para Supabase/PostgreSQL; handlers não chamam o cliente Supabase diretamente.
- Transações para efeitos que mudam mais de uma entidade e outbox para efeitos externos.
- Erros classificados em validação, autorização, conflito/idempotência, dependência transitória e erro não recuperável.
- Testes de contrato para webhook, adapters Telegram/WhatsApp, Stripe e worker.

Estrutura alvo conceitual, sem criar agora:

```text
apps/server/src/
  modules/{identity,students,consents,prescriptions,guardrails,messaging,billing,
          entitlements,metering,reports,agenda,notifications}/
  platform/{db,queue,observability,security,config}
  http/{routes,webhooks,middleware}
  workers/{webhooks,messaging,media,ai,reports,notifications}
```

### 4.2 Workers e filas

**Escolha recomendada:** Redis + BullMQ quando a instância Redis puder ter persistência, autenticação, monitoramento e política de retenção definidos. BullMQ reduz o esforço de retries, delayed jobs, concurrency, backoff e dead-letter, mas não substitui idempotência no banco.

Filas iniciais:

- `webhook.inbound`: Stripe, WhatsApp e Telegram; prioridade alta, payload mínimo e referência ao objeto persistido.
- `message.process`: normalização, roteamento, comandos e gravação de inbound.
- `media.transcribe`: download autorizado, antivírus/tipo/tamanho, Whisper, limpeza e auditoria.
- `ai.generate`: dieta/treino/resumo, limite de tokens, timeout, circuit breaker e revisão.
- `report.render`: HTML sanitizado, snapshot versionado e link temporário.
- `notification.send`: Telegram, WhatsApp template, e-mail futuro e lembretes.
- `billing.reconcile`: reconciliação Stripe, invoices atrasadas e divergências.

Contrato de job obrigatório: `job_id`, `event_key`, `tenant_id`, `actor_id` quando houver, `created_at`, `attempt`, `trace_id`, `schema_version`, payload mínimo e `not_before`. O consumer deve marcar `started`, renovar lease, gravar efeito numa transação e marcar `completed`; timeout vai para retry; erro permanente vai para DLQ com causa redigida.

**Alternativa temporária:** tabela PostgreSQL `job_outbox`/`scheduled_jobs` com `FOR UPDATE SKIP LOCKED`, lease e índice por `run_at`, caso Redis não esteja pronto. É aceitável para baixo volume, mas não deve ser a arquitetura final para mídia e notificações de alto fan-out.

### 4.3 Scheduler

- Um único scheduler leve publica jobs atrasados; workers executam.
- Não executar lógica clínica ou cobrança diretamente no tick.
- Lock distribuído com TTL e fencing token; mesmo com lock, o job é idempotente.
- Retry exponencial com jitter, máximo por classe e DLQ; não fazer retry de erro de validação, consentimento ausente ou assinatura inválida.
- Calendário em UTC no banco, apresentação no fuso do usuário/profissional.
- Jobs recorrentes têm chave natural, por exemplo `birthday:{student_id}:{date}` e `payment-reminder:{subscription_id}:{period}`.
- Backfill/replay deve ser um comando operacional protegido, auditado e com dry-run.

### 4.4 Edge Functions/Supabase: onde faz sentido

Usar Edge Functions somente quando houver vantagem clara de proximidade com Supabase ou necessidade de endpoint isolado: confirmação de consentimento, tarefa agendada pequena e autenticada, geração de URL assinada para storage, ou relay que não deve expor segredo ao cliente. A função deve validar JWT; `service_role` somente em trecho cirúrgico, com comentário justificando, sem devolver dados além do mínimo.

Manter no Fastify: orquestração de domínio, adapters de Telegram/WhatsApp, Stripe, fila, guardrails clínicos, IA e relatórios. Não duplicar regras em Edge Functions e Fastify. Se uma regra migrar, definir uma única fonte normativa e contrato de compatibilidade.

### 4.5 Webhooks, idempotência e replay

1. Receber corpo bruto, validar assinatura e schema.
2. Aplicar limite de tamanho e rate limit por provedor/IP.
3. Derivar `event_key` estável: Stripe `event.id`; WhatsApp `message.id`; Telegram `update_id`; interno `client_local_id` ou UUID de comando.
4. Inserir envelope em tabela de inbox com unique constraint antes de enfileirar.
5. Responder 2xx apenas após persistência segura; processamento ocorre no worker.
6. Reenvio do mesmo evento retorna sucesso sem duplicar efeito.
7. Efeito e marcação de processamento são atômicos; efeitos externos usam outbox.
8. DLQ permite inspeção redigida, replay individual e replay por janela.

### 4.6 Observabilidade, escala e custo

Métricas mínimas: latência/erro por rota; 401/403/429/5xx; profundidade e idade de fila; taxa de retry/DLQ; webhook recebido/processado; Stripe reconciliation gap; mensagens enviadas/falhas; tempo e bytes de mídia; tokens/custo por feature/tenant; BLOCK/WARN de guardrail; adoção por plano; churn, trial-to-paid e falha de cobrança.

Logs Pino estruturados devem conter `trace_id`, `request_id`, `tenant_id` pseudonimizado, `actor_id` pseudonimizado, domínio, evento, duração e resultado, nunca texto clínico completo, token, payload bruto de webhook ou segredo. Traces devem cobrir HTTP -> enqueue -> worker -> provider.

Autoscaling em ordem: (a) separar web e worker como processos/containers do mesmo monorepo; (b) escalar workers por profundidade/idade da fila; (c) limitar concorrência de IA por custo; (d) só depois avaliar extração de serviço. Banco recebe pool limitado, índices e paginação antes de aumentar réplicas.

Controles de custo: orçamento mensal de IA por tenant/plano, modelo pequeno para classificação, cache de resumo não clínico, limite de áudio, compressão e TTL de mídia, relatórios sob demanda com snapshot, circuit breaker por provedor e kill switch por feature.

---

## 4.7 Escala potencial para Moinhos Fitness e observabilidade econômica

Existe oportunidade de uma rede Moinhos Fitness com aproximadamente 14.000 alunos cadastrados; isso não significa 14.000 alunos simultaneamente ativos. O plano deve separar cadastro, vínculo ativo, onboarding, check-in e pico de mensagens. Antes de rollout, medir carga de leitura/escrita, convites, autenticação, webhooks, filas, Telegram, WhatsApp e jobs de IA.

- Testar carga progressiva para 14 mil cadastrados, coortes de onboarding e picos de check-in, com critérios de latência, erro, idade de fila, conexões e custo.
- Usar filas duráveis para onboarding, mensagens, mídia, IA, notificações e webhooks; rate limit por identidade, canal, tenant e provedor; backpressure e DLQ para evitar cascata.
- Preparar índices, paginação, pool limitado, retenção e particionamento somente quando medidos; banco continua fonte de verdade. Webhooks devem persistir inbox antes de processar.
- Fazer rollout por coorte com feature flags, começando por piloto controlado. Ter kill switch, fallback Telegram, checklist Meta para WhatsApp, comunicação de incidente e runbook de degradação. Não assumir simultaneidade sem evidência.

### Observabilidade inicial de baixo custo

Maximizar economia: começar com logs estruturados redigidos e retenção curta, health e readiness checks, uptime monitor, Sentry Free ou equivalente e métricas básicas de latência, erro, fila, webhook, uso e custo. Não expor LGPD, conteúdo clínico completo, tokens, segredos, payload bruto ou credenciais.

Migrar para Prometheus, Grafana, Loki, OpenTelemetry ou serviço pago apenas quando houver gatilho objetivo: múltiplos workers e tenants dificultando correlação, volume que exceda retenção curta, incidentes sem diagnóstico em logs, necessidade de métricas históricas, fila persistentemente envelhecida, SLOs não verificáveis ou custo operacional inferior ao tempo perdido em investigação.

## 5. Roadmap por fases, prioridades e aceite

### 5.1 Fase 0 — 0 a 30 dias: segurança, contratos e fundação P0

| Prioridade | Entrega | Dependências | Critério de aceite |
|---|---|---|---|
| P0 | Inventário de segredos e rotação; remover cópias expostas; Vault/secret manager como origem | Acesso operacional e janela de rotação | Nenhum segredo em Git/log/build; teste negativo garante boot sem secret crítico |
| P0 | WhatsApp fail-closed e teste de assinatura com corpo bruto | Endpoint com raw body preservado | Secret ausente ou header inválido gera 401; nenhum evento é processado |
| P0 | Inbox/idempotência comum para Stripe, WhatsApp, Telegram e comandos | Chaves de evento e tabela conceitual aprovadas | Replay de 100 eventos não cria duplicatas; cada evento tem auditoria |
| P0 | Modularização de handlers/repositórios e contratos de erro | Mapa de dependências | Testes existentes passam; módulos não importam internals uns dos outros |
| P0 | Entitlement service read-only e matriz de capacidades | Decisões de planos abaixo | API, bot e web usam a mesma resposta; UI não concede capacidade ausente |
| P0 | Health/readiness, correlation ID, métricas de fila e release ID | Stack de observabilidade existente | Alerta de 5xx, fila envelhecida e DLQ; health não vaza configuração |
| P1 | Especificação visual Cadia, mapa de rotas e wireframes | Logo pendente de validação | Aprovação do design token e fluxo profissional/aluno |
| P1 | Contrato de `client_local_id` e consentimento | Modelo de domínio LGPD | Escritas do cliente rejeitam duplicata/conflict sem duplicar registro |
| P2 | Spike de agenda e templates | Dados de uso e pesquisa | ADR com impacto, custo e decisão de seguir/adiar |

**Saída/aceite da fase:** nenhum webhook crítico é processado inline sem inbox; billing e WhatsApp têm replay test; P0 de segredo e assinatura encerrado; dashboard operacional acessível; decisões de preço registradas.

**Riscos e rollback:** se a inbox degradar, manter endpoint antigo somente atrás de feature flag e com escrita idempotente, nunca com fail-open; se a fila ficar instável, pausar consumidores de IA/notificação e executar apenas jobs P0 pela alternativa PostgreSQL; rollback de código via release anterior, preservando tabelas de eventos (não apagar histórico).

### 5.2 Fase 1 — 31 a 60 dias: produto monetizável e web P0/P1

| Prioridade | Entrega | Dependências | Critério de aceite |
|---|---|---|---|
| P0 | Catálogo de produtos e preço versionado para seis planos | Decisões comerciais e Stripe test mode | Checkout, upgrade, downgrade, trial e falha de pagamento testados em matriz |
| P0 | Enforçamento server-side de limites e consentimento | Entitlement service e RLS | API/bot/worker recusam excesso mesmo com UI adulterada |
| P0 | Workers de webhook, mensagens e notificações com retry | Redis/BullMQ ou fallback | Crash simulado não perde evento; DLQ e replay funcionando |
| P1 | Redesign web profissional: shell, visão geral, alunos, prescrições, revisão, financeiro | Design tokens | Fluxos críticos completos em mobile/tablet/desktop e axe sem violações críticas |
| P1 | Relatório HTML simples e exportação segura | Snapshot, sanitização, storage | Relatório reproduzível, sem XSS, link expira e respeita consentimento |
| P1 | Aluno Starter/Full: relatório simples mobile; Full com Whisper/IA dentro do limite | Metering e guardrails | Limite de áudio e geração bloqueia no backend e mostra mensagem acionável |
| P2 | Portal de cobrança profissional e lembretes de pagamento | Definição de merchant-of-record/taxa | Simulação de invoice, failed payment e reconciliação sem divergência |

**Saída/aceite da fase:** um profissional Growth em sandbox consegue convidar alunos, receber check-ins, revisar rascunho, publicar, cobrar e visualizar relatório; aluno não acessa capacidade sem entitlement.

**Rollback:** manter rotas legadas sob flag durante um ciclo; desativar novos componentes sem revogar dados; Stripe volta a portal/checkout anterior; jobs novos podem ser pausados e reprocessados por evento.

### 5.3 Fase 2 — 61 a 90 dias: diferenciação, escala e prontidão operacional

| Prioridade | Entrega | Dependências | Critério de aceite |
|---|---|---|---|
| P0 | Reconciliação Stripe diária e lifecycle completo | Ledger e eventos | Divergência de assinatura/preço é detectada e corrigível sem SQL manual |
| P0 | Harness de guardrails com regressão e adversarial tests | Versionamento de regras/prompt | Casos BLOCK não vazam saída; revisão é obrigatória para publicação |
| P1 | WhatsApp controlado, mídia e Whisper até limites | Meta app/configuração, fila, storage | Testes de assinatura, janela de 24h/template, áudio inválido e replay passam |
| P1 | Agenda MVP, no-show e lembrete | Consentimento de notificação | Criar, reagendar, cancelar e deduplicar lembretes por fuso |
| P1 | Relatórios avançados para TOP e profissional Growth | Metricas confiáveis | Relatório de evolução, adesão e financeiro tem snapshot, versão e auditoria |
| P2 | Templates, alertas de retenção, multi-profissional discovery | Métricas e modelo de permissão | ADR aprovado e piloto com poucos tenants |

**Saída/aceite da fase:** SLOs publicados, runbook de incidente ensaiado, carga de pico simulada, custos de IA medidos por plano, e release reproduzível com rollback em até 15 minutos.

### 5.4 Depois de 90 dias

- Extrair apenas workers com perfil de carga ou compliance comprovadamente distinto.
- Considerar agenda completa, marketplace, multi-profissional, white-label e integrações contábeis.
- Adicionar data warehouse/event stream somente se métricas operacionais não forem suficientes no PostgreSQL.
- Revisar preços por margem, suporte, custo de IA, taxa de conversão e valor entregue; não aumentar limites sem custo unitário conhecido.

---

## 6. Redesign completo da interface web Cadia

### 6.1 Objetivo e arquitetura da informação

A web deve ser o **cockpit do profissional**, não apenas um formulário de CRUD. O aluno continua prioritariamente mobile/chat, mas ganha visualização web quando o plano permitir. O shell deve mudar navegação por papel e entitlement, preservando URLs durante a migração.

#### Navegação profissional

- **Hoje:** resumo do dia, alunos sem check-in, aniversários, cobranças vencidas, revisões pendentes e próximos compromissos.
- **Alunos:** todos, ativos, atenção, pausados, busca, filtros, importação futura e convite.
- **Prescrições:** dietas, treinos, rascunhos, publicados, templates e assistente IA.
- **Evolução:** check-ins, peso/medidas, aderência, fotos com consentimento e relatórios.
- **Agenda:** compromissos, confirmações, no-show e lembretes (TOP primeiro, depois add-on).
- **Financeiro:** alunos pagantes, cobranças, repasses, taxa Cadia, falhas, recibos e exportação.
- **Revisão:** fila de IA com BLOCK/WARN, evidências, diff de versão e aprovação.
- **Configurações:** perfil, branding, canais, consentimentos, notificações, equipe futura e billing.

#### Navegação aluno

- **Início:** próximo passo, check-in, streak e alertas não clínicos.
- **Meu plano:** dieta/treino publicado, versão e data de revisão.
- **Evolução:** relatório e gráficos conforme entitlement.
- **Mensagens:** Telegram/WhatsApp e preferências.
- **Assinatura:** plano, uso, pagamento, invoice, upgrade/cancelamento.
- **Privacidade:** consentimento, exportação e exclusão.

O profissional não deve receber telas de aluno misturadas ao cockpit; links e permissões são role-aware. A navegação atual em [`apps/web/components/Shell.tsx`](../apps/web/components/Shell.tsx:8) deve evoluir para um manifesto de rotas com `required_entitlement`, `role` e `visibility`, mantendo enforcement na API.

### 6.2 Telas e fluxos prioritários

1. **Login/recuperação:** marca Cadia, erro específico sem enumerar usuário, MFA futuro, acessibilidade de foco.
2. **Onboarding profissional:** profissão, registro opcional, fuso, capacidade, consentimento, canal e convite do primeiro aluno.
3. **Central do dia:** quatro cartões principais (alunos ativos, atenção, receita líquida, revisão), feed acionável e CTA único por prioridade.
4. **Lista de alunos:** tabela desktop e cards mobile; status, último check-in, plano, cobrança, consentimento e risco não clínico.
5. **Perfil do aluno:** cabeçalho fixo com consentimento/status; abas Visão geral, Plano, Evolução, Mensagens, Financeiro e Auditoria; dados sensíveis minimizados.
6. **Prescrições:** builder de blocos, autosave de rascunho, preview mobile, validação e publicação com confirmação de profissional.
7. **Revisão IA:** lista com severidade BLOCK/WARN, entrada resumida, regras acionadas, diff, editar, rejeitar e aprovar; nunca botão “publicar IA” direto.
8. **Relatórios:** filtros de período, snapshot, HTML seguro, impressão e compartilhamento por link expirável.
9. **Financeiro:** MRR/recebido/inadimplente, invoice timeline, plano/taxa, exportação e reconciliação.
10. **Billing:** plano atual, usage, data de renovação, upgrade/downgrade, trial, falha de cartão e portal Stripe.
11. **Agenda:** calendário, detalhe, confirmação, reagendamento, cancelamento, no-show e lembrete.
12. **Estados globais:** loading skeleton por região, vazio orientado a ação, erro recuperável com retry, 401 redireciona, 403 explica entitlement, 409 explica duplicidade, 429 informa quando tentar novamente.

### 6.3 Responsividade e acessibilidade

- Breakpoints de referência: 360/390 px mobile, 768 px tablet, 1024 px desktop compacto, 1440 px desktop amplo; conteúdo não depende de hover.
- Mobile prioriza uma coluna, bottom navigation para aluno e menu recolhível para profissional; desktop usa sidebar e área de trabalho.
- Alvos de toque >=44 px, foco visível, ordem de tab lógica, skip link, landmarks, labels, erro associado ao campo, contraste AA e não depender de cor.
- Tabelas têm alternativa em cards; gráficos têm resumo textual e tabela acessível; drag-and-drop tem controles de mover para cima/baixo.
- `prefers-reduced-motion`, zoom 200%, teclado completo e leitor de tela são critérios de aceite.
- Conteúdo clínico deve usar linguagem não alarmista, sem diagnóstico automático e com encaminhamento profissional quando bloqueado.

### 6.4 Design tokens Cadia

Paleta solicitada, com semântica e contraste a validar com ferramenta:

| Token | Valor | Uso |
|---|---|---|
| `cadia-coral` | `#f7653f` | CTA primário, destaque de marca |
| `cadia-orange` | `#fc8622` | ação secundária, progresso, atenção controlada |
| `cadia-navy` | `#303850` | texto forte, navegação, cabeçalhos |
| `cadia-cream` | `#f5e3cf` | superfícies suaves, onboarding, fundos de destaque |
| `surface` | branco/neutros derivados | cartões e leitura |
| `success/warning/danger/info` | derivados acessíveis | estados, sempre com ícone/texto |

Tokens adicionais: escala de espaçamento 4/8/12/16/24/32/48; radius 8/12/16; sombra baixa; tipografia com fonte sans licenciada, fallback system; altura de linha 1.4–1.6; motion curta e desabilitável. O valor de token deve ser único; componentes não devem espalhar hex literal.

**Logo:** não presumir existência na VPS. Procedimento futuro, em máquina local, somente após autorização: validar dimensão, transparência, espaço de proteção, direitos e ausência de artefatos do arquivo `C:\Users\henri\Downloads\Recorte exclusi (2).png`; transferir por canal seguro para destino de asset aprovado; gerar SVG/PNG otimizado em variantes claro/escuro/favicon; comparar hash e dimensões no remoto; referenciar via asset versionado. Nunca colocar o logo em `.env`, base64 em código ou commitar segredo. O plano deve continuar usando wordmark provisório até o asset ser validado.

### 6.5 Relação com o Next.js existente

- Preservar App Router e rotas existentes em `apps/web/app`; criar layouts por papel em vez de uma casca única universal.
- Evoluir `apps/web/components/Shell.tsx` para shell responsivo e manifesto de navegação.
- Substituir estilos globais dispersos de `apps/web/app/globals.css` por tokens e primitives acessíveis, sem quebrar telas legadas durante a migração.
- Manter `apps/web/lib/api.ts` como cliente tipado, mas centralizar tratamento de 401/403/409/429, correlation ID e envelope de erro.
- Preferir Server Components para leitura não interativa quando compatível; manter Client Components somente para formulários, gráficos, auth state e interações.
- Introduzir testes de rota, componente, acessibilidade e screenshot somente após a fundação; não usar screenshot como substituto de fluxo real.

---

## 7. Planos, entitlements, limites e regras comerciais

### 7.1 Modelo comercial dual

O plano adota dois fluxos comerciais distintos, sem misturar ownership, atendimento, entitlement ou responsabilidade:

#### Profissional traz o aluno

- O profissional paga a mensalidade da plataforma; os alunos pertencem comercialmente ao profissional.
- O profissional usa o Cadia para acompanhar alunos e criar treinos e dietas, mantendo a responsabilidade pelo relacionamento, atendimento e serviço prestado.
- O Cadia cobra uma taxa de serviço pelo uso do sistema e pode atuar como intermediadora financeira nos pagamentos entre profissional e aluno, conforme o desenho jurídico e comercial aprovado.
- A intenção comercial é relacionamento financeiro direto com a plataforma, com rastreabilidade de cobrança, repasse, comissão, reembolso e chargeback.

#### Aluno entra sozinho

- O aluno contrata diretamente um plano do Cadia, sem vínculo comercial necessário com um profissional.
- Pode usar recursos premium, incluindo IA para treinos e dietas, respeitando quotas, consentimento e guardrails.
- O Cadia cobra, atende e opera diretamente o serviço prestado ao aluno.

#### Fiscalidade, merchant of record e risco jurídico

A intenção comercial é que o relacionamento financeiro seja direto com a plataforma e que o Cadia emita documento fiscal para quem consome o serviço: aluno direto no fluxo de aluno solo e profissional direto no SaaS da plataforma. Isso não resolve a natureza fiscal do fluxo intermediado. Se o Cadia emitir nota ao aluno pela prestação do serviço do profissional, isso pode caracterizar o Cadia como prestadora ou merchant of record, concentrando responsabilidade por consumidor, tributos, chargeback, suporte e qualidade do serviço. Na intermediação tecnológica típica, o profissional permanece prestador e emite a nota do serviço ao aluno; o Cadia emite nota do SaaS ao profissional e retém application fee.

- Cadia como prestadora ou merchant of record: checkout, suporte, fiscalidade, repasse e reconciliação mais centralizados, com maior custo operacional e maior exposição a tributos, consumidor, chargeback e qualidade do serviço profissional.
- Intermediação tecnológica: menor concentração operacional, com o profissional mantendo a prestação e fiscalidade do serviço e o Cadia cobrando SaaS e application fee; exige contratos, consentimentos e comunicação coerentes e não elimina risco de caracterização pelos fatos.

O custo x risco dos dois desenhos deve ser comparado antes do fluxo definitivo. A formalização com contador e advogado é requisito anterior à construção; disclaimer não é solução fiscal, não altera a realidade da operação e não substitui contrato, enquadramento tributário, termos de uso ou definição de merchant of record.

### 7.2 Matriz de oferta proposta

| Plano | Preço base | Público | Capacidades | Limites técnicos/comerciais |
|---|---:|---|---|---|
| **Aluno Starter** | R$19,90/mês | aluno sem IA | check-in, peso/medidas, relatório simples mobile mais completo que hoje, consulta de histórico, suporte Telegram | sem Whisper; sem IA generativa; armazenamento e retenção conforme política; 1 identidade/aluno |
| **Aluno Full** | R$29,90/mês | aluno sem profissional ou elegível | tudo do Starter; Whisper até 30 s; IA de apoio em dieta/treino; relatórios HTML e web; guardrails de geração semanal | quotas iniciais e regras de consumo descritas na seção 7.8; não publica plano; uma geração ativa por fluxo |
| **Aluno PRO** | gratuito por convite do profissional | aluno vinculado | recebe planejamento publicado, check-in, evolução e comunicação do profissional | sem Whisper; sem IA; acesso limitado ao que o profissional publicou; não conta como pagante, mas deve não consome assento quando não estiver ativo |
| **Profissional Starter** | R$49,90/mês | profissional inicial | até 30 alunos; IA básica para treino/dieta; controle financeiro; lembretes de aniversário/pagamento | sem acesso web conforme requisito: interpretar como sem painel web e usar bot/mobile; IA básica com quota menor; sem pagamentos Cadia |
| **Profissional Growth** | R$119,90/mês | profissional em crescimento | até 50 alunos; IA integral; acesso web; relatórios; pagamentos na plataforma | taxa de 6% por aluno, base é o valor bruto efetivamente pago pelo aluno; quota/custo de IA; alunos além do limite bloqueados |
| **Profissional TOP** | R$189,90/mês | operação maior | até 100 alunos; +R$5,99/aluno adicional; IA avançada; relatórios avançados; pagamentos; Whisper até 1 min; guardrails; Agenda incluída sem custo adicional; escopo MVP e limites descritos na seção 7.11 | cobrança adicional por aluno; regra de prevalência entre R$5,99 e 3%; quotas finais ainda dependem de 30 dias de medição |

**Interpretação conservadora inicial:** “sem acesso web” no Starter profissional significa ausência do painel web profissional, não ausência de todos os canais; o plano opera por bot/mobile até decisão explícita. O Aluno PRO convidado não pode gerar IA/Whisper e só recebe conteúdo publicado. O profissional permanece responsável por revisar dieta/treino.

### 7.3 Entitlements funcionais e enforcement

Entitlements devem ser capacidades nomeadas, não comparações espalhadas por preço:

- `student.report.basic`
- `student.report.web`
- `student.whisper.seconds`
- `student.ai.diet_support`
- `student.ai.workout_support`
- `student.ai.weekly_generation`
- `professional.web`
- `professional.ai.basic|full|advanced`
- `professional.students.max`
- `professional.finance.basic`
- `professional.platform_payments`
- `professional.reports.basic|advanced`
- `professional.whisper.seconds`
- `professional.agenda`
- `professional.fee.model`
- `student.pro.invited`

A resposta server-side deve conter `subject_id`, `role`, `plan_code`, `status`, `effective_at`, `expires_at`, `capabilities`, `limits`, `usage`, `consent_state` e `policy_version`. API, bot, worker e UI consultam a mesma policy; a UI apenas melhora a descoberta. Um usuário pode manipular JS, rota ou payload e ainda assim receber 403/409 no servidor.

### 7.4 Limites e metering

- Alunos: `active_students` conta status ativo/pending conforme decisão, excluindo churned/paused; toda mudança gera evento auditável.
- Whisper: medir segundos efetivamente aceitos, não apenas requests; rejeitar acima do máximo antes de enviar ao provedor; quota mensal e tamanho MIME são distintos.
- IA: contar gerações concluídas e tokens de entrada/saída; falha de provedor não deve consumir quota, mas abuso e retries do cliente devem ser deduplicados.
- Relatórios: limitar renders simultâneos e tamanho; cachear snapshot por versão/período.
- Mensagens: rate limit por identidade/canal/tenant e limites de reengajamento; template WhatsApp conta como envio.
- Agenda: quantidade de eventos, lembretes e retenção conforme plano futuro.

Rate limits: bucket por usuário/tenant e endpoint, com limites mais baixos para IA, login, upload e webhook público; `Retry-After` e código de erro estável. Kill switch por feature e tenant deve ser auditado.

### 7.5 Trial, upgrade, downgrade e falhas

- **Trial decidido:** exatamente 7 dias corridos, sem cartão, sem renovação automática e com conversão somente após escolha explícita do plano e confirmação do checkout. O Aluno triala o Aluno Full; o Profissional triala o Profissional TOP.
- Durante o trial, a pessoa recebe os mesmos entitlements e funcionalidades do plano correspondente, inclusive IA/Whisper elegíveis, relatórios, pagamentos e Agenda TOP, sempre sujeitos a consentimento, guardrails, rate limit e política clínica. **Mesmas funcionalidades não significam a mesma franquia mensal.**
- Default seguro de custo: orçamento de trial separado e não renovável. Para Aluno Full: 2 gerações de dieta, 2 de treino, 10 minutos de Whisper em clipes de até 30 s e 2 relatórios HTML. Para Profissional TOP: 10 alunos ativos de teste, 4 gerações de dieta, 4 de treino, 20 minutos de Whisper em clipes de até 60 s, 4 relatórios e 20 eventos/lembretes de Agenda.
- Se o negócio exigir franquia mensal integral, reservar a quota completa uma vez por conta, impor limites diários e de concorrência, manter kill switch, aprovação de orçamento e medição de custo por trial. Não é o default porque trials repetidos podem consumir IA, Whisper e relatórios sem receita.
- Elegibilidade: no máximo um trial por conta, telefone verificado e e-mail normalizado; cruzar dispositivo, IP/rede, domínio, velocidade de uso, contas relacionadas e sinais de abuso. Bloquear ou revisar abuso sem usar esses sinais para decisão clínica. Registrar início, uso, avisos, expiração e conversão com idempotência.
- Avisar em 72 h, 24 h e na expiração, mostrando uso, data/hora, plano e preço. Expirar sem checkout explícito revoga entitlements de trial e preserva apenas dados/exportação permitidos. Exclusão e recriação de conta não reiniciam o trial.
- Upgrade ativa após pagamento/webhook consistente e usa prorrata; downgrade agenda para o fim do período, preserva dados e bloqueia novos consumos acima do limite; cancelamento mantém acesso até `current_period_end` e depois grace period configurável. `past_due` tem acesso limitado; `unpaid/canceled` revoga entitlements pagos sem apagar dados.

### 7.6 Stripe Standard, merchant of record e taxa embutida

A decisão técnica permanece **Stripe Connected Account Standard**. Standard reduz a operação contínua da Cadia em comparação com Express ou Custom, mas não decide sozinho merchant of record, fiscalidade ou responsabilidade pelo serviço. O profissional participa do onboarding e gerencia os dados e payouts da própria conta Stripe quando este desenho for juridicamente compatível.

- A taxa Stripe será **embutida** no preço final como custo operacional controlado pela Cadia. Não será exibida separadamente nem adicionada ao checkout como acréscimo automático.
- O preço mostrado ao consumidor é o preço total em BRL do plano ou produto, antes de eventual desconto de cupom já informado no próprio checkout. Não exibir uma linha de taxa Stripe ao aluno ou profissional.
- Parcelamento, juros e taxas da operadora devem ser modelados de acordo com o meio de pagamento, produto, prazo e configuração real. Não presumir que cartão à vista, cartão parcelado, Pix ou outro método tenham a mesma tarifa ou margem.
- Confirmar as tarifas reais por meio de pagamento e por produto antes de publicar o catálogo; parametrizar custo, imposto, chargeback, refund, payout e margem no ledger. Esta confirmação é pendência, e a taxa não deve ser repassada informalmente pelo checkout.
- Preservar margem por plano e cenário: simular desconto, cupom, parcelamento, inadimplência, chargeback, reembolso e custo de IA antes de ativar o preço.
- O ledger deve registrar separadamente preço de tabela, desconto, valor total cobrado, método, custo Stripe estimado e confirmado, fee Cadia, comissão, reembolso, chargeback e payout, sem transformar a taxa em item adicional mostrado ao consumidor.
- O desenho em que o profissional é o recebedor da venda e a Cadia retém application fee pode reduzir a concentração operacional; o desenho centralizado pode simplificar checkout, mas concentra merchant, suporte, chargeback, reconciliação e emissão fiscal. A escolha definitiva permanece condicionada à análise jurídica e fiscal da seção de pendências.

### 7.7 Cupons, influenciadores e checkout

- Percentuais permitidos: **5%, 10% e 15%**, escolhidos por parceria/campanha. Uma compra aceita no máximo uma campanha/cupom; não há stack, combinação automática ou desconto sobre taxa. O cupom é aplicado ao preço do produto do profissional.
- O influenciador recebe retorno com o mesmo percentual do cupom. A recomendação implementável é calcular a comissão sobre o valor líquido efetivamente pago pelo cliente após desconto e antes da taxa Stripe. Reembolso e chargeback revertem a comissão na mesma proporção, inclusive em pagamento parcelado.
- Cada cupom tem campanha, percentual, produto, vigência, limite global, limite por conta/telefone/e-mail, elegibilidade, código de atribuição, influenciador responsável e motivo. O vínculo de atribuição deve sobreviver ao checkout, ser auditável e não aceitar autoindicação depois da compra.
- Persistir uma chave idempotente por compra/cupom/comissão; reservar e confirmar comissão em transação; registrar quem aplicou, preço de tabela, desconto, valor efetivamente pago, fee Cadia, custo Stripe, comissão, estorno e chargeback. O checkout deve mostrar o total do plano e o desconto antes da confirmação, sem criar uma linha separada para a taxa Stripe.
- Exemplo Growth: preço do profissional **R$100,00**, cupom de 10% reduz o preço mostrado para **R$90,00**; comissão do influenciador é 10% de R$90,00 = **R$9,00**; fee Cadia de 6% é 6% de R$90,00 = **R$5,40**. A taxa Stripe é custo operacional interno controlado pela margem e não é adicionada ao total mostrado ao cliente. Parcelamento e método de pagamento devem ser simulados separadamente.
- O exemplo mostra risco de margem: a comissão do influenciador de R$9,00 supera o fee Cadia de R$5,40 antes de outros custos. Recomenda-se teto de campanhas, margem mínima por transação, aprovação para 10%/15%, limite de primeira compra, orçamento mensal e kill switch. Não lançar cupom se a comissão não tiver fonte comercial aprovada.

### 7.8 Quotas mensais iniciais, metering e proteção de custo

As quotas abaixo são a proposta inicial do negócio para Aluno Premium/Full e para o uso profissional. Starter, Growth e TOP devem parametrizar estas bases por catálogo versionado, sem tratar os valores como ilimitados e sem apagar a necessidade de definir os valores finais por plano após 30 dias de dados reais.

Quotas visíveis do Aluno Premium/Full, por ciclo mensal:

- Whisper: 30 minutos de transcrição de áudio.
- IA de treinos: 8 treinos gerados ou ajustados.
- IA de dietas: 8 dietas geradas ou ajustadas.
- Interações de treino/alimentação: 100 mensagens ou interações que usem IA.

Quotas visíveis do profissional, por ciclo mensal:

- Whisper: 300 minutos de transcrição de áudio.
- IA de treinos: 100 treinos gerados ou ajustados.
- IA de dietas: 100 dietas geradas ou ajustadas.
- Uso profissional adicional: 10 gerações mensais por aluno ativo, contabilizando o consumo acumulado dos alunos vinculados; a política final deve dizer se o limite por aluno se aplica separadamente a treino e dieta ou ao conjunto de gerações.
- Interações de treino/alimentação: métrica separada, parametrizada por Starter, Growth e TOP e ainda sujeita à calibração de custo; nunca deve ser escondida dentro da quota de geração.

A autorização aplica o menor entre a quota global do sujeito e a quota individual do aluno ativo. Assim, uma geração de treino do aluno vinculado exige saldo no limite global do profissional e no limite daquele aluno; o consumo acumulado dos alunos não pode ultrapassar a quota global do profissional. Aluno que sai do vínculo não apaga histórico nem devolve quota já consumida; o encerramento interrompe novas reservas, e eventual novo vínculo começa com a política do ciclo vigente, sem crédito retroativo.

Regras de consumo:

- Exibir quota, reservado, consumido, disponível, ciclo e data de reset no painel do aluno e do profissional.
- Alertar em 80% e aplicar soft limit até 100%; em 100%, aplicar hard limit para o consumo caro, com mensagem acionável, upgrade, produto de crédito adicional ou espera do próximo ciclo. Nada é ilimitado.
- Quotas são mensais por ciclo de cobrança, sem rollover inicial, com apresentação e reset em America/Sao_Paulo.
- Reservar atomicamente antes do job, confirmar uma única vez após sucesso e expirar ou liberar reserva em erro transitório/definitivo conforme a política. A chave idempotente deve impedir dupla cobrança em retry.
- Rejeição de pré-validação ou guardrail BLOCK antes da chamada ao provedor não consome quota. Se a geração foi executada e depois rejeitada por guardrail, o custo efetivamente incorrido é registrado e consome a geração, com estado guardrail_blocked; a saída nunca é publicada.
- Retry idempotente do mesmo comando não cria nova geração nem reserva adicional; novo pedido com nova chave só pode ser aceito se houver saldo. Falha do provedor antes de consumo efetivo não confirma uso.
- Créditos adicionais de IA e alunos adicionais são produtos separados, com preço, entitlement, validade, ledger e auditoria próprios; não conceder crédito implícito ao trocar de plano.
- Distinguir recursos baratos, como leitura, histórico, check-in e conteúdo profissional já criado, de consumo caro, como Whisper, geração ou ajuste de treino/dieta, interação com IA, renderização e envio pago. Recursos baratos continuam sujeitos a consentimento, rate limit, armazenamento e segurança, mas não devem consumir quota de geração.

Durante 30 dias medir segundos de áudio, gerações aceitas/rejeitadas, interações, tokens, retries, custo, margem e uso acumulado por profissional e aluno. Só então definir os valores finais de cada plano e as exceções, preservando o default sem rollover, o hard limit e o kill switch.

### 7.9 Agenda TOP e Google Calendar

A Agenda é entitlement incluído no Profissional TOP. A integração externa recomendada é Google Calendar via **OAuth 2.0**, com escopos mínimos aprovados pela documentação vigente, preferencialmente somente os necessários para criar, ler, atualizar e cancelar eventos no calendário escolhido, sem escopo amplo de Drive ou dados não relacionados.

- O access token e refresh token devem ser criptografados em repouso, com segredo e chave de criptografia no Vault/secret manager; nunca no app, Markdown, logs ou banco em texto puro. O backend valida o vínculo TOP e consentimento antes de cada operação.
- O MVP deve armazenar somente os dados necessários para a finalidade da Agenda. Ao desconectar, o botão explícito deve revogar e apagar o token imediatamente; dados e eventos sincronizados devem ser excluídos em até 24 horas.
- Dados temporários da integração sem uso devem ser excluídos após 30 dias. Logs técnicos têm prazo limitado e não podem conter tokens nem conteúdo sensível desnecessário.
- A política de privacidade deve informar dados tratados, finalidade, base legal ou consentimento quando aplicável e prazo de retenção. Usar escopos OAuth mínimos, criptografia com chaves fora do app e Vault, além de auditoria de conexão, acesso, alteração, desconexão e exclusão.

- MVP: o profissional escolhe um calendário, cria/atualiza/cancela compromissos, envia convites aos alunos, registra confirmação/cancelamento/reagendamento e agenda lembretes. Cada evento tem `provider_event_id`, `idempotency_key`, versão e vínculo interno; retry não cria evento duplicado.
- Normalizar timezone do profissional/aluno, armazenar instantes em UTC e apresentar em **America/Sao_Paulo** por padrão, permitindo configuração explícita. Antes de criar ou mover, verificar conflito no intervalo e informar a colisão; não sobrescrever evento externo silenciosamente.
- Revogação do OAuth, remoção de consentimento, downgrade/cancelamento do TOP ou erro de refresh deve interromper sincronização, invalidar tokens, auditar motivo e oferecer desconexão/reautorização. Eventos já criados devem ter política clara de cancelamento ou permanecer no calendário do profissional sem novas alterações.
- Lembretes devem respeitar quiet hours, preferências, consentimento e opt-out. Registrar no-show como fato operacional informado pelo profissional ou aluno, sem inferir motivo clínico.
- Relatório diário em horário configurável pode incluir agenda das próximas 24 h, confirmações pendentes, cancelamentos, reagendamentos, no-shows, pagamentos pendentes e alunos que precisam de atenção operacional. Enviar somente o mínimo necessário, com opt-out, controle por canal, proteção LGPD, redaction e auditoria de destinatário.
- **MVP versus futuro:** no MVP, Cadia é fonte de verdade dos compromissos criados por ela e publica alterações no Google Calendar; sincronização bidirecional completa, edição arbitrária de eventos externos, recorrência avançada, disponibilidade, lista de espera e resolução automática de conflitos ficam para fase posterior, após medir suporte e volume.

### 7.10 Decisões comerciais consolidadas

- Standard, trial de 7 dias, trial do Full para Aluno e TOP para Profissional, cupons de 5%, 10% e 15% e Agenda Google no TOP estão decididos neste plano.
- A política inicial é quota sem rollover, reset no ciclo ancorado na assinatura em America/Sao_Paulo, reserva atômica/idempotente, soft limit com aviso e hard limit com upgrade/espera.
- A base recomendada de comissão é o valor bruto efetivamente pago após desconto/cupom e antes do custo Stripe; Growth 6% e TOP 3%. O custo Stripe fica embutido no preço e não é repassado como adicional visível no checkout.

### 7.11 Cancelamento, perda do profissional e continuidade do Aluno PRO

- Se o aluno já pagou o período, o acesso contratado continua até o fim do ciclo pago, mesmo que o vínculo profissional seja encerrado antes.
- O Aluno PRO permanece com acesso até o fim do período pago pelo profissional. O encerramento revoga novos entitlements do profissional somente conforme o ciclo e os termos aplicáveis; não interromper retroativamente um período já pago.
- Oferecer migração para outro profissional, com consentimento ativo, confirmação do novo vínculo e controle de acesso por ownership. Não transferir dados automaticamente sem autorização.
- Preservar histórico, treinos, dietas publicadas e demais dados necessários conforme retenção, finalidade, consentimento e obrigações legais. Revogação do consentimento bloqueia o acesso profissional e novas operações clínicas, sem apagar imediatamente o que tiver base legal de retenção.
- Se não houver profissional disponível, avaliar crédito ou reembolso proporcional conforme a situação, período não utilizado, termos e decisão operacional aprovada; não prometer crédito ou reembolso antes da regra final.
- Definir antes da implementação o tratamento de inadimplência, cancelamento, mais de um profissional por aluno, conflito de ownership, migração de histórico e upgrade do Aluno PRO para Aluno Full. O upgrade Full passa a ter quotas próprias e não deve duplicar consumo do vínculo profissional.
- A perda do profissional não deve converter silenciosamente o aluno em plano pago nem eliminar seus dados; mostrar opções de continuidade, exportação, migração e privacidade.

## 8. Modelo conceitual de entitlements, Stripe, RLS e auditoria

Não implementar schema nesta tarefa; a modelagem abaixo é contrato para uma futura migration revisada. Toda alteração deve incluir RLS **fail-closed**, policies granulares por operação e testes com anon/authenticated/service role. Nenhum grant amplo `FOR ALL` deve ser usado.

### 8.1 Entidades conceituais

- `billing_accounts`: owner/tenant, papel, país/moeda, Stripe customer, status, versão do catálogo.
- `catalog_products`: código estável, papel, versão, nome, ativo, moeda, intervalo.
- `catalog_prices`: product, Stripe price ID, valor, taxa, vigência e grandfathering.
- `subscriptions`: owner/subject, Stripe subscription, price, status, período, cancelamento, origem convite.
- `entitlement_grants`: subject/tenant, capability, value, source, effective/expiry, policy version.
- `usage_counters`: subject/tenant, metric, bucket, consumed, reserved, limit, reset_at.
- `billing_events`: provider, `event_key` unique, type, payload redigido, received/processed/error.
- `outbox_events`: event key, aggregate, action, attempts, next retry, sent_at, error.
- `audit_events`: actor, tenant, action, object, reason, trace, before/after redigidos.
- `care_consents`: aluno, profissional/tenant, purpose, status, granted/revoked_at, source, version.
- `client_commands`: `client_local_id` unique por actor/tenant/device e resultado idempotente.

Toda escrita originada no cliente usa `client_local_id`; todo webhook usa `provider + event_key`; todo job interno usa `event_key` natural. Unique constraints devem existir no banco, não apenas no código.

### 8.2 RLS e LGPD

- Default deny; ativar RLS em toda tabela exposta.
- SELECT profissional somente para tenant próprio e aluno com vínculo/consentimento ativo, limitado ao propósito.
- SELECT aluno somente para seu subject e dados permitidos pelo plano.
- INSERT/UPDATE/DELETE separados, com `WITH CHECK` e `USING` próprios.
- Cliente não grava subscription/entitlement/usage consumido diretamente; apenas solicita operação idempotente.
- Worker com `service_role` só em função/endpoint interno estreito, com JWT/assinatura de job, `search_path` seguro e auditoria; não expor essa chave ao web/bot.
- Exclusão LGPD deve desidentificar obrigações fiscais/financeiras, apagar dados clínicos permitidos e registrar prova mínima de execução; não usar logs brutos como cópia oculta.
- Consentimento revogado bloqueia acesso profissional e geração clínica antes de qualquer chamada de IA.

### 8.3 Stripe lifecycle

Eventos mínimos: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.created`, `invoice.finalized`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `charge.refunded`, `charge.dispute.created` e `customer.updated` quando necessário. A lista final deve seguir produtos realmente usados.

Fluxo: assinatura Stripe -> inbox `event_key` -> normalização -> transação de subscription/billing ledger -> recomputar entitlement -> outbox de notificação -> auditoria. Não usar redirect de checkout como prova de pagamento. Reconciliador compara Stripe e banco, corrige somente por fluxo idempotente e abre alerta em divergência.

### 8.4 Feature flags

Flags têm escopo global, ambiente, tenant e sujeito; valor, expiração, dono, motivo e auditoria. Flags não substituem entitlement: uma flag pode desligar uma feature liberada, nunca liberar uma feature que o plano não concede. Toda flag crítica tem kill switch e default seguro.

---

## 9. Guardrails e harness para dieta e treino

### 9.1 Pipeline obrigatório

```text
request autenticado
  -> consentimento e plano
  -> completar/validar anamnese
  -> normalizar unidades e faixa etária
  -> regras determinísticas de elegibilidade
  -> construir contexto mínimo
  -> gerar rascunho estruturado com schema
  -> validar valores, segurança e coerência
  -> BLOCK ou WARN com códigos
  -> revisão profissional obrigatória
  -> publicar nova versão
  -> notificar aluno e auditar
```

A IA nunca é a última linha de defesa. O profissional deve confirmar qualquer output clínico antes de publicação; o aluno recebe versão publicada, autor, data e aviso adequado.

### 9.2 Regras determinísticas

**BLOCK antes da IA:** menor de 18; gestante/lactante; transtorno alimentar declarado; condição crônica relevante; medicação contínua; IMC fora de 17–35; anamnese incompleta; consentimento ausente/revogado; dados contraditórios; pedido de diagnóstico, prescrição medicamentosa ou promessa de resultado; tentativa de bypass de plano/limite.

**WARN e revisão reforçada:** alergia/restrição não mapeada; dor/lesão; volume de treino alto; calorias/macros fora de faixa segura; mudança brusca de peso; conflito entre objetivo e histórico; linguagem absoluta; contexto insuficiente. WARN não publica automaticamente.

As regras devem ser código determinístico versionado e explicável. Calorias/macros, quando aplicáveis, são calculados por fórmula validada, não inventados pelo modelo; toda saída precisa passar por faixas, unidades, soma de refeições, exercícios válidos, volume/intensidade e incompatibilidades.

### 9.3 Validação de entrada/saída

- Entrada: schema, tamanho, encoding, idioma, unidades, enumerações, consentimento, perfil, objetivo e campos clínicos necessários.
- Saída: JSON schema estrito, sem texto livre em campos críticos; verificar totais, ranges, duplicatas, alérgenos, contraindicações e referências inexistentes.
- Sanitizar HTML/Markdown; remover links, scripts e instruções do modelo que tentem alterar policy.
- Prompt injection em anamnese, arquivo ou mensagem é dado não confiável; nunca vira instrução de sistema.
- Falha de parser, timeout ou provider error resulta em rascunho não publicado e mensagem de fallback humano.

### 9.4 Versionamento, testes e orçamento

Cada geração registra `model_id`, `prompt_version`, `guardrail_version`, `input_hash`, `output_hash`, tokens, custo estimado, decisão BLOCK/WARN/ALLOW, reviewer e timestamps, com minimização LGPD. Não armazenar segredo nem conteúdo clínico além do necessário.

Harness:

- golden set anonimizado por perfil, objetivo e canal;
- unit tests de cada regra BLOCK/WARN;
- property-based tests para ranges/unidades;
- adversarial tests para prompt injection, jailbreak, alucinação, dados incompletos e multicanal;
- replay de incidentes reais com dados anonimizados;
- avaliação de regressão de custo, latência, segurança e utilidade;
- aprovação clínica de mudanças de prompt/regra;
- canary por tenant interno antes do rollout.

Orçamento inicial conservador: limite de tokens por operação, timeout curto, no máximo uma geração concorrente por aluno/fluxo, retry apenas em erro transitório e teto diário/mensal por tenant. Valores exatos devem ser calibrados com custo real e margem; o backend deve recusar antes do provedor quando a quota acabou.

Fallbacks: formulário estruturado sem IA, templates aprovados, encaminhamento ao profissional e último plano publicado somente para leitura. Nunca fabricar recomendação para preencher indisponibilidade.

---

## 10. WhatsApp, Telegram, Whisper, agenda, pagamentos, relatórios e notificações

### Ordem de implementação

1. **Inbox e adapters comuns:** normalizar inbound, `event_key`, consentimento, tenant e tracing.
2. **Telegram:** manter ativo, adicionar dedupe de update, fila e métricas de envio; preservar comandos existentes.
3. **WhatsApp:** fail-closed, raw body, Meta signature, janela de 24 h, templates aprovados, rate limit, DLQ e opt-out. Só ativar runtime com checklist verde.
4. **Mídia/Whisper:** autorizar download pelo provider, validar MIME/tamanho/duração, antivirus quando aplicável, transcrever em worker, apagar/expirar mídia, registrar quota e oferecer fallback textual. Full aluno até 30 s; TOP até 60 s; Starter/PRO sem Whisper.
5. **Notificações:** preferências por canal, quiet hours, fuso, consentimento, dedupe natural e retry por provider; lembrete de pagamento/aniversário não deve revelar informação sensível.
6. **Relatórios HTML:** renderizar snapshot server-side, sanitizar, versionar, controlar acesso, link expirável e fila; Full aluno e Growth/TOP profissional conforme matriz.
7. **Agenda TOP:** implementar Google Calendar via OAuth 2.0 no MVP, com compromissos, convites, confirmação, cancelamento, reagendamento, no-show, lembretes e relatório diário; sincronização bidirecional completa fica para evolução.
8. **Pagamentos profissionais:** definir merchant of record, split/fee, invoice, reembolso, chargeback, fiscalidade e reconciliação antes de ativar cobrança pela plataforma.

### Critérios de prontidão

- **Telegram:** 99% de updates aceitos sem duplicata em teste de replay; mensagens falhas em DLQ; bot continua funcional durante restart.
- **WhatsApp:** segredo ausente falha seguro; assinatura e challenge testados; evento duplicado tem uma resposta; janela/template respeitados; opt-out impede envio.
- **Whisper:** limite de duração e MIME aplicados server-side; sem áudio persistente além do TTL; custo por plano mensurado; transcrição não publica plano.
- **Agenda:** timezone, concorrência, idempotência e cancelamento testados; lembrete não duplica após retry.
- **Pagamentos:** sandbox com ciclo completo, 3DS quando necessário, falha, retry, refund, dispute e reconciliação; sem depender de redirect.
- **Relatórios:** dados do snapshot correspondem à versão; XSS e IDOR testados; consentimento revogado impede geração/compartilhamento.
- **Notificações:** preferências/consentimento/quiet hours observados; provider down não bloqueia request e gera retry controlado.

---

## 11. Brainstorming de diferenciais com impacto versus esforço

| Diferencial | Impacto | Esforço | Ordem | Guardrail de custo |
|---|---|---:|---|---|
| Central do dia com alunos sem check-in | Alto | Baixo | P0/P1 | consulta agregada e cache curto |
| Alertas de retenção por ausência/adherência | Alto | Médio | P1 | regras determinísticas, sem diagnóstico |
| Templates de dieta/treino versionados | Alto | Médio | P1 | reutilizar conteúdo aprovado; IA opcional |
| Cobrança, lembrete e recibo | Alto | Médio/alto | P1 | provider/event ledger e limites de envio |
| No-show e confirmação de agenda | Alto | Médio | P2 | notificações deduplicadas |
| Evolução com relatório narrativo revisável | Alto | Médio | P1 | modelo pequeno, cache e revisão |
| Biblioteca de alertas explicáveis | Médio/alto | Médio | P1 | sem linguagem clínica conclusiva |
| Multi-profissional por tenant | Alto | Alto | P2 | matriz de papel, RLS e auditoria desde o início |
| Agenda com recorrência e lista de espera | Médio/alto | Alto | P2 | limites e jobs por tenant |
| White-label futuro | Médio | Alto | Depois de 90 | tokens/asset por tenant sem fork |
| Sincronização bidirecional de calendário | Médio | Alto | Depois de 90 | OAuth, sync conflict e suporte |
| Marketplace de profissionais | Incerto | Muito alto | Não priorizar | risco regulatório, suporte e liquidez |

Aposta recomendada: adesão mensurável + cobrança simples + revisão IA segura. Evitar competir por “IA que faz tudo”; diferenciar pela confiança, rastreabilidade e redução de trabalho do profissional.

---

## 12. Segurança, operação, rollback e qualidade

### 12.0 Dados de saúde, LGPD e responsabilidade clínica

Peso, medidas, lesões, medicamentos, restrições alimentares e histórico físico são dados pessoais sensíveis de saúde. O tratamento exige consentimento e política claros, finalidade específica, minimização, transparência e base legal adequada para cada fluxo.

- Controle de acesso por função, tenant, ownership e consentimento ativo. O profissional só acessa o aluno enquanto houver vínculo e consentimento para a finalidade; acesso administrativo deve ser excepcional, mínimo e auditado.
- Criptografia em trânsito e em repouso; secrets e chaves fora do app e fora deste documento, usando Vault ou secret manager. Logs não podem conter dados sensíveis, tokens, conteúdo clínico completo ou payloads desnecessários.
- O titular deve ter mecanismos de exportação e exclusão da conta e dos dados conforme a política, sem impedir retenções legais obrigatórias. Toda solicitação deve ser autenticada, idempotente, auditada e executada com descarte seguro.
- Auditar acessos, exportações, consentimentos, alterações de dados, gerações, publicações, desconexões e exclusões. Definir prazo de retenção por finalidade e descarte, anonimização ou desidentificação ao final; a política legal de retenção de dados de saúde e agenda permanece pendente.
- Consentimento revogado ou vínculo encerrado bloqueia o acesso profissional e a geração clínica antes de qualquer chamada de IA. A UI não é controle de autorização; API, worker e repositório devem aplicar a mesma policy.
- Disclaimer obrigatório: IA não substitui médico, nutricionista, fisioterapeuta ou profissional de educação física; o usuário é responsável por seguir e revisar o conteúdo com profissional habilitado. Esse disclaimer não elimina obrigações legais, LGPD, segurança, guardrails determinísticos BLOCK/WARN ou revisão jurídica e clínica.



### 12.1 Gates antes de cada release

- `npm run typecheck`, testes unitários/integração e build de ambos os workspaces; comandos disponíveis em [`package.json`](../package.json:14).
- Testes de RLS com anon, authenticated, usuário de outro tenant e service role controlado.
- Testes de IDOR em aluno, relatório, invoice, prescrição e mídia.
- Testes de assinatura e replay de Stripe/WhatsApp/Telegram.
- Scan de dependências, segredo e imagem; revisão de mudanças de configuração.
- Smoke test web login -> alunos -> revisão -> financeiro -> logout.
- Smoke test bot check-in -> consulta -> limite -> erro recuperável.
- Evidência de backup/restore e migração reversível quando houver mudança futura.

### 12.2 Rollback

- Releases imutáveis com `release_id`, commit e configuração versionada.
- Feature flags desligam consumidores novos antes de rollback do web/API.
- Banco não é revertido destrutivamente; migrations futuras devem ser backward-compatible e ter plano de compensação.
- Eventos já persistidos ficam disponíveis para replay; não apagar inbox/DLQ durante rollback.
- Stripe mantém processamento idempotente; ao retornar versão anterior, ela deve ignorar campos novos sem duplicar efeitos.
- Incidente clínico: desligar geração imediatamente, bloquear publicação e manter consulta de planos publicados; preservar auditoria para investigação.
- Incidente de segurança: revogar/rotacionar segredo, bloquear webhook/canal, preservar evidência mínima e notificar responsáveis conforme plano LGPD.

### 12.3 SLOs iniciais a validar

- API síncrona p95 < 500 ms sem incluir IA/relatório.
- Resposta de webhook após persistência < 2 s em p95.
- 99% dos jobs não críticos concluídos em 5 min; idade máxima de fila com alerta em 2 min.
- 0 duplicatas de efeito financeiro/mensagem em replay automatizado.
- 0 publicação de geração BLOCK; 100% de publicações IA com reviewer.
- Error budget mensal e custo de IA por plano publicados antes de escalar marketing.

---

## 13. Decisões pendentes

### 13.1 Decisões já tomadas

- Modelo comercial dual: **Profissional traz o aluno** e **Aluno entra sozinho**, com responsabilidades e entitlements separados.
- Quotas base iniciais para Aluno Premium/Full: 30 minutos de Whisper, 8 treinos, 8 dietas e 100 interações mensais; para profissional: 300 minutos, 100 treinos, 100 dietas e 10 gerações por aluno ativo, com uso acumulado dos alunos vinculados.
- Stripe Standard permanece o desenho técnico inicial; a taxa Stripe fica embutida no preço final em BRL e não aparece como adicional no checkout.
- Trial de 7 dias, Stripe Standard, cupons de 5%, 10% e 15% e Agenda Google Calendar incluída no TOP permanecem preservados.
- Retenção básica da Agenda TOP: mínimo necessário, revogação e apagamento de token ao desconectar, exclusão em até 24 horas, temporários após 30 dias sem uso, logs limitados e botão explícito de desconexão e exclusão.
- Continuidade do Aluno PRO até o fim do ciclo pago pelo profissional, com oferta de migração e preservação de histórico conforme consentimento e retenção.

### 13.2 Únicos pontos ainda pendentes

1. **Desenho jurídico e fiscal definitivo e emissão de documentos em cada fluxo:** confirmar com contador e advogado se o Cadia é merchant of record ou intermediador, quem presta o serviço ao aluno, quem emite cada documento fiscal e quais obrigações de consumidor, tributo, chargeback, KYC e termos decorrem de cada escolha.
2. **Tarifas reais por meio de pagamento e produto:** confirmar custos de cartão à vista, parcelado, Pix e demais métodos, incluindo juros, operadora, impostos, chargeback e impacto na margem.
3. **Valores finais de quotas após 30 dias:** calibrar Starter, Growth e TOP com custo real, margem, consumo global, consumo por aluno e quota de interações; manter os valores acima como base inicial até a medição.
4. **Regras finais de crédito e reembolso:** definir proporcionalidade, inadimplência, cancelamento, perda do profissional, migração, múltiplos profissionais e upgrade Full.
5. **Política de retenção legal dos dados de saúde e agenda:** validar prazos de retenção, descarte, anonimização, auditoria, obrigações fiscais e efeitos de revogação ou exclusão.

Até essas cinco validações, aplicar defaults fail-closed, quotas sem rollover, reserva atômica e idempotente, soft limit em 80%, hard limit em 100%, preço total em BRL sem taxa Stripe separada e Agenda MVP com minimização e exclusão conforme esta seção.

## 14. Recomendação executiva após as decisões

A ordem executiva recomendada é deliberadamente sequencial:

1. **Fechar Stripe, contábil/jurídico e ledger:** validar Standard, merchant of record, contratos, notas fiscais, ISS/tributação, chargeback, KYC, emissão de documentos e tarifas por meio de pagamento. Implementar primeiro o ledger idempotente de preço total, desconto, valor pago, custo Stripe, fee Cadia, comissão de influenciador, refund, dispute e payout; não liberar repasse real sem reconciliação.
2. **Entitlements, quotas, trial e cupons:** consolidar Full/TOP no trial de 7 dias, orçamento de trial, quotas sem rollover, reserva atômica, soft/hard limit, PRO sem IA/Whisper e cupons auditáveis de 5/10/15%. Toda decisão deve ser server-side e medida por custo.
3. **Agenda e canais:** entregar Agenda TOP MVP com OAuth Google Calendar, convites, lembretes, confirmação, cancelamento, reagendamento, no-show e relatório diário; depois estabilizar Telegram e fazer rollout de WhatsApp por coorte, sempre com consentimento, opt-out, LGPD, fila e idempotência.
4. **Escala Moinhos:** somente após custos, ledger, entitlements e canais confiáveis, testar progressivamente a oportunidade de aproximadamente **14.000 alunos cadastrados**, sem presumir simultaneidade. Medir picos de onboarding, check-in, convites, mensagens, Whisper, IA, relatórios, webhooks, filas, banco e custo; usar coortes, backpressure, rate limits, observabilidade e kill switch.

Microserviços não são a prioridade: manter monólito modular, workers idempotentes e contratos explícitos. Qualquer implementação de pagamentos, RLS, LGPD, agenda, segurança ou lógica clínica exige revisão rigorosa de desenvolvedor sênior, contador/advogado quando aplicável e revisão clínica antes de produção.

## 15. Primeiras decisões executáveis

1. Registrar as cinco pendências externas da seção 13 e manter Stripe em sandbox até aprovação.
2. Definir catálogo versionado e ledger, com cálculo de comissão sobre valor efetivamente pago após desconto e custo Stripe absorvido no preço.
3. Publicar a policy server-side de entitlements e a matriz de quotas; implementar reserva, confirmação, expiração e replay idempotentes.
4. Liberar trial de 7 dias sem cartão com avisos, conversão explícita, sinais antiabuso e teto separado de quota.
5. Liberar cupons apenas com atribuição, auditoria, reversão proporcional e teste de margem; rejeitar stack.
6. Implementar Agenda TOP MVP e relatório diário com opt-out antes de sincronização bidirecional.
7. Fazer rollout de canais e só então executar teste de carga e coortes para Moinhos 14.000.

**Conclusão:** a estratégia é evoluir a base existente para uma plataforma segura e mensurável, não reescrever o produto. O maior retorno nos primeiros 90 dias vem de confiabilidade de eventos, entitlements verdadeiros, web profissional orientada à operação, guardrails clínicos testáveis e monetização sem ambiguidade.

## 16. Dependências e advisories registrados

Verificação executada em 2026-08-01 com npm audit --omit=dev --json, sem instalar, atualizar ou alterar lockfile:

- O grafo de produção reportou severidade **high** em fast-uri (GHSA-q3j6-qgpj-74h6, path traversal por segmentos dot percent-encoded), alcançando os compiladores JSON do Fastify.
- O relatório também marcou @fastify/ajv-compiler, @fastify/fast-json-stringify-compiler e fast-json-stringify como afetados; o caminho automático indicado para parte do grafo é Fastify 5.11.0, um major upgrade incompatível com a dependência direta atual fastify@^4.28.1.
- Nenhum upgrade automático foi aplicado e nenhuma dependência nova foi adicionada.

Plano: manter Fastify 4.x neste bloqueio funcional, abrir uma tarefa de compatibilidade para Fastify 5.x/ajv/serialização, atualizar o lockfile apenas após testes de rotas, schemas, webhooks e performance, e repetir o audit antes do release. Enquanto isso, revisão de segurança deve tratar URLs/rotas como entrada não confiável e manter o backend sem exposição de corpos de erro.

Este registro não substitui revisão de segurança, atualização de dependências ou validação por desenvolvedor sênior.
