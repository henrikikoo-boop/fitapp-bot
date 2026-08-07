# Plano de Ação — Catálogo de Exercícios + Seed + IA ancorada no banco

Status: aprovado para execução · Última revisão: 2026-08-07

## 1. Contexto e objetivo

Hoje os exercícios são objetos JSONB livres em `plans.content` / `plan_templates.content`
(`{name, sets, reps, rest_s, notes}`) e o único identificador em `workout_sets` é a
**posição** (`exercise_index`). Não existe catálogo, id, músculo, equipamento nem mídia.

Objetivo: criar um catálogo de exercícios completo (banco + seed baseado em literatura
curada) e fazer a **geração de treinos da IA ser obrigatoriamente ancorada no banco** —
sem pesquisa externa do modelo, o que também economiza tokens. Em um segundo momento
(pós-MVP), gerar imagens de exercício de forma automatizada mantendo a mesma pessoa.

## 2. Estado atual validado (2026-08-06/07)

- Dump novo (`fitapp-db-dump-20260806T165812Z.sql`): válido e completo, porém defasado —
  só traz migrações até `0025`. Base live: 58 tabelas, todas as 37 migrações aplicadas.
- Alimentos: `food_composition_sources` = 1 (tbca), `food_composition_items` = 0
  (estrutura pronta para import TBCA; dados virão do arquivo oficial da TBCA/USP).
- Exercícios: **nenhuma tabela de catálogo existe**. Nada em `public`.
- Fluxo de exercício hoje: IA/template/coach → JSON livre → `sanitizeWorkoutOutput`/guardrails
  → JSONB em `plans.content` → `/student/today` expõe `exercises` com `index` posicional
  → `workout_sets` referencia `exercise_index`.

## 3. Decisões tomadas

| Tema | Decisão |
|---|---|
| Dados do seed | Conjunto inicial próprio curado (~150-200 exercícios, pt-BR), fonte `fitapp-core` — sem fabricar atribuição a obras específicas |
| IA | Geração de treinos **obrigatoriamente** baseada no banco (busca candidatos → LLM escolhe por `exercise_id` → revalida). Catálogo vazio ⇒ geração bloqueada com erro |
| Grupos musculares | Normalizados: tabela `muscle_groups` + FK (`exercise_muscles`, role primary/secondary, 1 primary por exercício) |
| Mídia | `exercises.image_url` e `exercises.video_url` (nullable, preenchidos depois) + tabela `exercise_media` mantida (licenças/atribuição) |
| Vídeos Leandro Twin | Link público do YouTube como **referência de execução** (não comercial). `license_type = 'youtube_open_reference'`, `approved_for_commercial_use = false`, `attribution_required = true`. Responsabilidade transferida a quem usa o link; atribuição sempre visível |
| Exibição do vídeo | Botão "Precisa de ajuda com este exercício?" no app do usuário final (`apps/mobile-student`), somente quando `video_url` existir |
| Imagens (pós-MVP) | OpenRouter Image API + `google/gemini-3-pro-image`, referência de pessoa única, batch de 10 exercícios |

---

## 4. Escopo MVP — Fases 1 a 4 + vídeos

### Fase 1 — Banco: migration `0038_exercise_catalog.sql` (~1,5 dia)

Tabelas:

- `muscle_groups` — id, code PK, name pt-BR, region. Seed com lista curada
  (peito, dorsal, trapézio, deltoide, bíceps, tríceps, antebraço, abdômen, lombar,
  glúteos, quadríceps, isquiotibiais, adutores, panturrilha, …).
- `exercise_sources` — code PK, name, license, url, version, created_at.
  Seed: `fitapp-core` (curadoria interna inicial).
- `exercises` — id uuid PK, source_code FK, external_code, name, name_normalized,
  aliases text[], movement_pattern (enum: squat/hinge/hpush/vpush/hpull/vpull/lunge/
  carry/core/cardio/mobility), primary_muscles/secondary_muscles (via FK, ver
  `exercise_muscles`), equipment text[], difficulty (enum beginner/intermediate/advanced),
  unilateral bool, compound bool, contraindication_tags text[], technique_requirements
  text[], instructions text, alternatives text[], image_url text NULL, video_url text NULL,
  created_at; unique(source_code, external_code); índices em name_normalized e movement_pattern.
- `exercise_muscles` — exercise_id FK, muscle_group_id FK, role enum('primary','secondary'),
  PK (exercise_id, muscle_group_id, role) + índice único parcial (1 primary por exercício).
