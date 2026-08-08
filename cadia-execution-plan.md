# cadia-execution-plan.md — Plano de execução do reposicionamento B2C + evolução de stack

> Consolida `/home/deploy/cadia-refactor.md` (pivô de produto B2C),
> `/home/deploy/stack.md` (evolução técnica), `/home/deploy/cache.md`
> (estratégia de modelos de IA e cache) e o dump real do banco
> (`/home/deploy/fitapp-db-dump-20260806T165812Z.compact.md`, tratado
> como fonte de verdade do schema atual, sem revalidação no Supabase) em
> um roadmap único por sprints.
>
> **Premissas que mudam o plano inteiro**: (1) o Cadia ainda não foi para
> o ar — Stripe em modo de teste, sem usuários/receita reais, então o
> fluxo profissional pode ser removido diretamente, schema incluído, sem
> plano de migração de receita; (2) o schema de banco existente é **muito
> mais maduro do que os documentos de arquitetura assumiam** — engine de
> quotas/reservas idempotente e webhook dedup já existem como funções
> SQL reais, só desenhados para um produto B2B2C que não existe mais.
> Isso muda o plano de "construir do zero" para "simplificar e
> redirecionar".

---

## 0. Veredito do arquiteto

**O pivô de produto está correto.** O padrão "gera dieta uma vez →
cancela no mês seguinte" é a causa de morte mais comum em produtos de
nutrição/fitness B2C. Os três caminhos de entrada (importar / definir
metas / ponto de partida assistido) são uma boa segmentação. Aprovo a
direção.

**A descoberta mais importante desta rodada**: o schema de banco real
(65 tabelas, ~40 funções SQL) já implementa, em produção de teste, boa
parte do que `stack.md` propunha construir do zero — reserva/confirmação
idempotente de cota de IA (`billing_usage_reservations` +
`billing_reserve_usage_v2`/`billing_confirm_usage`/`billing_release_usage`),
dedup de webhook (`webhook_receipts` + `claim_webhook_delivery`), e
registro de custo por chamada de IA (`ai_generations` com
`cost_usd_micros`, tokens, latência, modelo, fallback). **O trabalho
real não é "criar inbox/outbox e idempotência" — é simplificar esse
motor, que hoje está 100% desenhado em torno de `coach_id`, para o
produto B2C, e estender as poucas peças que realmente faltam** (eventos
de domínio genéricos, agregações diárias/semanais, barreiras
estruturadas). Isso muda a Fase 1 inteira — ver seção 2.

**Três correções que este documento traz em relação à versão anterior:**

1. **Custo de Whisper estava superestimado em ~5-10x.** O preço real do
   Whisper Large V3 Turbo é **US$0,111 por hora de áudio**, não por
   chamada. Uma nota de voz típica (30s) custa ≈R$0,005, não os
   ≈R$0,05-0,06 usados antes (que vinham do teto de segurança
   `maximumCostUsd`, não do custo real). Corrigido na seção 3.
2. **Foto de refeição sem análise de IA não tem serventia.** A versão
   anterior deste plano propunha um "modo confirmação sem IA" para
   baratear o plano intermediário — está errado: a foto existe para
   validar macros; sem isso o usuário não tem motivo para tirá-la. A
   foto é processada e **descartada**; só o resultado estruturado fica.
   A diferenciação entre planos passa a ser cadência/teto mensal, não
   presença de IA. Corrigido nas seções 2.6 e 3.2.
3. **O uso realista é muito menor que o teto de marketing**: o padrão
   esperado é 2-3 refeições registradas por dia (não 8), com uso "cheio"
   provavelmente abaixo de 8% da base mesmo no plano Plus; adesão a
   avaliação corporal frequente tende a ficar abaixo de 20%, já que a
   maioria mede o próprio shape mensalmente. Isso muda a margem
   calculada na seção 3.4 para melhor do que um cálculo ingênuo "todo
   mundo usa o teto todo mês" sugeriria.

---

## 1. Estado real validado (código vs. os documentos)

