import type { Anamnesis, DietMeal, Plan, Student, WorkoutSession } from '../lib/db.js';
import {
  evaluateAiEligibility, validateGeneratedDiet, validateGeneratedWorkout,
} from '../domain/guardrails.js';
import {
  ageFromBirthDate, macroTargets, totalDailyEnergyExpenditure, type MacroTargets,
} from '../domain/nutrition.js';
import { DomainError } from '../lib/errors.js';
import { resolveOperationId } from './operation-id.js';
import { withProviderReservation } from '../billing/ai-gate.js';
import { logger } from '../lib/logger.js';
import { createPlan } from '../repos/plans.js';
import {
  AiUnavailableError, chatCompletion, isWithinDailyBudget, logGeneration, parseJsonResponse,
} from './client.js';
import {
  DIET_SYSTEM_PROMPT, SUMMARY_SYSTEM_PROMPT, WORKOUT_SYSTEM_PROMPT,
  buildDietPrompt, buildSummaryPrompt, buildWorkoutPrompt, type SummaryFacts,
} from './prompts.js';

/**
 * Geração assistida por IA.
 *
 * O fluxo é sempre o mesmo, e a ordem importa:
 *   guardrails → alvos determinísticos → modelo → validação da saída →
 *   plano em 'pending_review' (nunca 'active')
 *
 * Nenhum plano de IA nasce ativo. Quem ativa é o coach (aluno com professor)
 * ou o próprio aluno avulso, depois de ler o disclaimer.
 */

export interface GeneratedPlanResult {
  plan: Plan;
  generationId: string;
  /** Problemas encontrados na saída do modelo. Vazio = passou limpo. */
  warnings: string[];
}

function requireTargets(student: Student, anamnesis: Anamnesis): MacroTargets {
  if (!anamnesis.weight_kg || !student.height_cm || !student.birth_date || !student.sex) {
    throw new DomainError(
      'Faltam dados básicos (peso, altura, data de nascimento ou sexo) para calcular seu plano. ' +
        'Manda /perfil para completar.',
    );
  }
  const tdee = totalDailyEnergyExpenditure({
    weightKg: anamnesis.weight_kg,
    heightCm: student.height_cm,
    ageYears: ageFromBirthDate(student.birth_date),
    sex: student.sex,
    activityLevel: anamnesis.activity_level ?? 'sedentary',
  });
  return macroTargets(tdee, anamnesis.goal ?? 'maintenance', anamnesis.weight_kg);
}

async function preflight(student: Student, anamnesis: Anamnesis | null) {
  const verdict = evaluateAiEligibility(student, anamnesis);
  if (!verdict.allowed) {
    throw new DomainError(verdict.message ?? 'A geração automática não está liberada para você.');
  }
  if (!(await isWithinDailyBudget())) {
    throw new AiUnavailableError(
      'O limite diário de uso da IA foi atingido. Tente novamente amanhã.',
    );
  }
  return verdict;
}

