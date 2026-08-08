# Novas funcionalidades — Bot focado no aluno

Documento de visão das novas features que tornam o bot/plataforma focados no
aluno e justificam a assinatura, incluindo a **fundação arquitetural** necessária
para suportá-las e a **stack de IA** recomendada.

- **[Parte A](#parte-a--funcionalidades)**: funcionalidades e fluxos (avaliação
  corporal por foto, refeição por foto, PDFs, coach IA, plano adaptativo, etc.).
- **[Parte B](#parte-b--fundao-arquitetural)**: gaps do código atual e a
  estrutura-alvo para sustentar as features.
- **[Parte C](#parte-c--stack-de-ia-recomendada)**: roteamento multi-modelo,
  custos por finalidade, structured output, fallback, privacidade e guardrails.

---

# Parte A — Funcionalidades

> **Status de implementação (06/08/2026).** Entregue nos Sprints 1–7:
> **1. Avaliação corporal por foto** (`/avaliacao`), **2. Refeição por foto**
> (`/refeicao`), **4. Coach IA** (`/ajustar`), **6. Relatório em PDF**
> (`/relatorio`) e **8. Hábitos** (`/habitos`), além de **voz** (Whisper via
> OpenRouter `openai/whisper-1`) e segunda opinião (`/segundaopiniao`).
> As seções abaixo descrevem o desenho completo; o que já existe está marcado.
> Ainda **em backlog**: 3 (PDFs com visual de treino/dieta), 5 (plano
> adaptativo) e 7 (gamificação/liga).
>
> **Atualizado em 07/08/2026 — ajustes futuros planejados**: `/codigo`
> (códigos promocionais, trial e influencers — ver §"Códigos promocionais"),
> streaming do Coach IA, feedback pós-envio, PDFs de treino/dieta com travas
> de retenção, anamnese com "agora não" e inline queries do Telegram. Plano
> completo: [`docs/operacional/PLANO_ACAO_BOT_2026-08.md`](docs/operacional/PLANO_ACAO_BOT_2026-08.md).

## 1. Avaliação corporal por foto + medidas + dobras (IA)

**Fluxo:** foto de frente/perfil + medidas antropométricas + dobras cutâneas → a
IA cruza a foto com os dados numéricos → devolve avaliação visual (postura,
assimetrias, composição aparente) + % de gordura calculado de forma
determinística (`calculatePollock7`) → e então sugere treino + dieta conforme o
objetivo do aluno.

**Já existe:** output de medidas, Pollock 7 (`domain/skinfolds.ts`), bucket
`progress-photos` com URLs assinadas, `generateDietPlan`/`generateWorkoutPlan`
com guardrails e disclaimer. **Entregue em produção:** `/avaliacao` com
avaliação por foto, cotas (`photo_assessments`) e aprovação do profissional
(`ai/assessment.ts`, migração `0023`).

**Gaps técnicos:**

| Gap | Onde |
|---|---|
| ~~Cliente de IA é só texto~~ — resolvido: cliente multimodal (`image_url`) com `AI_PHOTO_MODEL=openai/gpt-4o-mini` | `apps/server/src/ai/client.ts` |
| ~~Confirmar suporte a imagem no modelo~~ — resolvido com o modelo de visão dedicado | `.env` / `openrouter-config.ts` |
| ~~Avaliação estruturada~~ — resolvido (`ai/assessment.ts`, purpose em `ai_generations`) | `schemas.ts` + `prompts.ts` |
| ~~Foto atrelada à avaliação~~ — resolvido (migração `0023`) | `repos/media.ts` + migração |

Sempre com o aviso "não substitui o profissional" (já existe `AI_DISCLAIMER`).

### 1.1 Modelagem proposta

Não vincular a avaliação a uma única foto: uma avaliação pode usar frente,
perfil esquerdo, perfil direito, costas e fotos adicionais.

```text
body_assessments
├── id
├── student_id
├── coach_id
├── status
├── objective
├── anthropometric_data_json
├── deterministic_results_json
├── ai_evaluation_json
├── ai_generation_id
├── disclaimer_version
├── consent_version
├── reviewed_by
├── reviewed_at
├── created_at
└── updated_at

media_assets
├── id
├── owner_user_id
├── bucket
├── object_key
├── mime_type
├── byte_size
├── checksum
├── width / height
├── purpose
├── processing_status
├── retention_until
├── deleted_at
├── created_at
└── updated_at

body_assessment_media   -- view_type: front | back | left_profile | right_profile | additional
```

**Estados da avaliação:** `draft → awaiting_measurements → awaiting_photos →
queued → processing → completed → pending_review → approved | rejected | failed | cancelled`.

- Aluno com coach: `completed → pending_review → approved`.
- Aluno avulso: `completed → presented_with_disclaimer` (pequena proposta, nunca prescrição clínica).

**Schema de saída da IA:**

```ts
const BodyAssessmentSchema = z.object({
  summary: z.string(),
  visualObservations: z.array(z.object({
    region: z.enum(["shoulders","spine","pelvis","knees","ankles","general"]),
    observation: z.string(),
    confidence: z.enum(["low","medium","high"]),
    limitations: z.string().optional()
  })),
  apparentAsymmetries: z.array(z.object({
    description: z.string(),
    confidence: z.enum(["low","medium","high"]),
    suggestedProfessionalCheck: z.boolean()
  })),
  deterministicMetrics: z.object({
    bodyFatPercentage: z.number().nullable(),
    calculationMethod: z.literal("pollock_7"),
    calculatedBySystem: z.literal(true)
  }),
  trainingConsiderations: z.array(z.string()),
  nutritionConsiderations: z.array(z.string()),
  contraindicationFlags: z.array(z.string()),
  recommendedNextSteps: z.array(z.string()),
  disclaimer: z.string()
});
```

**Regra crítica:** o modelo **não** deve recalcular o Pollock 7, diagnosticar,
afirmar composição exata pela foto nem sugerir medicamento. Usar linguagem
cautelosa: *"aparente assimetria visual", "a imagem sugere", "não é possível
confirmar apenas pela fotografia", "considere avaliação presencial"*.

---

## 2. Refeição por foto + IA

> **Entregue** em produção como `/refeicao` (`ai/meal.ts`, migração `0024`):
> faixas de kcal/macros com cotas diárias e revisão. O desenho abaixo é a
> referência do mecanismo.

O aluno fotografa o prato e a IA estima faixas de kcal/macros. Nunca retornar
precisão falsa — preferir *"Estimativa visual: 550–750 kcal"*.

```text
1. Canal recebe imagem
2. Adapter normaliza a mensagem
3. Sistema identifica ou pergunta a finalidade
4. Imagem é armazenada
5. Consentimento e capability
6. Verificação de quota
7. Normalização da imagem
8. Moderação
9. Envio à IA com contexto mínimo
10. Validação do JSON retornado
11. Persistência da estimativa
12. Resposta com faixa estimada e disclaimer
13. Usuário pode corrigir alimentos e porções
14. Correção é salva como dado confirmado
```

```ts
const MealPhotoAnalysisSchema = z.object({
  detectedItems: z.array(z.object({
    name: z.string(),
    estimatedPortion: z.string(),
    confidence: z.enum(["low","medium","high"])
  })),
  estimatedNutrition: z.object({
    calories: z.object({ min: z.number(), max: z.number() }),
    proteinGrams: z.object({ min: z.number(), max: z.number() }),
    carbohydrateGrams: z.object({ min: z.number(), max: z.number() }),
    fatGrams: z.object({ min: z.number(), max: z.number() })
  }),
  uncertaintyReasons: z.array(z.string()),
  clarificationQuestions: z.array(z.string()),
  disclaimer: z.string()
});
```

**A IA identifica alimentos e estima porções; o backend** calcula totais, impõe
limites, normaliza unidades, verifica inconsistências e produz as faixas.

> A **verdadeira primeira entrega recomendada**: ela valida a fundação
> multimodal inteira com o menor risco.

---

## 3. Planos em PDF com visual

`OutboundMessage` aceita `document: { filename, content: Buffer }` e os
adapters já enviam documentos (Telegram `sendDocument` implementado; relatório
`/relatorio` em PDF entregue com `domain/pdf-report.ts`).

Versões com valor de assinatura:

1. **Treino do dia/semana** com ilustração e instrução por exercício;
2. **Dieta com receitas** e sugestão de substituição;
3. **Relatório mensal de progresso** (antes × depois + gráfico de peso + resumo
   IA) — ideal para o aluno levar ao profissional.

**Escolha tecnológica:** React PDF (produtivo com time React) ou PDFKit
(programático/simples). **Evitar Puppeteer na primeira versão** (imagem Docker
grande, memória, Chromium). Pipeline: `Plano ativo → View Model → Template →
PDF Renderer → Buffer → Storage opcional → OutboundMessage(kind=document)`.

**Fotos de exercício:** decisão de produto/licença — não fazer fetch aleatório na
internet. Criar catálogo `exercises` + `exercise_media` (com
`license_type`, `source_attribution`, `approved_for_commercial_use`). Para MVP:
ilustrações próprias, banco licenciado ou catálogo pequeno + fallback textual.

---

## 4. Coach IA com contexto

> **Entregue** em produção como `/ajustar` (Coach IA): nova proposta de dieta ou
> treino ajustada aos últimos registros, aceite explícito do aluno, aprovação do
> profissional quando aplicável (`ai/adaptation.ts`). O desenho abaixo segue
> como referência do mecanismo.

Não enviar todo o histórico ao modelo: montar um `ContextAssembler` que
seleciona apenas o relevante.

```ts
interface CoachingContext {
  studentProfile: StudentProfileSummary;
  activeWorkoutPlan?: ActiveWorkoutPlanSummary;
  activeDietPlan?: ActiveDietPlanSummary;
  recentCheckins: CheckinSummary[];
  currentGoal?: GoalSummary;
  conversationSummary?: string;
  safetyFlags: SafetyFlag[];
}
```

**Separar perguntas de pedidos de alteração:**

- *"Posso trocar rosca direta por martelo?"* → resposta conversacional.
- *"Troque rosca direta por martelo em todo o meu plano."* → comando estruturado:

```ts
{
  intent: "propose_plan_change",
  change: { type: "replace_exercise", fromExerciseId: "...", toExerciseId: "...", reason: "..." },
  requiresReview: true
}
```

A IA **propõe**; o domínio decide se exige coach, pode ser aceito pelo aluno,
precisa bloquear ou cria nova versão do plano.

---

## 5. Plano adaptativo

**Não implementar antes de consolidar:** check-ins confiáveis, métricas
temporais, versionamento de planos, aprovação, auditoria e baseline de
comportamento.

**Modelo seguro e certificado:**

```text
detecção determinística →
proposta de ajuste →
explicação gerada pela IA →
pending_review →
aprovação/rejeição →
nova versão do plano
```

A IA **não** decide se houve estagnação; ela explica os dados e formula uma
proposta. Exemplo de regra determinística (nunca a IA): `weightTrend.isStagnant
21+ dias && adherence.dieta ≥ 0.8 && aderência 😫 && quality.ok`.

**Versionamento obrigatório** (`plan_versions`): nunca sobrescrever o plano ativo;
o anterior continua disponível para auditoria.

---

## 6. Relatório mensal de progresso (PDF)

> **Entregue** em produção como `/relatorio` (`domain/pdf-report.ts`), com
> snapshot, métricas determinísticas e resumo IA.

**Conteúdo:** identificação, período, resumo de aderência, evolução de peso e
medidas, gráficos (com legenda/unidade), comparação fotográfica autorizada,
consistência de treino e alimentar, conquistas, resumo da IA, observações do
coach, disclaimer, versão e data.

**Regras:**

- **Snapshot obrigatório** — o relatório não muda quando dados posteriores
  (tabela `progress_reports` guarda `snapshot_json`).
- **Métricas calculadas pelo sistema, nunca pela IA**; o resumo IA não contradiz
  os números.
- Fotos somente com **consentimento específico**; gerar relatório sem fotos se
  necessário; sem associação por reconhecimento facial.
- Não exibir diagnóstico clínico; URLs assinadas não ficam no documento.
- Geração pesada roda em **job**, fora da request HTTP.

---

## 7. Gamificação e retenção

**Escopo**: sequência de check-ins, consistência semanal, metas diárias,
conquistas, resumo semanal, imagem compartilhável, alertas de quebra de
sequência, marcos 7/15/30/60/90 dias. Modelagem sugerida:
`achievement_definitions`, `student_achievements`, `student_streaks`.

**Regras de produto (não punir):** sem mensagens culpabilizantes, sem incentivo
com dor/doença, sem premiar emagrecimento extremo, peso isolado não é indicador
de sucesso, não expor peso/foto na imagem compartilhável, respeitar
fuso/hora silenciosa/notificações, sistemas de check-in retroativos com regra
explícita.

---

## 8. Hábitos de vida e metas com timeline

> **Entregue (parcial):** `/habitos` mostra as sequências de check-in, treino e
> água. As metas com timeline e tipos customizados seguem no backlog.

**Hábitos flexíveis** (sem uma coluna por hábito):

```text
habit_definitions  ── code (water|sleep|mood|energy|stress|training|diet|steps|custom),
                      value_type, unit, validation_json
habit_entries      ── student_id, habit_definition_id, reference_date, value_json
```

**Metas com prazo:**

```text
student_goals ── goal_type, baseline_json, target_json, target_date, status, risk_level
```

Projeção apresenta **cenários e incerteza**; meta insegura **não** é incentivada.
Dias sem dados não são tratados como zero.

---

## 9. Códigos promocionais (`/codigo` — planejado 08/2026)

> **Status: em planejamento** — Fase B do
> [`docs/operacional/PLANO_ACAO_BOT_2026-08.md`](docs/operacional/PLANO_ACAO_BOT_2026-08.md).
> Substitui o antigo sistema de convites (modelo aluno × professor encerrado).

O aluno digita um código e recebe um benefício no checkout:

| Tipo | Exemplo |
|---|---|
| `discount_percent` | `EURO2026` → 15% na assinatura |
| `discount_fixed_cents` | `BLACK` → R$ 20 de desconto |
| `trial_days` | `7DIAS` → 7 dias grátis |
| `bonus_months` | `ANO12X2` → período de 14 meses pelo preço de 12 |
| `free_period_days` | uso gratuito por período (influencers) |
| `rev_share_percent` | comissão por uso pago (micro-influencers) |

Fundamento: `billing_promo_codes` + RPC `billing_redeem_promo_code`
(idempotente, com lock de linha — mesmo contrato de `billing_redeem_coupon`),
Stripe Promo no `createCheckoutSession` do aluno, e cálculo de comissão
mensal sobre `invoice.paid` (`recordInvoice`).

---

# Parte B — Fundação arquitetural

> São 8 frentes de base que sustentam as funcionalidades. Levantado a partir da
> análise do código atual.

## 9. Principais gaps arquiteturais atuais

### 9.1 Duplicação entre `domain/` e `packages/domain-core/`

- `apps/server/src/domain/` e `packages/domain-core/` hoje se sobrepõem.

**Regra proposta:**
- `packages/domain-core` → regras puras, determinísticas, sem banco/Node/IA,
  reutilizáveis em servidor, web e mobile (ex.: `pollock7`, `bmi`,
  `waist-ratios`, `macros`, `volume`, `progression`, `goals`, `guardrails`).
- `apps/server/src/domain/` → regras específicas do servidor (políticas de
  aprovação, elegibilidade por plano, lifecycle de avaliações, associação
  aluno/coach/plano).

**Recomendação:** mover `calculatePollock7` para o `domain-core`, mantendo no
servidor apenas uma reexportação temporária.

### 9.2 `flows/` tende a virar camada "Deus"

Pode acumular interpretação, banco, quota, IA, mídia, PDF, envio e erros.
**Correção:** separar `flows/` (conversa/estado/roteamento) → `use-cases/`
(operações) → `services/` (capacidades técnicas). O fluxo deve ser fino:

```ts
const command = await flowParser.parse(message);
const result = await analyzeMealPhoto.execute(command);
return presenter.toOutboundMessages(result);
```

### 9.3 Contrato de mensageria insuficiente

Evoluir para **estado válido - devrait ser discriminated union**:

```ts
export type OutboundMessage =
  | TextOutboundMessage
  | ImageOutboundMessage
  | DocumentOutboundMessage
  | AudioOutboundMessage
  | InteractiveOutboundMessage;

export type MediaPayload =
  | { source: "buffer"; content: Buffer; mimeType: string }
  | { source: "url"; url: string; mimeType?: string }
  | { source: "storage"; mediaId: string };
```

E uma **porta única** com capabilities por canal (evita `if (channel ===
"telegram")` espalhado):

```ts
export interface ChannelCapabilities {
  text; image; document; audio; voice; interactiveButtons; templates;
  maxDocumentBytes: number;
}
```

### 9.4 A IA é modelada como texto, não multimodal

> **Evoluído:** `content` aceita `image_url` (cliente multimodal em
> `ai/client.ts`), com modelo de visão dedicado (`AI_PHOTO_MODEL=openai/gpt-4o-mini`)
> e saída validada por JSON Schema. Recomendado ainda: catálogo de capacidades
> (`vision`, `structuredOutput`, `audioInput`) com probe real no boot/doctor que
> desabilita a feature se o modelo não suportar visão.

### 9.5 Falta um domínio de mídia

`repos/media.ts` só não basta. Criar `src/media/` (service, policy,
signed-url, normalizer, metadata) e **não persistir URL assinada** — garantir
repositivo `bucket + object_key + storage_provider` e gerar o link somente no
momento do uso.

### 9.6 Falta módulo de relatórios/documentos

Criar `src/documents/` (renderer port, storage, templates, renderers). O adapter
só envia o Buffer/URL; ele não sabe como o PDF foi construído.

---

## 10. Estrutura-alvo recomendada (`apps/server/src/`)

```text
apps/server/src/
├── ai/           → gateway, routing, providers, schemas, prompts, guardrails, evaluation
├── application/  → use-cases (assessments, meals, plans, reports) + ports
├── domain/       → regras do servidor (assessments, coaching, entitlements…)
├── documents/    → renderer ports, renderers, templates
├── flows/        → routing, state, body-assessment, meal-photo, contextual-coach
├── media/        → service, policy, normalizer, types
├── messaging/    → port, outbound/inbound, telegram/, whatsapp/ (evolution+, window policy)
├── repos/        → assessment, media, report, ai-generation
├── infrastructure→ db, storage, queue, external
├── jobs/ / notifications/ / observability/ / config/
```

> Evitar "arquitetura ornamental": criar pasta nova só quando houver regra
> própria, +1 caso de uso, integração externa ou teste isolado.

---

## 11. Viabilidade nos canais

**Telegram:** Bot API suporta `sendPhoto`, `sendVoice`, `sendDocument`
(~50 MB limite). PDF > multipart com Buffer; depois o adaptador reaproveita
`file_id`. Tudo é viável.

**WhatsApp — dois cenários:**
- **Evolution via Baileys**: não oficial, boa flexibilidade, menor custo, maior
  risco de desconexão/bloqueio — **inadequado como única estratégia** em escala.
- **Evolution/API oficial**: recomendado para produção comercial — templates fora
  da janela, maior previsibilidade, mais esforço de cadastro.
- O backend deve falar com uma **porta** (`WhatsAppProvider`) e ter 3
  implentações: `EvolutionBaileysProvider`, `EvolutionOfficialProvider`,
  `MetaCloudApiProvider`.

---

## 12. Segurança, privacidade e LGPD

- **Consentimentos separados e versionados** (`consents`): armazenar foto ≠
  analisar foto ≠ comparar progresso ≠ relatórios.
- Consentir armazenamento **não** autoriza análise por IA.
- **Retenção configurável** (ex.: fotos de progresso enquanto a conta está
  ativa; refeições 90–180 dias; input IA temporário excluído após o
  processamento).
- **Logs sem dados sensíveis** (sem URL assinada, base64, prompt integral,
  telefone).
- **Auditoria de IA**: purpose, provider, model, prompt_version, schema_version,
  token_usage, estimated_cost, input_media_count, etc. — nunca prompt sensível.
- **Moderação multimodal** (conteúdo não relacionado, nudez, menor, ofensas,
  baixa qualidade, múltiplas pessoas, rosto de terceiros).

---

## 13. Melhorias transversais

- **Filas** (Redis/BullMQ) para análise de imagem, PDF, relatórios, transcrição
  longa — com idempotency, retry com backoff, dead-letter, timeout e
  concorrência.
- **Idempotência de entrada**: `UNIQUE (channel, account_id,
  external_message_id)` evita duplicação de quota/avaliação/PDF.
- **Feature flags** /*entitlements*: `FEATURE_MEAL_PHOTO_ANALYSIS`,
  `FEATURE_BODY_ASSESSMENT`, `FEATURE_PLAN_PDF`, `FEATURE_CONTEXTUAL_COACH`,
  `FEATURE_ADAPTIVE_PLAN`, `FEATURE_MONTHLY_REPORT`, `FEATURE_GAMIFICATION`.
  Capacidades novas com quotas:

| Capability | Quota |
|---|---|
| `meal_photo_analysis` | análises/mês |
| `body_assessment` | avaliações/mês |
| `workout_pdf` / `diet_pdf` | documentos/mês |
| `monthly_progress_report` | relatórios/mês |
| `contextual_ai_chat` | mensagens/tokens/mês |
| `adaptive_plan` | propostas/mês |
| `achievement_share_image` | imagens/mês |
| `whisper_minutes` | minutos/mês |

Ordem: validar usuário → consentimento → capability → **reservar quota** →
processar → confirmar consumo → liberar reserva em caso de falha. **Nunca**
debitar antes de saber se o processamento foi aceito.

- **Observabilidade**: métricas `ai_generation_total/duration/failure/cost`,
  `media_processing_failure_total`, `document_generation_duration_ms`,
  `quota_rejection_total` — sem labels de student_id/telefone.
- **Traces**: `webhook.received → inbound.normalized → entitlement.checked →
  quota.reserved → media.downloaded → job.enqueued → ai.generated →
  schema.validated → result.persisted → message.delivered → quota.committed`.

---

## 14. Testes necessários

**Unitários**: Pollock 7, projeções, estagnação, contexto, capability, quota,
revisão, transições, sanitização, disclaimer.
**Contrato de adapter**: texto, imagem, documento, áudio, erro, timeout, mídia
grande, retorno externo, idempotência.
**Integração**: banco real, storage, fila, URL assinada, migrations, webhooks,
versionamento, relatório.
**IA**: schema, campos obrigatórios, limites, ausência de afirmações proibidas,
incerteza, valores determinísticos, recusa segura, prompt injection visual,
isolamento de contexto.
**Adversariais**: foto de outra pessoa, nudez, prato sem comida, prompt
manipulativo, pedido de diagnóstico, dor no peito, acesso cruzado, JSON
inválido, modelo sem visão, URLs expiradas.

---

## 15. CI/CD e dependências do monorepo

Pipeline mínimo: install lockfile → lint → typecheck → unit → contract →
integration → build packages → build server → build web → migration validation →
security scan → arquitetural checks.

Regras de dependência (reforçáveis com ESLint/boundaries):
`domain-core`/`contracts` não dependem de apps; `application` depende de domain e
ports (não de adapters); `flows` usa application e não toca banco; messaging
implementa ports sem regra de negócio; templates recebem view models; repos não
chamam messaging.

---

## 16. Ordem de execução revisada e backlog

| Ordem | Entrega | Esforço | Status |
|---|---|---|---|
| 1 | Contratos multimodais + mídia + capabilities do modelo | M | ✅ entregue |
| 2 | Refeição por foto | M | ✅ entregue (`/refeicao`) |
| 3 | Mensageria para documentos | M | ✅ entregue (`sendDocument`) |
| 4 | PDF de treino | M | ⏳ backlog |
| 5 | Avaliação corporal (foto + medidas) | M/G | ✅ entregue (`/avaliacao`) |
| 6 | Coach IA com contexto | M | ✅ entregue (`/ajustar`) |
| 7 | Relatório semanal + hábitos | M | 🔶 hábitos entregues; **resumo semanal em produção** (`/resumosemanal`, `weekly-summary.ts` + scheduler); relatório mensal entregue como `/relatorio` |
| 8 | Relatório mensal PDF | G | ✅ entregue (`/relatorio`) |
| 9 | Gamificação | M | ⏳ backlog |
| 10 | Plano adaptativo | G | ⏳ backlog |

**Backlog por épico** (extrato): Épico A (Multimodal) `AI-001…008`; Épico B
(Mídia) `MED-001…008`; Épico C (Mensageria) `MSG-001…008`; Épico D (Documentos)
`DOC-001…008`; Épico E (Avaliação corporal) `BOD-001…008`; Épico F (Coach)
`COA-001…008`.

**Definition of Done geral:** migration revisada + rollback, feature flag,
capability+quota quando aplicável, funciona nos dois canais (ou fallback
documentado), idempotente, logs estruturados sem sensíveis, timeout/retry,
testes (unit/integração/contrato), segurança, disclaimer versionado,
consentimento, documented, doc operacional, outobot, sem desativação e runbook.

---

# Parte C — Stack de IA recomendada

## 17. Princípio: gateway interno, roteamento por finalidade

Usar o OpenRouter como **gateway de inferência**; a escolha do modelo, schemas,
regras de segurança e política de fallback ficam na aplicação.

```text
Aplicação → AI Gateway interno → Router por finalidade → OpenRouter
          → modelo primário + fallback de modelo + fallback de provedor
```

Gerir **um único `AI_MODEL` não é suficiente** — o produto tem
finalidades distintas. Hoje o repo separa três: `AI_MODEL` (texto,
`tencent/hy3-preview`), `AI_FALLBACK_MODEL` (`deepseek/deepseek-v4-pro`) e
`AI_PHOTO_MODEL` (visão, `openai/gpt-4o-mini`). Config por purpose (evolução):

```ts
export const AI_PURPOSE_CONFIG = {
  meal_photo_analysis: {
    primary: "openai/gpt-5.4-mini",
    fallbacks: ["google/gemini-3.6-flash", "anthropic/claude-sonnet-4.6"],
    profile: "balanced", timeoutMs: 30_000
  },
  body_assessment: {
    primary: "openai/gpt-5.4",
    fallbacks: ["anthropic/claude-sonnet-4.6"],
    profile: "quality", timeoutMs: 60_000
  },
  contextual_coach: {
    primary: "anthropic/claude-sonnet-4.6",
    fallbacks: ["openai/gpt-5.4-mini", "google/gemini-3.6-flash"],
    profile: "realtime", timeoutMs: 20_000
  }
};
```

> Os nomes concretos são **configuração mutável** — devem ser sincronizados com
> o catálogo real do OpenRouter (capacidades, structured output, ZDR, preço,
> contexto) e terem probe de capacidade no deploy/doctor.

**Stack resumida:**

| Camada | Recomendação |
|---|---|
| Gateway | OpenRouter |
| Contratos | TypeScript + Zod + JSON Schema (structured output) |
| Multimodal | GPT-5.4 Mini/Flash, Claude Sonnet 4.6, Gemini Flash |
| Avaliação premium | GPT-5.4 ou Claude Sonnet 4.6 |
| Memória | PostgreSQL + resumo conversacional (pgvector só depois) |
| PDFs | React PDF / PDFKit (não LLM) |
| Filas | Redis + BullMQ |
| Mídia | Supabase Storage |
| Observabilidade | OpenTelemetry + dataset interno |

## 18. Structured output obrigatório

Toda saída que altera/valida o sistema retorna **JSON Schema** (`response_format.type =
"json_schema"`, `strict: true`, `provider.require_parameters: true`) e é
confirmada com Zod + guard de domínio. Quatro níveis diferentes:

```
JSON mode  → tenta JSON válido
JSON Schema → tenta obedecer à estrutura
Zod local  → confirma que a estrutura é válida
Domain guard → confirma que os valores fazem sentido
```

## 19. Política de fallback

| Situação | Fallback |
|---|---|
| Timeout / rate limit / 5xx | Sim |
| Modelo sem capacidade | Sim, antes da chamada |
| JSON inválido | 1 tentativa controlada |
| Recusa por segurança / conteúdo crítico | **Não** — escalare, não contornar |
| Imagem inadequada | Recusar, não fallback |

## 20. Privacidade no OpenRouter

Para imagens corporais/refeições/refeições → `provider: { data_collection:
"deny", zdr: true, allow_fallbacks: true }`. Se ZDR não existir para o modelo,
usar: trocar modelo elegível, agendar em processamento pendente ou bloquear —
nunca relaxar a política silenciosamente.

**Envio de fotos:** preferir backend baixa → normaliza (remove EXIF, converte
JPEG/WebP) → envia **base64** ao OpenRouter → descarta buffer. URL assinada só
para imagens grandes com expiração curta/uso único e acesso restrito ao objeto.

## 21. Memória e contexto

1. **PostgreSQL estruturado** (plano ativo, objetivo, restrições, check-ins,
   métricas) — o principal.
2. **Resumo conversacional** versionado após volume (`preferences`,
   `difficulties`, `decisions`, `unresolved`, `safetyFlags`).
3. **pgvector** só quando houver busca semântica real (biblioteca de exercícios,
   receitas, FAQ).

## 22. Guardrails em 4 camadas

1. Regras determinísticas (dor, desmaio, falta de ar, lesão aguda, transtorno
   alimentar, gestação, medicação, menor de idade, metas extremas).
2. Classificador de risco econômico (`none | low | requires_coach |
   requires_health_professional | urgent`). Sinais críticos usam regras
   explícitas, não só classificador.
3. Instruções do modelo.
4. Validação do output (sem diagnóstico, sem medicamento, sem alteração sem
   aprovação, sem falso precisão, sem exercício fora do catálogo, sem defict
   fora de limites).

## 23. Orquestração: evitar agentes autônomos no início

Prefira `Flow explícito → caso de uso → ferramentas permitidas → modelo →
schema → validação → persistência`. Mais auditável/testável/previsível. Se
houver tools:

```ts
const coachingTools = {
  getActiveWorkoutPlan, getActiveDietPlan, searchExerciseCatalog,
  searchFoodSubstitutions, getRecentCheckins, createPlanChangeProposal,
  escalateToCoach
};
// NUNCA: updateActivePlanImmediately, deleteAssessment,
// changeCalorieTargetDirectly, publishPlanWithoutReview
```

## 24. Observabilidade e dataset

Por geração registrar: purpose, provider/model usado, prompt_version,
schema_version, input_tokens, output_tokens, estimated_cost, fallback_count,
validation e safety status. Dataset interno por tarefa (meal-photo-v1, etc.).
**Score de seleção de modelo:** quality .35 + safety .30 + schema .15 + latency
.10 + cost .10 (para avaliação corporal: safety .40).

## 25. Recomendação final

```text
OpenRouter + AI Gateway (TS) + roteamento por purpose
+ GPT-5.4 Mini (visão/chat de alto volume)
+ GPT-5.4 (avaliações multimodais complexas)
+ Claude Sonnet 4.6 (planos e 2ª opinião)
+ Gemini Flash (classificação/resumos)
+ Zod/JSON Schema + PostgreSQL + pgvector (semântica) + Supabase Storage
+ Redis/BullMQ + guardrails determinísticos + revisão humana
+ OpenTelemetry + dataset próprio
```

O ativo mais importante **não é o modelo atual** — é que amanhã você troque o
modelo **sem tocar** flows, regras, banco ou adapters:

```text
AIPurpose + schema versionado + policy de segurança + routing config + evaluation dataset
```

## 26. Viabilidade financeira da avaliação por foto (GAP)

> ✅ **Monitorado em produção:** avaliação de fotos tem **gap financeiro**
> potencial — custo/uso de tokens cresce com o volume. Hoje a cotação antes da
> chamada é feita como `gpt-4o-mini` (pecando para o cuidado) e o custo real
> aparece no painel `/finance/ai-costs`. Ver a **planilha de custos de IAs por
> fim** na seção abaixo (A).

---

# Anexo — Custos de IA por finalidade (pesquisado em 25 jul 2026)

Preços validados em buscas reais (OpenRouter = preço do provedor + ~1% de
markup; batch em Anthropic/OpenAI = 50% off). **Os valores caem rápido**
(≈ −80% entre 2025 e 2026) — reverificar em `openrouter.ai/models` antes de
shipar qualquer roteamento fixo.

## Tabela de preços por finalidade (USD / 1M tokens)

| Finalidade | Modelo (ID OpenRouter) | Input | Output | Observação |
|---|---|---|---|---|
| Refeição por foto | `openai/gpt-4o-mini` | $0.15 | $0.60 | melhor custo/qualidade geral |
| Refeição por foto (barato) | `google/gemini-2.0-flash` | $0.10 | $0.40 | opção econômica |
| Chat/volume alto | `openai/gpt-4.1-nano` | $0.10 | $0.40 | simples e rápido |
| Classificação/resumo | `google/gemini-2.5-flash` | $0.30 | $2.50 | equilibra custo/qualidade |
| Avaliação corporal (2ª via) | `openai/gpt-4o` | $2.50 | $10.00 | visão robusta |
| Planos/2ª opinião | `anthropic/claude-sonnet-4.6` | $3.00 | $15.00 | cached read $0.30 |
| Legado (referência) | `anthropic/claude-haiku-3.5` | $0.80 | $4.00 | — |
| Raciocínio modal | `openai/o4-mini` | $1.10 | $4.40 | para caso de uso com reasoning |

> **Cache** reduz input em ~90% (leitura de prompt repetido a $0.30/M no Sonnet).
> Names GPT-5.x do texto (`gpt-5.4-mini` etc.) são aspiracionais: esperar o snapshot
> real em `openrouter.ai/models` — o repo hoje usa `tencent/hy3-preview`
> (texto), `deepseek/deepseek-v4-pro` (fallback) e `openai/gpt-4o-mini` (visão).

## Modelos `:free` (gratuitos, com visão) — OpenRouter

| Modelo | Contexto | Nota |
|---|---|---|
| `google/gemma-4-31b-it:free` | 262K | texto+imagem/vídeo |
| `google/gemma-4-26b-a4b-it:free` | 262K | MoE, texto+imagem/vídeo |
| `nvidia/nemotron-nano-12b-v2-vl:free` | 128K | melhor pick p/ visão |
| `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` | 256K | texto+imagem+áudio+vídeo |
| `openrouter/free` | 200K | auto-router: escolhe free p/ o request |

**Limites**: $0/token (sem cartão) mas **20 req/min** sempre; **50 req/dia** sem
crédito, **1.000 req/dia** após compra única de ≥$10 em créditos (não precisa gastar
em free). O catálogo rotaciona (25–30 modelos) e vários são descontinuados com
aviso — **não fixar IDs em produção** sem rechecks.

**Uso recomendado para o bot**: vale para **teste/POC do fluxo de foto** (custo $0),
mas **não para volume real** — 20 req/min e 50–1.000 req/dia são gargalos de SLA.

## Estimativa: custo por avaliação de fotos (body assessment)

Premissa: 4 fotos/frente (~1.200 tokens cada) + prompt ~1.000 tokens de texto;
output estruturado ~700 tokens. Custo por rodada:

| Modelo | Input (≈5,8K) | Output (≈700) | Total | 4x/mês/aluno |
|---|---|---|---|---|
| `gpt-4o-mini` | $0.0009 | $0.0004 | **≈ $0.0013** (R$0,007) | ≈ $0.005 (R$0,03) |
| `gemini-2.5-flash` | $0.0017 | $0.0018 | **≈ $0.004** (R$0,02) | ≈ $0.014 (R$0,08) |
| `claude-sonnet-4.6` | $0.0174 | $0.0105 | **≈ $0.028** (R$0,15) | ≈ $0.11 (R$0,61) |

> **Leitura**: com um modelo mini/flash o custo de avaliação por foto é **desprezível**
> por aluno (~R$0,03–0,08/mês). O GAP financeiro só aparece com volume alto usando
> modelo premium (Claude Sonnet em avaliação) — resolver com roteamento por
> finalidade + economia de 80%+ das chamadas para classe mini/flash.
> Câmbio aproximado R$5,50 (float: ainda indica R$0,5/0,6 por eval no Sonnet).

> **Hedge de custo**: cotar por rodada antes da chamada, logar `estimated_cost` por
> geração, usar modelo econômico em 80%+ das chamadas, fallback econômico,
> limitar 2ª OPINIÃO por aluno (cotas), monitorar `estimated_cost` por aluno/mês
> e alerta acima de teto (ex.: R$2/aluno/mês).