| Item | O que os documentos assumiam | O que o código/schema mostra |
|---|---|---|
| Server/worker | `stack.md` afirma que já são processos separados | **Confirmado**: `worker.ts` consome filas BullMQ; `docker-compose.yml` tem serviços distintos |
| Drizzle vs Supabase-js | Precisa separar fronteiras | Drizzle em uso em 4 repos, **misturado** com `supabase-js` nos mesmos arquivos |
| DLQ | Precisa de política | Infra existe, **não conectada** — `worker.ts` só incrementa métrica no `failed` |
| Idempotência de operação | `stack.md` propõe criar `operation_executions` do zero | **Já existe, mais madura que o proposto**: `operation_records`/`student_operation_records` (idempotência por hash de request) + `billing_usage_reservations`/`billing_usage_confirmations` (reserva→confirmação de cota, com reconciliação de provider) |
| Inbox/dedup de webhook | `stack.md` propõe criar `message_inbox` do zero | **Já existe**: `webhook_receipts` (provider, external_event_id, payload_hash, status) + função `claim_webhook_delivery` |
| Registro de custo de IA | `stack.md` propõe `AiOperation` do zero | **Já existe, quase idêntico ao proposto**: `ai_generations` (model, provider, prompt/completion_tokens, `cost_usd_micros`, latency_ms, operation_id, prompt_version, guardrail_version, fallback_used) + `ai_generation_events` (log de decisão: requested/generated/edited/approved/rejected/published/fallback) |
| Engine de cota/entitlement | `cadia-refactor.md` propõe `Entitlements`/`UsageReservation` do zero | **Já existe como motor genérico**: `billing_quota_definitions` (unit: minute/workout/diet/interaction/generation/assessment/photo/opinion) + `billing_plan_quotas` (limite por plano, com `soft_limit_percent` já pronto para alerta antes do teto) |
| Modelo de refeição por foto | `cadia-refactor.md` propõe `MealAnalysis` com incerteza explícita | **Já existe quase igual**: `meal_photos` tem `estimated_*_lo/hi` (faixas, não valor exato), `uncertainty_reasons`, `confidence` via `review_status` |
| Fluxo profissional | — | **Extenso e ativo no schema**: `coaches`, `coach_channels`, `billing_connected_accounts`, `billing_pro_links`, `agenda_events/reminders`, `sync_changes/sync_entity_versions`, e colunas `coach_id` espalhadas em ~15 tabelas. Tudo em modo de teste, sem dado real — ver seção 2 |
| `router.ts` | "Grande demais" | Confirmado: 2625 linhas, 7-8 domínios misturados |

---

## 2. Reestruturação do banco de dados (schema real)

> Base: leitura direta do dump (`fitapp-db-dump-20260806T165812Z.compact.md`,
> tratado como fonte de verdade, sem revalidação no Supabase). 65 tabelas,
> ~40 funções SQL. O schema foi claramente desenhado por alguém que
> pensou em idempotência e auditoria a sério — o problema não é
> qualidade, é que **tudo foi modelado em torno de `coach_id`** para um
> produto que deixou de existir.

### 2.1 Tabelas a remover diretamente (sem dado real, sem cronograma de proteção)

`coaches`, `coach_channels`, `coach_notification_preferences`,
`coach_conversation_reads`, `billing_connected_accounts`,
`billing_pro_links`, `agenda_events`, `agenda_reminders`,
`sync_changes`, `sync_entity_versions`.

Justificativa: são exclusivamente do fluxo profissional (agenda de
coach, sincronização do app do coach, conta conectada Stripe, vínculo
coach-aluno). Sem dado real em produção, remover é mais barato do que
manter — se o modelo B2B2C voltar a fazer sentido no futuro, reconstruir
sobre o novo domínio (`ActiveStrategy`, eventos) é mais simples do que
carregar 10 tabelas mortas por meses. ~~`invite_codes` fica **sob revisão**~~ →
**Revisão concluída 07/2026**: o produto removeu os convites (fim do modelo
aluno × professor — ver `docs/operacional/PLANO_ACAO_BOT_2026-08.md`). Decisão:
manter `invite_codes` **congelada** no banco (sem DROP nesta fase, migrações
intactas) e seguir com as remoções acima; a exclusão física da tabela fica
para uma limpeza futura agendada, com backup + double confirm.

### 2.2 Colunas `coach_id` a remover (tabelas que sobrevivem)

| Tabela | Ação |
|---|---|
| `students` | Remover `coach_id` e a constraint `students_profile_coach_consistency`; remover valor `'coached'` do enum `student_profile` |
| `billing_usage_periods`, `billing_entitlements`, `billing_orders`, `billing_coupon_redemptions`, `billing_trials`, `subscriptions`, `payments`, `mobile_device_tokens`, `push_delivery_events` | Remover `coach_id` e simplificar a constraint `..._one_owner` (deixa de ser XOR coach/student, vira `student_id NOT NULL`) |
| `report_snapshots` | Hoje `coach_id` é **obrigatório** e `student_id` opcional — inverter: `student_id NOT NULL`, remover `coach_id` |
| `meal_photos`, `body_assessments`, `second_opinions` | Remover `coach_id` |
| `plans` | Remover `created_by_coach_id`, `approved_by_coach_id`, `approved_at`, `review_diff` — o fluxo de aprovação por coach não existe mais; `ai_review_status = 'auto_released'` já cobre liberação automática para autoatendimento |
| `ai_generations` | Remover `coach_id`, `reviewed_by_coach_id`, `reviewed_at` |
| `operation_records` | Tabela inteira é escopada por `coach_id` NOT NULL — avaliar remoção completa; idempotência de aluno já vive em `student_operation_records` (escopada por `auth_user_id`), que cobre o caso B2C sozinha |