export async function generateDietPlan(
  student: Student,
  anamnesis: Anamnesis | null,
  opts: { operationId?: string } = {},
): Promise<GeneratedPlanResult> {
  const verdict = await preflight(student, anamnesis);
  const am = anamnesis!;
  const targets = requireTargets(student, am);

  const userPrompt = buildDietPrompt(student, am, targets, verdict.cautions);
  const operationId = resolveOperationId(opts.operationId);
  const result = await withProviderReservation({ studentId: student.id, capability: 'ai_generation', quotaKey: 'diets', units: 1, operationId }, () => chatCompletion(
    [
      { role: 'system', content: DIET_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    { jsonMode: true, temperature: 0.4, operationId },
  ));

  const parsed = parseJsonResponse<{ title?: string; meals?: DietMeal[]; notes?: string }>(
    result.text,
  );

  const content = { meals: parsed.meals ?? [], notes: parsed.notes };
  const warnings = validateGeneratedDiet(
    { target_kcal: targets.kcal, content },
    targets.kcal,
  );

  const generationId = await logGeneration({
    studentId: student.id,
    purpose: 'diet_plan',
    systemPrompt: DIET_SYSTEM_PROMPT,
    userPrompt,
    result,
    guardrailFlags: warnings,
    reviewStatus: 'pending',
  });

  if (warnings.length) {
    logger.warn({ studentId: student.id, warnings }, 'dieta gerada com ressalvas');
  }

  const plan = await createPlan({
    studentId: student.id,
    kind: 'diet',
    title: parsed.title?.slice(0, 120) ?? `Plano alimentar - ${targets.kcal} kcal`,
    content,
    createdBy: 'ai',
    aiGenerationId: generationId,
    targetKcal: targets.kcal,
    targetProteinG: targets.proteinG,
    targetCarbsG: targets.carbsG,
    targetFatG: targets.fatG,
    status: 'pending_review',
  });

  return { plan, generationId, warnings };
}

export async function generateWorkoutPlan(
  student: Student,
  anamnesis: Anamnesis | null,
  opts: { operationId?: string } = {},
): Promise<GeneratedPlanResult> {
  const verdict = await preflight(student, anamnesis);
  const am = anamnesis!;

  const userPrompt = buildWorkoutPrompt(student, am, verdict.cautions);
  const operationId = resolveOperationId(opts.operationId);
  const result = await withProviderReservation({ studentId: student.id, capability: 'ai_generation', quotaKey: 'workouts', units: 1, operationId }, () => chatCompletion(
    [
      { role: 'system', content: WORKOUT_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    { jsonMode: true, temperature: 0.4, operationId },
  ));

  const parsed = parseJsonResponse<{ title?: string; sessions?: WorkoutSession[]; notes?: string }>(
    result.text,
  );

  const content = { sessions: parsed.sessions ?? [], notes: parsed.notes };
  const warnings = validateGeneratedWorkout({ content }, am.training_days_per_week ?? 3);

  const generationId = await logGeneration({
    studentId: student.id,
    purpose: 'workout_plan',
    systemPrompt: WORKOUT_SYSTEM_PROMPT,
    userPrompt,
    result,
    guardrailFlags: warnings,
    reviewStatus: 'pending',
  });

  if (warnings.length) {
    logger.warn({ studentId: student.id, warnings }, 'treino gerado com ressalvas');
  }

  const plan = await createPlan({
    studentId: student.id,
    kind: 'workout',
    title: parsed.title?.slice(0, 120) ?? 'Plano de treino',
    content,
    createdBy: 'ai',
    aiGenerationId: generationId,
    status: 'pending_review',
  });

  return { plan, generationId, warnings };
}

/**
 * Resumo de progresso em linguagem natural.
 *
 * Sem guardrail de elegibilidade: aqui a IA descreve dados que já existem, não
 * prescreve nada. Se não houver dado suficiente, nem chamamos o modelo.
 */
export async function generateProgressSummary(
  facts: SummaryFacts,
  opts: { studentId: string; coachId?: string; operationId?: string },
): Promise<string> {
  if (facts.checkinCount < 3) {
    throw new DomainError(
      'Ainda são poucos check-ins para um resumo com sentido. A partir de 3 eu consigo montar.',
    );
  }
  if (!(await isWithinDailyBudget())) {
    throw new AiUnavailableError('O limite diário de uso da IA foi atingido.');
  }

  const userPrompt = buildSummaryPrompt(facts);
  const operationId = resolveOperationId(opts.operationId);
  const result = await withProviderReservation({ studentId: opts.studentId, coachId: opts.coachId, capability: 'ai_generation', quotaKey: opts.coachId ? 'generations_per_active_student' : 'interactions', units: 1, operationId }, () => chatCompletion(
    [
      { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    { temperature: 0.5, maxTokens: 700, operationId },
  ));

  await logGeneration({
    studentId: opts.studentId ?? null,
    coachId: opts.coachId ?? null,
    purpose: 'progress_summary',
    systemPrompt: SUMMARY_SYSTEM_PROMPT,
    userPrompt,
    result,
    reviewStatus: 'auto_released',
  });

  return result.text.trim();
}