- `exercise_media` — id, exercise_id FK, media_type ('image'|'video'), url,
  license_type, source_attribution, attribution_required bool, approved_for_commercial_use bool,
  source_url, created_at.
- Coluna extra sugerida em `exercises`: `image_status enum('none'|'pending'|'ready'|'error')`
  para o pós-MVP acompanhar a geração (a confirmar no momento da implementação).
- RLS: policy de SELECT para authenticated/service (padrão das demais tabelas de catálogo).
- Sem mudança em `db/drizzle/schema.ts` (padrão das tabelas de alimento: SQL puro + repo com `sql()` cru).

### Fase 2 — Seed curado + vídeos (~3-4 dias)

- `0039_exercise_seed.sql` — INSERTs dos ~150-200 exercícios (padrão da migration `0015`),
  com espelho em `data/exercises/` para expansão futura.
- `0039` também adiciona `workout_sets.exercise_id uuid NULL REFERENCES exercises(id)`
  (atribuição futura; RPC de `0017` intocado — resolução por índice permanece no TS).
- `scripts/import-videos-leandro-twin.mjs` (novo) — baixa/parseia
  https://www.leandrotwin.com.br/assessoria/lista-de-videos-de-exercicios.pdf
  (texto via pdftotext + URIs das anotações), casa nome do PDF ↔ `name_normalized`/aliases,
  popula `exercises.video_url` + linha em `exercise_media` com:
  - `media_type = 'video'`, `license_type = 'youtube_open_reference'`,
  - `source_attribution = 'Canal Leandro Twin'`, `attribution_required = true`,
  - `approved_for_commercial_use = false`,
  - `source_url = <PDF>`, url = `https://youtu.be/...`.
- Exercícios sem vídeo no PDF → `video_url` fica NULL (UI oculta o botão).

### Fase 3 — Backend de catálogo (~2-3 dias)

Novos:

- `packages/contracts/src/index.ts` — zod: `exerciseSchema`, `exerciseMuscleGroupSchema`,
  `exerciseSourceSchema`, `exerciseSearchParams`, `exerciseListResponse` (+ tipos).
- `apps/server/src/repos/exercises.ts` — lookup por nome/alias/músculo/equipamento
  (molde: `repos/food-composition.ts`).
- `apps/server/src/domain/exercises.ts` — normalização de nomes/aliases e
  `pickCandidates` determinístico (cobertura de músculos-alvo, composto primeiro,
  filtro de equipamento/dificuldade).
- `apps/server/src/api/routes/exercises.ts` — `GET /api/exercises?q=&muscle=&equipment=`.
- `apps/server/src/domain/exercises.test.ts`.

Modificados:

- `apps/server/src/api/routes.ts:12-23` — register do novo recurso.

### Fase 4 — IA ancorada no banco (~3-4 dias)

| Arquivo | Mudança |
|---|---|
| `apps/server/src/ai/prompts.ts:55-78` | WORKOUT_SYSTEM_PROMPT injeta candidatos `[{id,name,muscles,equipment}]`; instrução: usar **somente** `exercise_id` da lista |
| `apps/server/src/ai/generate.ts:168-231` | gera candidatos via `pickCandidates` (objetivo/dias/musculatura), injeta no prompt, valida que todo id existe |
| `apps/server/src/ai/schemas.ts:35-54` | `aiWorkoutExerciseSchema` + `exerciseId` obrigatório; sanitize resolve id→name/instruções |
| `apps/server/src/ai/guardrails.ts:244-277` | id inexistente/duplicado fora do catálogo ⇒ falha; catálogo vazio ⇒ bloqueio com mensagem |
| `apps/server/src/api/routes/plans.ts:41-57` | PATCH de plano de IA re-valida exercise_ids contra catálogo |
| `apps/server/src/api/student.ts:94-113` | `planSession` enriquece exercício com `exerciseId`, equipamento, instrução, `videoUrl`/`videoAttribution` (back-compat) |
| `packages/contracts/src/index.ts:524-532` | `workoutExerciseSchema` + `exerciseId?`, `videoUrl?`, `videoAttribution?` (templates antigos seguem válidos) |
| `apps/mobile-student/app/(app)/workout.tsx:89` | exibir instrução/equipamento + botão "Precisa de ajuda com este exercício?" com atribuição/responsabilidade visível |
| Testes | `guardrails.test.ts`, `format.test.ts`, `contracts/index.test.ts` (fixtures ganham id) |

Sem mudanças: `workout_sessions`/RPC, `flows/strategy.ts`, `PlanEditor` (web), `domain-core`.