### 2.3 Enums a revisar

- `student_profile` (`basic`, `ai`, `coached`) → **`subscription_tier`**
  (`free`, `essential`, `plus`), alinhado a `cadia-refactor.md` §13.
  `products.grants_profile` acompanha a troca.
- `billing_audience` (`student`, `professional`) → remover `professional`;
  simplifica também a constraint `billing_plans_audience_code` (que hoje
  exige prefixo `student_`/`professional_` no código do plano).
- `billing_quota_scope` (`owner`, `active_student`) → remover `owner`
  (cota por coach/conta, modelo de assento B2B) — só resta a cota por
  usuário individual.
- `plan_kind` (`diet`, `workout`) → **adicionar `habits`**, para cobrir
  o terceiro tipo de estratégia que `cadia-refactor.md` §5 descreve
  (`ActiveStrategy.kind: nutrition | training | habits`).

### 2.4 Tabelas novas necessárias (as únicas peças genuinamente ausentes)

- **`adherence_events`**: `student_id, reference_date, area, result,
  barrier, severity, note, source` — o `AdherenceEvent` de
  `cadia-refactor.md` §8. Não existe hoje; `student_nutrition_adherence`
  e `checkins` cobrem parte do dado, mas não o registro estruturado de
  barreira por área.
- **`domain_events`** (genérico, fora do escopo de IA): mesma forma que
  `ai_generation_events` já usa e prova em produção
  (`actor_kind, event_type, metadata jsonb, operation_id, created_at`) —
  reaproveitar o padrão, não inventar um novo. Cobre
  `checkin.completed`, `strategy.activated`, `weight.recorded`,
  `weekly_review.due` etc. de `stack.md` §9.
- **`student_daily_metrics`, `student_weekly_metrics`**: agregações
  idempotentes (`stack.md` §10), base do loop semanal (Fase 5).

### 2.5 Colunas novas em tabelas existentes

- `plans`: adicionar `source` (`user_defined | imported_professional |
  imported_other | cadia_assisted`) — o `StrategySource` de
  `cadia-refactor.md` §5/§13. `plans` já tem `version`, `content jsonb`,
  `ai_original_content`, `review_diff` — está estruturalmente pronto
  para virar `ActiveStrategy`, só falta esse campo e o valor `habits`
  em `plan_kind` (seção 2.3).
- `ai_generations`: adicionar `image_count`, `audio_seconds` — fecha a
  paridade com o `AiUsageRecord` de `cache.md`/`stack.md` §16.
- `students`: adicionar `tier` (denormalizado de `billing_entitlements`
  ativo, sincronizado por trigger/job) — leitura rápida no bot sem
  join a cada mensagem; a fonte de verdade continua sendo
  `billing_entitlements`.

### 2.6 Quotas novas — a estrutura de fotos usa o motor que já existe

`billing_quota_definitions.unit` já aceita `photo`, `minute`,
`assessment`, `generation`, `interaction`, `opinion` — **nenhuma
alteração de schema é necessária para o motor de cota em si**, só
popular `billing_quota_definitions` e `billing_plan_quotas` com as
chaves novas (ver seção 3.2 para os limites recomendados por plano —
**correção importante**: toda foto de refeição passa por análise de IA
de verdade, não existe modo "registro sem IA" — ver 3.2 para o porquê):

- `meal_photo_analysis` (unit `photo`) — uma chave única, limite
  diferente por plano (Gratuito/Essencial/Plus). Toda foto registrada
  gera macros; sem isso a foto não serve para nada, então não faz
  sentido ter uma variante "sem IA".
- `body_assessment` (unit `assessment`) — limite por plano com cadência
  diferente (Gratuito: 1 vez; Essencial: a cada 15 dias; Plus: semanal
  — ver 3.2).
- `audio_transcription` (unit `minute`).
- `plan_generation` / `plan_import` (unit `generation`).
- `conversational_macro_advisor` (nova linha em `billing_capabilities`,
  não em quota — é liga/desliga por plano, não um contador. Ver seção 4
  e Fase 4) — a "conversa livre" sobre trocar refeição/comer um doce e
  ver o saldo do dia, reservada ao Plus (seção 3.2 explica o motivo de
  produto, não só de custo).

**Política de retenção de foto de refeição**: a imagem em si é
processada e **descartada** depois da análise — só o resultado
estruturado (`estimated_*_lo/hi`, `detected_items`, `summary`) fica
persistido em `meal_photos`. Isso é diferente de
`student_progress_photos`/`body_assessments`, que são guardadas de
propósito para comparação visual ao longo do tempo — **não aplicar a
mesma política de descarte aí**. A distinção evita custo de storage
desnecessário exatamente onde a foto não tem valor depois do primeiro
uso, sem tocar no que o produto precisa manter.

---

