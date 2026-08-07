# Plano de Ação — Sprints de implementação (funcionalidades do `newfeatures.md`)

> Base: `docs/newfeatures.md` (26 seções). Foco: funcionalidades que justificam a
> mensalidade com uso **sustentável** de IA — fotos limitadas, respostas limitadas
> e teto de custo por aluno.
> Status: proposta — dimensões e cotas devem ser confirmadas com os números reais
> de uso no beta (Sprint 7).

## Status de execução

> Atualizado em 06/08/2026: **Sprints 1–7 entregues** (commits `5b6d2a6` →
> `5f9102d`). Único item aberto: **medir custo real no beta e calibrar cotas**
> (final do Sprint 7).

| Sprint | Estado | O que foi entregue |
|---|---|---|
| 1. Fundação multimodal/mídia | ✔ **Entregue** | Cliente de IA aceita imagens (`image_url` parts), upload de documento nos 3 adapters (Telegram multipart, WhatsApp Cloud media+send, Evolution sendMedia base64), `estimateCostUsdMicros` + tabela de preços |
| 2. Cotas/financeiro | ✔ **Entregue** | 3 cotas novas (`photo_assessments`, `meal_photos`, `second_opinions`) no catálogo/entitlements/gate, migração `0022` (definitions + plan quotas mensais/trial + copy do Full), teto por aluno `AI_STUDENT_MONTHLY_BUDGET_CENTS` (default US$0,36 ≈ R$2), check no preflight de dieta/treino/resumo |
| 3. Avaliação corporal por foto | ✔ **Entregue** | Wizard `/avaliacao` (3–4 fotos com estado no router), `aiBodyAssessmentSchema` + sanitize/validate em `ai/schemas.ts`, módulo `ai/assessment.ts` (prompt, reserva `photo_assessments`, teto mensal, log + tabela `body_assessments`), `AI_PHOTO_MODEL` (gpt-4o-mini, visão) e `chatCompletion` honrando modelo explícito |
| 4. Refeição por foto + Coach IA | ✔ **Entregue** | `/refeicao` (faixas de kcal/macros, cota `meal_photos` 3/dia), `/segundaopiniao` (veredito "concerning" vai para revisão humana), `/ajustar` (Coach IA: proposta adaptada a check-ins/peso, aceite manual) — migrações `0024` e `0025` |
| 5. PDF + gamificação/hábitos | ✔ **Entregue** | `/relatorio` (PDF zero-dependência em `domain/pdf-report.ts`, via `document` nos dois canais; dados: peso, medidas, % gordura, streaks), `/habitos` com streaks de check-in/treino/água (`computeHabitStreaks`), lembretes de check-in já existentes (job agendado) |
| 6. Voz + WhatsApp ativo | ✔ **Entregue** | Áudio no router: `downloadMedia` → `withWhisperReservation` → transcrição (OpenRouter `openai/whisper-1`) e roteio como texto; `durationSeconds` no tipo InboundMessage e no adapter do Telegram; WhatsApp **ativo em produção** via Evolution API (`evolution:true` em 06/08) |
| 7. Filas, observabilidade e beta | 🔶 **Núcleo entregue** | BullMQ opt-in (`jobs/queue.ts`), adapters operacional e de snapshot; `GET /api/finance/ai-costs` (custo de IA por aluno/mês/purpose, `ai_generations.cost_usd_micros`); dataset de avaliações + eval automatizado (`ai/eval-dataset.ts` + runner em CI, sem chamada de IA). **Falta:** medir custo real no beta e calibrar cotas |

## Estruturação financeira (o que sustenta cada recurso)

Premissa (informada): no plano **Aluno Full (R$29,90)**, ~**R$9** por assinante/mês
são custos de ferramentas.

| Item | Aluno Full R$29,90 (estimativa) |
|---|---|
| Stripe (taxas ~1,99% + fixa) | ~R$1,10 |
| Infra (VPS, Supabase/Postgres, Redis, domínio, Evolution) | ~R$3–4 |
| IA (OpenRouter) dentro das cotas | ~R$1,50 |
| Mensageria/telefonia/push/outros | ~R$1,5–2 |
| **Total ferramentas** | **~R$8,5–9,5 → ~R$9** |
| **Margem bruta** | **~R$21/assinante/mês (~70%)** |

Leitura: a avaliação por foto **compete pelo mesmo orçamento de R$9**. Com as cotas
abaixo a fatia de IA fica em **~R$1,50/mês (17% do custo)** — folga de ~12x para
absorver variação de modelo/tokens. **Sem cotas, uma rodada semanal premium
(Sonnet) já custaria ~R$2,4/mês/aluno** e estouraria o orçamento.

## Cotas por plano (limites de fotos e respostas)

| Recurso | Aluno Starter **R$19,90** | Aluno Full **R$29,90** | Prof Starter **R$49,90** |
|---|---|---|---|
| Avaliação por foto | ❌ (upsell p/ Full) | ✔ **1 rodada/semana** = 1 foto de cada perfil (4 fotos/semana) | ✔ 2 rodadas/semana (8 fotos) |
| Respostas IA texto (chat/dia) | 5 | 20 | 40 |
| Refeição por foto (/dia) | ❌ | 3 | 5 |
| 2ª opinião (/mês) | ❌ | 2 | 5 |
| Relatório PDF progresso (/mês) | ❌ | 1 | 1 |
| Áudio Whisper (/dia, min) | ❌ | 10 | 30 |

