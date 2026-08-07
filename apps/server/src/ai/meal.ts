import { config } from '../config.js';
import { db, unwrap, unwrapMaybe, type Anamnesis, type Student } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { evaluateAiEligibility } from '../domain/guardrails.js';
import { ageAtDate } from '../domain/skinfolds.js';
import { resolveOperationId } from './operation-id.js';
import { withProviderReservation } from '../billing/ai-gate.js';
import { signedPhotoUrl } from '../repos/media.js';
import { lookupFoodComposition } from '../repos/food-composition.js';
import { shouldUseEconomyPhotoModel } from '../billing/photo-soft-cap.js';
import { logger } from '../lib/logger.js';
import {
  AiUnavailableError, chatCompletion, contentWithImages, estimateCostUsdMicros,
  isWithinDailyBudget, isWithinStudentMonthlyBudget, logGeneration, parseJsonResponse,
} from './client.js';
import {
  parseMealPhotoOutput, sanitizeMealPhotoOutput, validateMealPhoto,
  type SanitizedMealPhoto,
} from './schemas.js';
import { z } from 'zod';

/**
 * Análise de refeição por foto.
 *
 * A IA devolve FAIXAS de kcal/macros — nunca precisão falsa. O custo por foto
 * (GPT-5.6 Luna) é de frações de centavo; mesmo assim a análise entra na
 * cota `meal_photos` (Essencial e Plus, ver Sprint 3 do plano de execução)
 * e no teto mensal por aluno.
 */

export const MEAL_PHOTO_SYSTEM_PROMPT = `Você é um assistente de análise de refeições por foto de um aluno de acompanhamento físico.

Regras:
- Responda somente em JSON, sem preâmbulo, seguindo este contrato:
  detected_items (array de {name, estimated_portion, confidence: low|medium|high}),
  estimated_calories_lo/hi, estimated_protein_g_lo/hi, estimated_carbs_g_lo/hi,
  estimated_fat_g_lo/hi (números), estimated_micronutrients (objeto opcional
  com fiber_g, sodium_mg, iron_mg, calcium_mg, vitamin_c_mg — só inclua o que
  conseguir estimar com alguma confiança, omita o resto), uncertainty_reasons
  (array), moderation_flags (array), needs_clarification (bool), summary (string).
- Estimar nutrição por foto é IMPRECISO: sempre devolva FAIXAS (min/max) para
  calorias e macros e, se a foto não permitir estimar (prato turvo, ângulo
  ruim, embrulhado), use needs_clarification: true e amplie a margem.
  Micronutrientes são estimativa pontual, não faixa — é um sinal aproximado,
  não uma meta.
- Nunca use tom de diagnóstico médico nem recomende tratamento. Se o prato
  parecer fora do padrão alimentar, registre apenas como moderation_flags
  descritiva.
- summary em português, curta e objetiva (1-2 frases).`;

export interface MealPhotoResult {
  analysis: SanitizedMealPhoto;
  warnings: string[];
  generationId: string;
  photoUrl: string | null;
  /** Id em `meal_photos` — usado pela Etapa 8 pra ligar ao `meal_log`. */
  mealPhotoId?: string;
}

/**
 * Ancora os itens detectados pela visão computacional em dado real da fonte
 * de composição de alimentos, quando existir (repos/food-composition.ts).
 * Best-effort e nunca bloqueia: sem tabela populada (TBCA ainda não
 * importada), toda busca volta vazia e a análise segue só com a estimativa
 * visual — a mesma resposta de hoje, sem regressão.
 */
async function matchFoodComposition(
  items: SanitizedMealPhoto['detectedItems'],
): Promise<Record<string, { source: string; name: string } | null>> {
  const matches = await Promise.all(
    items.map(async (item) => {
      try {
        const [best] = await lookupFoodComposition(item.name, { limit: 1 });
        return best ? { source: best.sourceCode, name: best.name } : null;
      } catch (err) {
        logger.warn({ err, item: item.name }, 'falha ao consultar composição de alimentos — seguindo só com estimativa visual');
        return null;
      }
    }),
  );
  return Object.fromEntries(items.map((item, i) => [item.name, matches[i] ?? null]));
}