## 3. Mapa de viabilidade do negócio (custos, margem e cenários de pico)

> Segunda correção desta rodada: **foto de refeição sem análise de IA
> não serve para nada** — ela existe para validar macros e alimentar o
> registro do dia; sem isso não há motivo para o usuário tirar a foto.
> O modelo "modo confirmação sem IA" da versão anterior deste documento
> estava errado e foi removido. A diferenciação entre planos passa a
> ser **quantidade/cadência**, não presença de IA. Também incorpora
> dados reais de uso esperado (2-3 refeições/dia é o padrão típico,
> não 8; adesão a avaliação corporal frequente tende a ficar abaixo de
> 20%) em vez de assumir que todo mundo usa o teto do plano.

### 3.1 Custo variável de IA por unidade

| Componente | Cálculo | Custo unitário |
|---|---|---|
| Texto (tier econômico, DeepSeek V4 Flash) | `cache.md`: 1.500 tok entrada + 250 tok saída/chamada | ≈R$0,0009-0,0018/chamada |
| Texto (tier qualidade, GPT-5.6 Luna) | idem | ≈R$0,0033-0,006/chamada |
| Foto de refeição (GPT-5.6 Luna) | teto `maximumCostUsd: 0,02`/chamada ≈R$0,11; custo real típico estimado em 40-60% do teto | **≈R$0,055/foto no cenário realista** (usado nas tabelas abaixo), **≈R$0,11/foto no teto** (usado nos cenários de pico) — validar a proporção real no conjunto de avaliação (Fase 1, Sprint 7) |
| Avaliação corporal (4 fotos) | estimativa própria, 2-3× uma foto simples — **não está em `cache.md`, validar** | ≈R$0,30/avaliação (realista), ≈R$0,35 (teto) |
| Áudio (Whisper Large V3 Turbo, Groq) | **US$0,111/hora = US$0,00185/min** | **≈R$0,0102/minuto** |
| PDF/relatório | determinístico, sem IA | ≈R$0 |

Câmbio de referência: R$5,50/US$1.

### 3.2 Estrutura de fotos por plano — cadência real, não o teto

**Foto de refeição**: toda foto passa por análise de IA (macros +
faixa de calorias) — é o que dá utilidade ao registro. A diferenciação
entre planos é a **cota mensal**, não o modo de processamento.

Premissa de uso corrigida (baseada em padrão observado em apps
similares, não em suposição): dificilmente alguém faz ou registra 8
refeições por dia — existe uma diferença real entre "fotografar para
postar" e "fotografar para registrar macro", que é um hábito mais
custoso de manter. O padrão esperado é **2-3 refeições registradas por
dia** para a maioria dos usuários engajados, com **uso "cheio" (perto
do teto de 8/dia) provavelmente abaixo de 8% da base**, mesmo entre
assinantes do plano Plus.

| Plano | Teto mensal (marketing) | Uso realista esperado | Distribuição assumida |
|---|---|---|---|
| Gratuito | 3 (gostinho, limite rígido) | 3 | 100% usa o teto (volume baixo, não importa) |
| Essencial | ~90 (3/dia, "refeições principais") | **~70/mês** | maioria não bate o teto todo dia |
| Plus | até 240 (8/dia, marketing) | **~83/mês em média ponderada** | 92% dos usuários ≈75/mês (2,5/dia); 8% "power users" ≈180/mês |

**Avaliação corporal**: cadência nominal proposta — Gratuito 1 vez
(não recorrente, é o "gostinho"); Essencial 1x a cada 15 dias (~2/mês);
Plus 1x por semana (~4,3/mês). Adesão esperada abaixo de 20% nessa
cadência — a maioria das pessoas mede o próprio shape mensalmente,
independente do que o plano permite. Uso realista ponderado (20% no
teto + 80% em cadência mensal ou menor): Essencial ≈1,2/mês, Plus
≈1,7/mês.

**Onde ainda existe risco de cauda**: um usuário Plus que realmente
bata 8 fotos analisadas por dia todos os dias (240/mês) e avaliação
semanal — ver cenário de pico na seção 3.5. O **mecanismo de
proteção** continua sendo o de sempre: `billing_plan_quotas.soft_limit_percent`
(já existe no schema, hoje sem uso real) dispara alerta a 80% de um
teto de análises completas por mês (proponho 150 para o Plus); acima
disso, a foto continua sendo aceita e o registro do dia continua
funcionando (nunca bloquear o ato de registrar), mas a resposta passa a
usar o modelo econômico em vez do modelo de qualidade — reduz custo sem
tirar a funcionalidade.

### 3.3 Custos fixos de infraestrutura (estimativa — validar com cotação real)

| Item | Estimativa mensal |
|---|---|
| VPS (server + worker + Redis) | R$300-600 |
| Supabase (Postgres + Storage + Auth, plano Pro) | R$550-700 |
| Domínio + SSL | ≈R$5 |
| Observabilidade (self-hosted no início) | R$0 |
| **Total** | **R$855-1.305/mês** |