Texto de atribuição no app (junto ao link do vídeo):

> "Vídeo aberto no YouTube — Canal Leandro Twin. Todos os direitos reservados ao autor.
> Ao tocar, você será levado ao YouTube."

---

## 5. Escopo Pós-MVP — Imagens automáticas (~2-4 dias)

### API validada (2026-08-07)

- Endpoint: `POST https://openrouter.ai/api/v1/images` (Bearer `$OPENROUTER_API_KEY`).
- Catálogo de capacidades: `GET /api/v1/images/models` (parâmetros por modelo).
- Modelo: `google/gemini-3-pro-image` (Nano Banana Pro) — `input_references` 0-14,
  `n=1`, resolução 1K/2K/4K, aspect_ratios 1:1/2:3/3:4/4:3/9:16/16:9/…

### Fluxo

1. Imagem de referência (a que já é gerada em padrão) vira `input_references[0]`
   (define a pessoa: rosto, corpo, vestuário, cenário).
2. Gera o 1º exercício; valida; aprovado vira `input_references[1]` (pose de referência).
3. Replica para os outros 9 exercícios: referências + descriptor do exercício do catálogo.
4. Validação automática por imagem (ver abaixo); falhou ⇒ regenera (máx. ~3 tentativas).
5. Aprovada ⇒ upload (bucket `exercise-media`) + grava `exercises.image_url` +
   linha em `exercise_media` (`license_type = 'generated_own'`, `approved_for_commercial_use = true`).
6. Batch de 10 via manifest (`scripts/exercise-image-manifest.json`).

### Prompt padrão (montado por exercício)

```
[PESSOA] Mesma pessoa exatamente da(s) imagem(ns) de referência: mesmo rosto, corpo,
biótipo atlético (sem exagero), mesmo cabelo/vestuário de academia, mesmo cenário de
academia com fundo levemente desfocado e luz natural lateral. NÃO altere a pessoa.

[EXERCÍCIO] {name} — padrão de movimento: {movement_pattern} · equipamento: {equipment}
· musculatura: {primary_muscles}{secondary_muscles} — snapshot da execução correta no
{fase: meio/alta}, pose clara para ensinar técnica.

[REGRAS] Anatomia realista e correta (1 cabeça, 2 braços, 2 pernas, dedos corretos);
nenhum texto, logotipo ou marca-d'água; nenhum músculo exagerado; nenhum outro rosto em
foco; cena neutra e segura; foco nítido no movimento.

[FORMATO] Fotografia realista, estilo uniforme. Proporção vertical 3:4 (cartão do app).
```

Parâmetros: `aspect_ratio: "3:4"`, `resolution: "2K"`.

### Validação de imagem

1. Determinística: dimensões válidas, tamanho razoável.
2. Visão (modelo multimodal): checklist — mesma pessoa?, anatomia correta?, equipamento
   certo?, sem texto/logo?, enquadramento ok? → passou/falhou + motivo → regenera.
3. Humano: aprovação final da 1ª imagem (referência de qualidade).

### Arquivos (pós-MVP)

- `apps/server/src/ai/image.ts` — client da Image API.
- `apps/server/src/domain/exercise-image.ts` — monta prompt + input_references, valida.
- `scripts/generate-exercise-images.mjs` — orquestra os 10 com `--dry-run` e manifest.
- Bucket `exercise-media` (Supabase Storage) + gravação em `exercises.image_url`/`exercise_media`.
- `packages/contracts` — manifest/status (opcional).

Sem migration nova (estrutura já vem da `0038`).

---

## 6. Estimativa de esforço

| Escopo | Dias |
|---|---|
| Fase 1 — banco (`0038`) | 1,5 |
| Fase 2 — seed curado + vídeos (`0039` + import PDF) | 3-4 |
| Fase 3 — backend de catálogo | 2-3 |
| Fase 4 — IA ancorada + vídeo na UI | 4-5 |
| **MVP total** | **~11-14** |
| Pós-MVP — imagens automáticas | 2-4 |

## 7. Riscos e observações

- Dados de saúde/fitness não podem ser inventados de memória: seed inicial é curadoria
  própria marcada como `fitapp-core`; expansão futura deve usar dataset com licença.
- Vídeos: nunca hospedar/reivindicar; sempre exibir atribuição e transferir responsabilidade.
- `movement_pattern` em enum: adicionar novo padrão exige migration (decisão consciente).
- Ordem de execução: `0038` → `0039` (+ import de vídeos) → backend → IA → UI → testes
  → `db:push` + typecheck + suíte.