async function recordMealPhoto(input: {
  studentId: string;
  generationId: string;
  photoPath: string;
  mediaHash: string | null;
  analysis: SanitizedMealPhoto;
  warnings: string[];
  foodCompositionMatches: Record<string, { source: string; name: string } | null>;
}): Promise<string> {
  const row = unwrap<{ id: string }>(
    await db.from('meal_photos').insert({
      student_id: input.studentId,
      ai_generation_id: input.generationId,
      photo_path: input.photoPath,
      media_hash: input.mediaHash,
      detected_items: input.analysis.detectedItems.map((item) => ({
        ...item,
        foodCompositionMatch: input.foodCompositionMatches[item.name] ?? null,
      })) as unknown as object,
      estimated_calories_lo: input.analysis.estimatedCalories.lo,
      estimated_calories_hi: input.analysis.estimatedCalories.hi,
      estimated_protein_g_lo: input.analysis.estimatedProteinG.lo,
      estimated_protein_g_hi: input.analysis.estimatedProteinG.hi,
      estimated_carbs_g_lo: input.analysis.estimatedCarbsG.lo,
      estimated_carbs_g_hi: input.analysis.estimatedCarbsG.hi,
      estimated_fat_g_lo: input.analysis.estimatedFatG.lo,
      estimated_fat_g_hi: input.analysis.estimatedFatG.hi,
      estimated_micronutrients: input.analysis.estimatedMicronutrients,
      uncertainty_reasons: input.analysis.uncertaintyReasons,
      moderation_flags: input.analysis.moderationFlags,
      summary: input.analysis.summary,
      guardrail_flags: input.warnings,
      review_status: input.warnings.length ? 'pending' : 'auto_released',
    }).select('id').single(),
  );
  return row.id;
}

interface CachedMealPhotoRow {
  id: string;
  ai_generation_id: string | null;
  detected_items: SanitizedMealPhoto['detectedItems'];
  estimated_calories_lo: number; estimated_calories_hi: number;
  estimated_protein_g_lo: number; estimated_protein_g_hi: number;
  estimated_carbs_g_lo: number; estimated_carbs_g_hi: number;
  estimated_fat_g_lo: number; estimated_fat_g_hi: number;
  estimated_micronutrients: Record<string, number>;
  uncertainty_reasons: string[];
  moderation_flags: string[];
  needs_clarification: boolean;
  summary: string;
  guardrail_flags: string[];
}

/**
 * Mesma foto (hash idêntico) já analisada para este aluno: reaproveita o
 * resultado em vez de cobrar a IA/cota de novo (cache.md §4.1). Cobre o
 * caso comum de reenvio por falha de rede ou o usuário mandando a mesma
 * imagem duas vezes.
 */