WhatsApp Cloud API: R$0 de custo direto de mensageria enquanto operar
só dentro da janela de 24h (templates fora de escopo da Fase 1 de
infra). Stripe: ≈4,35% + R$0,39/transação.

### 3.4 Unit economics por plano (cenário realista, não teto)

| | Gratuito | Essencial (R$19,90) | Plus (R$34,90 médio) |
|---|---|---|---|
| Texto | ~20 chamadas | ~100 chamadas | ~150 chamadas + ~20-30 do consultor de macros conversacional |
| Fotos de refeição | 3 × R$0,055 = R$0,17 | ~70 × R$0,055 = **R$3,85** | ~83 × R$0,055 = **R$4,59** |
| Avaliação corporal | 1 vez, não recorrente | ~1,2/mês × R$0,30 = R$0,36 | ~1,7/mês × R$0,30 = R$0,50 |
| Áudio | 0 | 5 min × R$0,0102 = R$0,05 | 15 min × R$0,0102 = R$0,15 |
| Texto (custo) | R$0,02-0,05 | R$0,20-0,50 | R$0,33-0,75 |
| **Custo IA total** | **≈R$0,20-0,25/mês** | **≈R$4,46-4,76** | **≈R$5,57-6,00** |
| Taxa Stripe | — | R$1,26 | R$1,91 |
| **Custo variável total** | R$0,20-0,25 (funil, sem receita) | **R$5,72-6,02** | **R$7,48-7,91** |
| **Margem bruta** | — | **R$13,88-14,18 (~70-71%)** | **R$26,99-27,42 (~77-79%)** |

**Leitura**: com a correção de que toda foto de refeição precisa de IA,
o Essencial deixa de ter margem de ~92% (estimativa anterior, errada) e
passa para ~70-71% — ainda saudável, mas o custo de fotos é o item
dominante do plano. O achado mais interessante é que, no cenário
realista (não no teto), **o Plus tem margem melhor que o Essencial**
(~78% vs ~71%): o preço mais alto compensa folgadamente o uso
moderadamente maior, porque a maioria dos assinantes Plus não chega
perto do teto de 8 fotos/dia. Isso valida a estrutura de planos
proposta — desde que o mecanismo de proteção de cauda (seção 3.2) exista
para os ~8% que realmente usam bastante.

### 3.5 Cenários de pico

1. **Plus no teto literal de 8 fotos analisadas/dia todos os dias do
   mês (240) + avaliação semanal (4,3) sem soft-cap**: custo de IA
   ≈R$28,82 (fotos ao teto R$26,40 + avaliação R$1,52 + texto/áudio
   R$0,90) contra Stripe R$1,91 → custo variável total ≈R$30,73, margem
   cai para **≈R$4,17 (~12%)** — não é negativa, mas é fina demais para
   cobrir qualquer fração de custo fixo ou suporte. É exatamente o
   perfil (~8% da base) que o soft-cap da seção 3.2 protege — sem ele,
   esse grupo específico opera quase no zero a zero.
2. **Pico de crescimento**: pool Postgres fixo em `max: 20` — mitigado
   pelo orçamento de conexões por processo já no plano (Fase 1).
3. **Instabilidade de provedor de IA**: mitigado pelos `fallbacks`
   explícitos do `ModelRoute` (`cache.md`).
4. **Retry duplicando custo de foto/áudio**: mitigado pelo cache por
   hash de mídia (`cache.md` §4.1, Fase 1 Sprint 7).

### 3.6 Ponto de equilíbrio

Usando a margem do Essencial (~R$14,03 médio, cenário realista):

```
R$855 / R$14,03 ≈ 61 assinantes Essencial
R$1.305 / R$14,03 ≈ 93 assinantes Essencial
```

**Entre ~61 e ~93 assinantes pagantes cobrem a infraestrutura fixa
inicial** — ainda um número baixo e alcançável.

### 3.7 Gate de lançamento comercial

Antes de qualquer preço público: conjunto de avaliação de 200-500 casos
aprovado (`cache.md`), incluindo amostra real de custo de foto (para
confirmar ou corrigir a proporção de 50% do teto usada na seção 3.1);
entitlements aplicados no código (seção 5, Sprint 11); mecanismo de
soft-cap de fotos do Plus implementado e testado; `ai_generations`
observada por 1 sprint com uso interno antes do preço público; cotações
reais de infra substituindo a seção 3.3.

---

## 4. Ferramentas determinísticas para a IA chamar (scripts vs. tools)

Resposta direta à pergunta de otimizar caminhos com scripts: **não
introduzir Python** — adicionaria um segundo runtime, nova imagem
Docker, processo extra e complexidade de deploy sem ganho real, já que
Node/TypeScript cobre bem cálculo numérico e regras determinísticas
(exatamente o que já existe em `domain/nutrition.ts`,
`domain/body-composition.ts`, `domain/skinfolds.ts`,
`domain/progress.ts`). Isso pesaria no ambiente sem necessidade.

