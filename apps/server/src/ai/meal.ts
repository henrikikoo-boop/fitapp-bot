import { config } from '../config.js';
import { db, unwrap, type Anamnesis, type Student } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { evaluateAiEligibility } from '../domain/guardrails.js';
import { ageAtDate } from '../domain/skinfolds.js';
import { resolveOperationId } from './operation-id.js';
import { withProviderReservation } from '../billing/ai-gate.js';
import { signedPhotoUrl } from '../repos/media.js';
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
 * A IA devolve FAIXAS de kcal/macros — nunca precisão falsa. O custo na classe
 * `gpt-4o-mini` é de frações de centavo por foto; mesmo assim a análise entra
 * na cota `meal_photos` (3 fotos/dia no Full) e no teto mensal por aluno.
 */

export const MEAL_PHOTO_SYSTEM_PROMPT = `Você é um assistente de análise de refeições por foto de um aluno de acompanhamento físico.

Regras:
- Responda somente em JSON, sem preâmbulo, seguindo este contrato:
  detected_items (array de {name, estimated_portion, confidence: low|medium|high}),
  estimated_calories_lo/hi, estimated_protein_g_lo/hi, estimated_carbs_g_lo/hi,
  estimated_fat_g_lo/hi (números), uncertainty_reasons (array), moderation_flags
  (array), needs_clarification (bool), summary (string).
- Estimar nutrição por foto é IMPRECISO: sempre devolva FAIXAS (min/max) e, se
  a foto não permitir estimar (prato turvo, ângulo ruim, embrulhado), use
  needs_clarification: true e amplie a margem.
- Nunca use tom de diagnóstico médico nem recomende tratamento. Se o prato
  parecer fora do padrão alimentar, registre apenas como moderation_flags
  descritiva.
- summary em português, curta e objetiva (1-2 frases).`;

export interface MealPhotoResult {
  analysis: SanitizedMealPhoto;
  warnings: string[];
  generationId: string;
  photoUrl: string | null;
}

async function recordMealPhoto(input: {
  studentId: string;
  generationId: string;
  coachId: string | null;
  photoPath: string;
  analysis: SanitizedMealPhoto;
  warnings: string[];
}): Promise<void> {
  unwrap(
    await db.from('meal_photos').insert({
      student_id: input.studentId,
      ai_generation_id: input.generationId,
      coach_id: input.coachId,
      photo_path: input.photoPath,
      detected_items: input.analysis.detectedItems as unknown as object,
      estimated_calories_lo: input.analysis.estimatedCalories.lo,
      estimated_calories_hi: input.analysis.estimatedCalories.hi,
      estimated_protein_g_lo: input.analysis.estimatedProteinG.lo,
      estimated_protein_g_hi: input.analysis.estimatedProteinG.hi,
      estimated_carbs_g_lo: input.analysis.estimatedCarbsG.lo,
      estimated_carbs_g_hi: input.analysis.estimatedCarbsG.hi,
      estimated_fat_g_lo: input.analysis.estimatedFatG.lo,
      estimated_fat_g_hi: input.analysis.estimatedFatG.hi,
      uncertainty_reasons: input.analysis.uncertaintyReasons,
      moderation_flags: input.analysis.moderationFlags,
      summary: input.analysis.summary,
      guardrail_flags: input.warnings,
      review_status: input.warnings.length ? 'pending' : 'auto_released',
    }).select('id').single(),
  );
}

export async function analyzeMealPhoto(input: {
  student: Student;
  anamnesis: Anamnesis | null;
  storagePath: string;
  operationId?: string;
  coachId?: string;
}): Promise<MealPhotoResult> {
  const { student } = input;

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
        { jsonMode: true, temperature: 0.2, model: config.AI_PHOTO_MODEL, operationId },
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
    coachId: input.coachId ?? null,
    purpose: 'meal_photo',
    systemPrompt: MEAL_PHOTO_SYSTEM_PROMPT,
    userPrompt,
    result,
    guardrailFlags: warnings,
    reviewStatus: warnings.length ? 'pending' : 'auto_released',
    operationId,
    decision: warnings.length ? 'allow_with_warnings' : 'allow',
  });

  await recordMealPhoto({
    studentId: student.id,
    generationId,
    coachId: input.coachId ?? null,
    photoPath: input.storagePath,
    analysis,
    warnings,
  });

  if (warnings.length) {
    logger.warn({ studentId: student.id, warnings }, 'análise de refeição com ressalvas');
  }

  return { analysis, warnings, generationId, photoUrl };
}