async function findCachedMealPhoto(studentId: string, mediaHash: string): Promise<MealPhotoResult | null> {
  const row = unwrapMaybe<CachedMealPhotoRow>(
    await db
      .from('meal_photos')
      .select('id, ai_generation_id, detected_items, estimated_calories_lo, estimated_calories_hi, estimated_protein_g_lo, estimated_protein_g_hi, estimated_carbs_g_lo, estimated_carbs_g_hi, estimated_fat_g_lo, estimated_fat_g_hi, estimated_micronutrients, uncertainty_reasons, moderation_flags, summary, guardrail_flags')
      .eq('student_id', studentId)
      .eq('media_hash', mediaHash)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (!row) return null;

  return {
    analysis: {
      detectedItems: row.detected_items,
      estimatedCalories: { lo: row.estimated_calories_lo, hi: row.estimated_calories_hi },
      estimatedProteinG: { lo: row.estimated_protein_g_lo, hi: row.estimated_protein_g_hi },
      estimatedCarbsG: { lo: row.estimated_carbs_g_lo, hi: row.estimated_carbs_g_hi },
      estimatedFatG: { lo: row.estimated_fat_g_lo, hi: row.estimated_fat_g_hi },
      estimatedMicronutrients: row.estimated_micronutrients ?? {},
      uncertaintyReasons: row.uncertainty_reasons,
      moderationFlags: row.moderation_flags,
      needsClarification: false,
      summary: row.summary,
    },
    warnings: row.guardrail_flags,
    generationId: row.ai_generation_id ?? '',
    photoUrl: null,
    mealPhotoId: row.id,
  };
}

export async function analyzeMealPhoto(input: {
  student: Student;
  anamnesis: Anamnesis | null;
  storagePath: string;
  mediaHash?: string | null;
  operationId?: string;
  coachId?: string;
}): Promise<MealPhotoResult> {
  const { student } = input;

  if (input.mediaHash) {
    const cached = await findCachedMealPhoto(student.id, input.mediaHash);
    if (cached) {
      logger.info({ studentId: student.id }, 'foto de refeição repetida — reaproveitando análise já feita');
      return cached;
    }
  }

  const verdict = evaluateAiEligibility(student, input.anamnesis);
  if (!verdict.allowed) {
    throw new DomainError(verdict.message ?? 'A análise de refeição por IA não está liberada para você.');
  }
  if (!(await isWithinDailyBudget())) {
    throw new AiUnavailableError('O limite diário de uso da IA foi atingido. Tente novamente amanhã.');
  }
  const headroom = estimateCostUsdMicros({
    model: config.AI_PHOTO_MODEL,
    promptTokens: 2_800,
    completionTokens: 500,
  });
  if (!(await isWithinStudentMonthlyBudget(student.id, headroom))) {
    throw new AiUnavailableError('O limite mensal de custo de IA do seu plano foi atingido.');
  }

  const photoUrl = await signedPhotoUrl(input.storagePath, 600);
  if (!photoUrl) {
    throw new DomainError('Não consegui acessar sua foto agora. Tenta de novo em instantes.');
  }

  // Soft-cap do Plus (cadia-execution-plan.md §3.2): nunca bloqueia o
  // registro, só troca para o modelo econômico depois de muitas análises
  // completas no mês.
  const useEconomyModel = await shouldUseEconomyPhotoModel(student.id).catch((err) => {
    logger.warn({ err, studentId: student.id }, 'não consegui avaliar o soft-cap de fotos — seguindo com o modelo padrão');
    return false;
  });
  const photoModel = useEconomyModel ? config.AI_PHOTO_MODEL_ECONOMY : config.AI_PHOTO_MODEL;

  const profile = [
    student.sex ? (student.sex === 'female' ? 'sexo feminino' : student.sex === 'male' ? 'sexo masculino' : 'sexo não binário') : 'sexo não informado',
    ageAtDate(student.birth_date) ? `${ageAtDate(student.birth_date)} anos` : 'idade não informada',
  ].join(', ');
  const weight = input.anamnesis?.weight_kg ? `, peso ${input.anamnesis.weight_kg} kg` : '';
  const userPrompt = `Analise esta refeição de um aluno (${profile}${weight}) e estime faixas de kcal e macros.`;

  const operationId = resolveOperationId(input.operationId);
  const result = await withProviderReservation(
    {
      studentId: student.id,
      coachId: input.coachId,
      capability: 'ai_generation',
      quotaKey: 'meal_photos',
      units: 1,
      operationId,
    },
    () =>
      chatCompletion(
        [
          { role: 'system', content: MEAL_PHOTO_SYSTEM_PROMPT },
          { role: 'user', content: contentWithImages(userPrompt, [{ url: photoUrl }]) },
        ],
        { jsonMode: true, temperature: 0.2, model: photoModel, operationId },
      ),
  );

  let parsed;
  try {
    parsed = parseMealPhotoOutput(parseJsonResponse<unknown>(result.text));
  } catch (error) {
    if (error instanceof z.ZodError) throw new AiUnavailableError('A IA devolveu uma análise fora do contrato.', false);
    throw error;
  }
  const analysis = sanitizeMealPhotoOutput(parsed);
  const warnings = validateMealPhoto(analysis);

  const generationId = await logGeneration({
    studentId: student.id,
    purpose: 'meal_photo',
    imageCount: 1,
    systemPrompt: MEAL_PHOTO_SYSTEM_PROMPT,
    userPrompt,
    result,
    guardrailFlags: warnings,
    reviewStatus: warnings.length ? 'pending' : 'auto_released',
    operationId,
    decision: warnings.length ? 'allow_with_warnings' : 'allow',
  });

  const foodCompositionMatches = await matchFoodComposition(analysis.detectedItems);

  const mealPhotoId = await recordMealPhoto({
    studentId: student.id,
    generationId,
    photoPath: input.storagePath,
    mediaHash: input.mediaHash ?? null,
    analysis,
    warnings,
    foodCompositionMatches,
  });

  if (warnings.length) {
    logger.warn({ studentId: student.id, warnings }, 'análise de refeição com ressalvas');
  }

  return { analysis, warnings, generationId, photoUrl, mealPhotoId };
}