**O que vale a pena fazer**: formalizar esses módulos (e um novo, ver
abaixo) como **tools de function-calling** expostos ao `AiGateway`
(Fase 1, Sprint 6), em vez de a LLM tentar calcular ou lembrar números
dentro do próprio prompt. A LLM decide *quando* chamar a ferramenta e
narra o resultado; o número em si nunca passa pelo "raciocínio" do
modelo. Isso encurta o caminho de duas formas: menos tokens no prompt
(não precisa carregar a tabela de dados inteira como contexto) e menos
erro (matemática não sai de dentro de uma LLM).

**Ferramenta nova recomendada**: consulta a uma tabela de composição de
alimentos (TACO — Tabela Brasileira de Composição de Alimentos, ou
equivalente) como módulo TS determinístico. Hoje a estimativa de
calorias/macros da foto de refeição depende inteiramente do palpite
visual do modelo de IA. Com uma ferramenta de lookup, o fluxo vira:
IA identifica os alimentos prováveis (o que ela faz bem) → tool
determinístico busca a composição nutricional real na tabela → IA só
narra o resultado com a incerteza de porção (que ela não consegue medir
por foto, e não devia fingir que consegue). Isso ancora
`MealAnalysis.estimatedCalories`/`estimatedMacros` em dado real em vez
de estimativa pura de visão computacional — melhora custo (menos
tokens de saída) e principalmente qualidade/confiança, que é a métrica
que mais importa em produto de saúde. Entra como tarefa do Sprint 7
(Fase 1) e é reaproveitado pela Fase 4 (análise de refeição) e Fase 6
(importação de plano, para validar quantidades declaradas).

**Segunda ferramenta nova, para a "liberdade de conversar com o app"**:
um tool determinístico de **saldo de macros do dia**
(`getDailyMacroBudget(studentId, referenceDate, hypotheticalItem?)`).
Recebe as metas da estratégia ativa (`plans.target_kcal`/
`target_protein_g`/`target_carbs_g`/`target_fat_g`, já existem), soma o
que já foi registrado no dia (refeições analisadas + entradas
manuais), e — se receber um item hipotético — devolve o saldo
resultante usando o mesmo lookup de composição de alimentos citado
acima. É exatamente o motor por trás de perguntas como "hoje quero
comer um doce, o que posso comer?", "e se eu trocar a janta por
pizza?" ou "comi pizza, como ficou meu dia?": a LLM interpreta o pedido
em linguagem natural (identifica o alimento, a quantidade, se é adição
ou substituição), chama o tool, e só narra o resultado de forma não
punitiva — nunca calcula o saldo "de cabeça". Custo marginal baixo
(chamada de texto no tier econômico, sem visão), então não muda
materialmente o mapa de custo da seção 3, mas é um diferencial de
produto real. **Reservar ao plano Plus como capability**
(`conversational_macro_advisor` em `billing_capabilities`, seção 2.6) —
faz sentido de produto (o plano melhor tem mais liberdade de "falar"
com o app; os planos abaixo ficam com o check-in mais estruturado e
guiado) e de custo (concentra o uso mais aberto/imprevisível de texto
no plano com maior margem de sobra, seção 3.4). Entra como tarefa da
Fase 4 (loop diário).

---

## 5. Decisões de negócio a travar antes do Sprint 0

1. Aprovar `weeklyActiveAdherent` como métrica principal.
2. Aprovar os critérios mínimos de qualidade de IA da seção 3.7.
3. Aprovar os limites de uso por plano da seção 3.4 — e especificamente
   o mecanismo de soft-cap da seção 3.2, que é o que protege a margem
   do Plus.
4. Aprovar a remoção direta das tabelas/colunas da seção 2.1/2.2 — é
   destrutivo (`DROP TABLE`/`DROP COLUMN`), mas seguro por não haver
   dado real; confirmar antes de rodar a migration porque não há
   volta fácil depois de aplicada.

---

## 6. Princípios de execução

- **Strangler pattern por qualidade de entrega**, não por proteção de
  usuários em produção (não há usuários em produção ainda).
- **Determinismo primeiro, IA depois** (`cache.md` §3): aderência,
  streaks, variação de peso, composição corporal, PDF/gráficos,
  regras de entitlement e **confirmação de foto do plano Essencial**
  nunca chamam IA.
- **Reaproveitar antes de construir**: toda vez que este plano pedir
  "idempotência", "dedup" ou "registro de custo de IA", a resposta
  default é usar `operation_records`/`billing_usage_reservations`/
  `webhook_receipts`/`ai_generations` já existentes, simplificados —
  não criar uma tabela paralela.