**Regras transversais de sustentabilidade**
- Cada rodada de foto = 4 fotos (frente, lado, costas, +1). Upload limitado a
  JPEG ≤ 1,5 MB/foto.
- Teto de segurança: **R$2 de IA por aluno/mês**. Ao atingir: degrada para modelo
  econômico; se persistir, bloqueia com mensagem amigável ("cota atingida, renova
  no próximo ciclo/hora").
- 80%+ das chamadas em classe econômica (`gpt-4o-mini`/`gemini flash`); premium
  (`claude-sonnet-4.6`) só em planos/2ª opinião/avaliações complexas.
- Quota checada **antes** da chamada (middleware no router) + `estimated_cost` logado
  por geração e agregado por aluno/mês.
- Starter sem avaliação por foto: ao tentar, resposta de upsell com o valor do Full.

## Sprints (7 = ~7–14 semanas, 1–2 semanas cada)

### Sprint 1 — Fundação multimodal e mídia
- Cliente de IA com suporte a imagens (`image_url` parts) + modelo com visão.
- Domínio de mídia: upload/validação/tamanho (≤1,5 MB, JPEG) + Supabase Storage.
- `OutboundMessage.document` de fato nos adapters (Telegram + WhatsApp) — base p/ PDF.
- Versionar esquemas de IA (Zod/JSON Schema) + structured output.
*Aceite: reprovar em `generate()` com imagem; rotacionar para o gerador de foto*

### Sprint 2 — Cotas, financeiro e guardrails de custo (FUNDAÇÃO)
*(início antes das fotos: sem cota não é sustentável)*
- Sistema de cotas por plano em `entitlements.ts` (capabilities + tabela/migração).
- Middleware de cota no router (block + mensagem amigável) + kill switch por finalidade.
- `estimate_cost` antes da chamada; log `estimated_cost`; teto R$2/aluno/mês + alerta.
- Catálogo atualizado (o que cada plano inclui — e NÃO inclui) + docs de venda.
- Aceite: plano Starter em produção sem avaliação; Full com cota de 4 fotos/semana
  respeitada por 30 dias sem estouro.

### Sprint 3 — Avaliação corporal por foto + medidas + dobras (checkin semanal)
- Fluxo: 1 foto de cada perfil (4/semana) + medidas + dobras (Pollock7).
- Schema `BodyAssessment` (structured output): estimativas + % gordura via
  `domain/skinfolds.ts` + comparação com o checkin anterior (delta).
- Disclaimer "não substitui o profissional"; sinalizar valores fora da normalidade
  (baixa margem de erro) para revisão humana.
- Aceite: checkin completo em prod (Full) com 4 fotos, sem estour quota.

### Sprint 4 — Refeição por foto + Coach IA (dieta/treino adaptativo)
- Classificação de refeição por foto + kcal/macros estimados + sugestão.
- Coach IA: ajuste de plano usando contexto (anamnese objetivo + últimos checkins).
- 2ª opinião com cota mensal (resumida a usuários Full+).
- Comandos novos no `router.ts` + `docs/comandos-aluno.md` atualizado.

### Sprint 5 — Relatórios PDF + gamificação/hábitos
- PDF mensal de progresso (photos+medidas+gráficos) enviado via `document`.
- Hábitos/metas com timeline + gamificação (streaks de checkin/água/treino).
- Lembretes/notificações de checkin (job agendado).

### Sprint 6 — Voz (Whisper) + WhatsApp ativo
- Fluxo de áudio no router (transcrição → dispatch de comandos).
- Ativar WhatsApp no Evolution (hoje `evolution:false` → **✅ ativo em 06/08**) + envio de documentos.
- Regressão multi-canal dos Sprints 3–5.

### Sprint 7 — Filas, observabilidade e beta comercial
- Redis/BullMQ para jobs (relatório, lembretes, 2ª opinião, geração pesada).
- OpenTelemetry + dashboard de `estimated_cost` por aluno/plano/mês.
- Dataset de avaliações + eval automatizado (evolução de prompts).
- **Beta real (Starter/Full)**: medir custo real de IA x R$9 estimado e ajustar cotas.
- Aceite: custo IA médio ≤ R$1,50/aluno/mês no Full após 30 dias de beta.

## Ordem de prioridade e motivo
1. **Sprint 2 antes do 3** — cotas e teto de custo são pré-requisito da avaliação.
2. Sprint 1 é habilitador técnico (multimodal/mídia). Se preferir, pode ir em
   paralelo com Sprint 2.
3. WhatsApp/voz (Sprint 6) é opcional de valor — não trava o rollout dos recursos
   de avaliação no Telegram.
4. Profissional (Prof Starter R$49,90+) entra na Sprint 4 (2ª opinião) e deriva o
   restante das cotas.

## Critérios comuns de "done" por sprint
- Código + testes unitários/integração do fluxo (sem romper os 182 existentes).
- Migrações versionadas; docs (`comandos-*.md`, README) atualizadas.
- Nenhum segredo no repo; `typecheck` ok em todos os workspaces.