- **Uma tabela = um repositório oficial** (Drizzle ou Supabase SDK, sem
  mistura).
- **IA como tool-caller de módulos determinísticos**, nunca como
  calculadora (seção 4).
- **Nada de admin genérico**: toda ação administrativa nasce com
  endpoint específico e auditoria.

---

## 7. Roadmap por fases e sprints

> Sprints de 2 semanas, equipe pequena (2-4 devs).

### Fase 0 — Correções imediatas (1 sprint)

1. Corrigir fallback silencioso Evolution↔Meta (`messaging/whatsapp.ts:328-334`).
2. Ligar o DLQ real no handler `failed` de `worker.ts`.
3. Atualizar `engines` do `package.json` raiz para `>=22 <25`.
4. Aprovar as 4 decisões da seção 5.

---

### Fase 1 — Fundação técnica e reestruturação do banco (10 sprints)

**Sprint 1 — Fastify 5.** Upgrade + Zod como fonte de verdade para
schemas HTTP. Sem mudança de comportamento.

**Sprint 2 — Remover fluxo profissional (schema + código) e dividir `router.ts`.**
- Migration removendo as tabelas da seção 2.1 e as colunas `coach_id`
  da seção 2.2.
- Simplificar `student_profile` (remover `'coached'`).
- Extrair `router.ts` em `routes/student-router.ts` +
  `application/{onboarding,daily-checkin,meal-tracking,strategy}/` —
  **sem** criar `legacy-coach-router.ts`: o código de coach é removido
  direto, não isolado (não há receita a proteger).
- Critério de aceite: nenhuma tabela/coluna de coach sobrevive fora de
  uma migration antiga no histórico; `router.ts` original para de
  crescer.

**Sprint 3 — Modelar tiers e quotas do novo produto.**
- Enum `subscription_tier` (`free|essential|plus`) substituindo
  `student_profile`; `students.tier` denormalizado.
- Popular `billing_quota_definitions`/`billing_plan_quotas` com as
  chaves da seção 2.6 e os tetos mensais da seção 3.2 (fotos de
  refeição e avaliação corporal, por plano).
- `billing_plan_capabilities`/`billing_capabilities`: novas linhas para
  os 3 tiers, incluindo `conversational_macro_advisor` (Plus only).
- `ai_generations`: adicionar `image_count`, `audio_seconds`.
- Implementar o mecanismo de soft-cap (seção 3.2) usando
  `soft_limit_percent`: acima do teto de análises completas do mês, a
  foto do Plus continua sendo aceita e analisada, só passa a usar o
  modelo econômico em vez do de qualidade.
- Critério de aceite: os 3 planos da seção 3.4 têm quota real aplicável
  via `billing_reserve_usage_v2`, não só documentada.

**Sprint 4 — Novas tabelas de domínio.**
- `adherence_events`, `domain_events` (genérico, no molde de
  `ai_generation_events`), `student_daily_metrics`,
  `student_weekly_metrics`.
- `plans`: adicionar `source`; `plan_kind`: adicionar `'habits'`
  (vira efetivamente `ActiveStrategy`).
- Critério de aceite: `checkin.completed` e `strategy.activated` gravam
  em `domain_events` ponta a ponta em teste.

**Sprint 5 — Terminar a migração Drizzle nos repos mistos.**
Os 4 arquivos que hoje misturam `supabase-js` + Drizzle
(`students.ts`, `tracking.ts`, `conversation.ts`, `plans.ts`) terminam
de migrar. `supabase-js` só para Storage/Auth.

**Sprint 6 — AI Gateway formal + roteamento por tier (`cache.md`).**
- `AiGateway` (`generateStructured`, `analyzeImage`, `transcribe`)
  envolvendo `ai/client.ts`/`whisper/adapter.ts`.
- `ModelRoute` por feature: DeepSeek V4 Flash (texto), GPT-5.6 Luna
  (visão/crítico), gratuito só em background não crítico.
- Toda chamada grava em `ai_generations` (já existe, só formalizar o
  caminho único de escrita).

**Sprint 7 — Cache de IA + ferramentas determinísticas.**
- Cache por hash de mídia, `UserAiContext` estruturado, prompt caching
  do provedor, cache de resultado determinístico (`cache.md` §4).
- Tool de consulta a tabela de composição de alimentos (seção 4).
- Módulos determinísticos existentes formalizados como tools do
  `AiGateway`.
- Conjunto de avaliação de 200-500 casos rodado (`cache.md`) — decide o
  tier padrão real por feature e valida os custos estimados na seção 3.

**Sprint 8 — Unificar HTTP client + filas de saída com rate-limit.**
`HttpClient` sobre `fetch`/`undici`; configurar limiter real da fila
`outbound-telegram` existente; criar `outbound-whatsapp` equivalente.

**Sprint 9 — Admin API mínima.**
Plugin `/internal/admin`, RBAC inicial, `admin_audit_log`, endpoints de
overview/usuário/filas.

**Sprint 10 — Observabilidade: correlationId + tracing.**
Propagação ponta a ponta, logs estruturados, OpenTelemetry sobre
Pino/Prometheus.

> Fase interna 1 do Cadia Operations sai pronta como consequência dos
> Sprints 3, 4, 6, 7 e 10.

---

### Fase 2 — Entitlements aplicados + safety mode (2 sprints)

**Sprint 11.** `Entitlements` no código consumindo as quotas do Sprint
3 via `billing_reserve_usage_v2`/confirmação; `billing/` reorganizado
em `subscriptions/`, `checkout/`, `entitlements/`, `usage/` (Connect já
não existe desde o Sprint 2, nada a isolar).

**Sprint 12.** `SafetyMode` (`standard|tracking_only|
professional_recommended|restricted`) formalizando
`evaluateAiEligibility()`.

---

### Fase 3 — Novo onboarding (2 sprints, 13-14)
5 blocos de `cadia-refactor.md` §4. Sem necessidade de rollout por
coorte (sem usuários em produção) — substitui o onboarding atual
diretamente após os testes passarem.

### Fase 4 — Loop diário (3 sprints, 15-17)
Check-in progressivo, `adherence_events` estruturados, feedback não
punitivo, análise de refeição com tool de composição de alimentos
(Sprint 7) respeitando as cotas por plano da seção 3.2 (cadência de
fotos de refeição e de avaliação corporal), lembretes adaptativos.
**Consultor de macros conversacional** (tool `getDailyMacroBudget`,
seção 4) — perguntas como "posso comer um doce hoje?" ou "troquei a
janta por pizza, como ficou meu dia?" — liberado só para o plano Plus
via capability `conversational_macro_advisor`. Cadia Operations interna
2 em paralelo.

### Fase 5 — Loop semanal (2 sprints, 18-19)
Cálculo de aderência sobre `student_daily_metrics`/
`student_weekly_metrics`, resumo semanal, taxa de recuperação.

### Fase 6 — Importação de estratégia (2 sprints, 20-21)
Metas manuais → texto → PDF → imagem → confirmação → `plans.source`.
BullMQ Flow para o pipeline de extração. Nunca ativa automaticamente.

### Fase 7 — Evolução e relatórios (2 sprints, 22-23)
`domain/pdf-report.ts` reestruturado para as 6 páginas de
`cadia-refactor.md` §12. Cadia Operations interna 3 (custo de IA por
feature sobre `ai_generations`).

### Fase 8 — Monetização B2C (1-2 sprints)
Planos com `Entitlements` enforced. Gate obrigatório: seção 3.7
completa, com números reais substituindo as estimativas da seção 3.

### Fase 9 — Cadia Operations internas 4 e 5 (contínua)
Coortes/funis/tendências só com volume real; assistente de bugs (Nível
1, leitura) só depois de tracing e `domain_events` maduros.

---

## 8. Visão de dependências

```
Fase 0 (correções imediatas)
   │
   ▼
Fase 1 (fundação técnica + banco, 10 sprints) ─────► Cadia Ops interna 1
   │  Sprint 2 = remove fluxo profissional (schema+código) + divide router.ts
   │  Sprint 3 = quotas/tiers reais (protege margem do Plus)
   │  Sprint 6-7 = governança de custo de IA — gate da Fase 8
   ▼
Fase 2 (entitlements + safety mode, 2 sprints)
   │
   ▼
Fase 3 (novo onboarding)
   │
   ▼
Fase 4 (loop diário) ───────────────────────────────► Cadia Ops interna 2
   │
   ▼
Fase 5 (loop semanal)
   │
   ├──► Fase 6 (importação de estratégia) — paralela
   │
   ▼
Fase 7 (relatórios) ────────────────────────────────► Cadia Ops interna 3
   │
   ▼
Fase 8 (monetização B2C) — gate: seção 3.7
   │
   ▼
Fase 9 (Cadia Ops internas 4 e 5) — contínua, pós-volume
```

## 9. Critérios de conclusão do programa

- Nenhuma tabela/coluna de coach sobrevive fora do histórico de
  migrations.
- `router.ts` não existe mais como arquivo monolítico.
- Toda chamada de IA passa pelo `AiGateway`, grava em `ai_generations`
  e usa roteamento por tier; nenhuma calcula o que um módulo
  determinístico (ou tool) já resolve.
- As quotas de foto/áudio/avaliação são aplicadas de verdade via
  `billing_reserve_usage_v2`, incluindo o soft-cap do Plus.
- `weeklyActiveAdherent` e taxa de recuperação são números reais sobre
  `domain_events`/`student_weekly_metrics`.
- O mapa de viabilidade da seção 3 foi recalculado com números reais
  antes do preço público.
- A Admin API é o único caminho de acesso administrativo.
