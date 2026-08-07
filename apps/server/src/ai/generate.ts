import { db, unwrapMaybe, type Anamnesis, type Plan, type Student } from '../lib/db.js';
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
  AiUnavailableError, chatCompletion, isWithinDailyBudget, isWithinStudentMonthlyBudget, logGeneration, parseJsonResponse,
} from './client.js';
import { parseDietOutput, parseWorkoutOutput, sanitizeDietOutput, sanitizeWorkoutOutput } from './schemas.js';
import { recordAiEvent } from '../repos/ai-audit.js';
import { z } from 'zod';
import {
  DIET_SYSTEM_PROMPT, SUMMARY_SYSTEM_PROMPT, WORKOUT_SYSTEM_PROMPT,
  buildDietPrompt, buildSummaryPrompt, buildWorkoutPrompt, type SummaryFacts,
} from './prompts.js';
import { catalogIsEmpty, getExercisesByIds, listExerciseCandidates, type Exercise } from '../repos/exercises.js';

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

type GenerationOptions = { operationId?: string; coachId?: string; adaptationContext?: string };

async function findIdempotentPlan(studentId: string, purpose: 'diet_plan' | 'workout_plan', operationId: string): Promise<GeneratedPlanResult | null> {
  const generation = unwrapMaybe<{ id: string; guardrail_flags: string[] }>(await db.from('ai_generations')
    .select('id, guardrail_flags').eq('student_id', studentId).eq('purpose', purpose).eq('operation_id', operationId).maybeSingle());
  if (!generation) return null;
  const plan = unwrapMaybe<Plan>(await db.from('plans').select('*').eq('ai_generation_id', generation.id).maybeSingle());
  return plan ? { plan, generationId: generation.id, warnings: generation.guardrail_flags ?? [] } : null;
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
  if (!(await isWithinStudentMonthlyBudget(student.id))) {
    throw new AiUnavailableError(
      'O limite mensal de custo de IA do seu plano foi atingido. Ele renova no próximo ciclo.',
    );
  }
  return verdict;
}

export async function generateDietPlan(
  student: Student,
  anamnesis: Anamnesis | null,
  opts: GenerationOptions = {},
): Promise<GeneratedPlanResult> {
  const verdict = await preflight(student, anamnesis);
  const am = anamnesis!;
  const targets = requireTargets(student, am);

const basePrompt = buildDietPrompt(student, am, targets, verdict.cautions);
  const userPrompt = opts.adaptationContext
    ? `${basePrompt}\n\nCONTEXTO DE AJUSTE (Coach IA):\n${opts.adaptationContext}`
    : basePrompt;
  const operationId = resolveOperationId(opts.operationId);
  const existing = await findIdempotentPlan(student.id, 'diet_plan', operationId);
  if (existing) return existing;
  const result = await withProviderReservation({ studentId: student.id, coachId: opts.coachId, capability: 'ai_generation', quotaKey: opts.coachId ? 'generations_per_active_student' : 'diets', units: 1, operationId }, () => chatCompletion(
    [
      { role: 'system', content: DIET_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    { jsonMode: true, temperature: 0.4, operationId },
  ));

  let parsed: ReturnType<typeof parseDietOutput>;
  try {
    parsed = parseDietOutput(parseJsonResponse<unknown>(result.text));
  } catch (error) {
    if (error instanceof z.ZodError) throw new AiUnavailableError('A IA devolveu uma dieta fora do contrato.', false);
    throw error;
  }
  const content = sanitizeDietOutput(parsed);
  const warnings = validateGeneratedDiet(
    { target_kcal: targets.kcal, content },
    targets.kcal,
    [...am.food_allergies, ...am.dietary_restrictions],
  );

  const modelKcal = parsed.meals.flatMap((meal) => meal.items).reduce((sum, item) => sum + (item.kcal ?? 0), 0);
  if (modelKcal > 0 && Math.abs(modelKcal - targets.kcal) / targets.kcal > 0.25) warnings.push('calorias suspeitas: valores do modelo ignorados');

  const generationId = await logGeneration({
    studentId: student.id,
    purpose: 'diet_plan',
    systemPrompt: DIET_SYSTEM_PROMPT,
    userPrompt,
    result,
    guardrailFlags: warnings,
    reviewStatus: 'pending',
    operationId,
    decision: warnings.some((warning) => warning.includes('absolute restriction')) ? 'reject_output' : 'allow_with_warnings',
  });

  if (warnings.length) {
    logger.warn({ studentId: student.id, warnings }, 'dieta gerada com ressalvas');
  }

  if (warnings.some((warning) => warning.includes('absolute restriction'))) {
    throw new DomainError('A IA devolveu um alimento incompatível com uma alergia ou restrição absoluta. Nenhum plano foi publicado.');
  }

  const plan = await createPlan({
    studentId: student.id,
    kind: 'diet',
    title: parsed.title?.slice(0, 120) ?? `Plano alimentar - ${targets.kcal} kcal`,
    content,
    createdBy: 'ai',
    aiGenerationId: generationId,
    aiOriginalContent: content,
    targetKcal: targets.kcal,
    targetProteinG: targets.proteinG,
    targetCarbsG: targets.carbsG,
    targetFatG: targets.fatG,
    status: 'pending_review',
  });

  await recordAiEvent({ generationId, planId: plan.id, actorKind: opts.coachId ? 'coach' : 'system', actorId: opts.coachId ?? null, eventType: 'generated', operationId, metadata: { warnings: warnings.length } });

  return { plan, generationId, warnings };
}

/** `id | Nome (músculo, equipamento)` por linha — compacto o bastante pra caber no prompt sem estourar contexto. */
function formatExerciseCandidates(candidates: readonly Exercise[]): string {
  return candidates
    .map((ex) => `${ex.id} | ${ex.name} (${ex.primaryMuscle ?? '—'}${ex.equipment.length ? ', ' + ex.equipment.join('/') : ''})`)
    .join('\n');
}

export async function generateWorkoutPlan(
  student: Student,
  anamnesis: Anamnesis | null,
  opts: GenerationOptions = {},
): Promise<GeneratedPlanResult> {
  const verdict = await preflight(student, anamnesis);
  const am = anamnesis!;

  // Etapa 5, Fase 4: geração ancorada no catálogo — sem exercício nenhum
  // cadastrado, a IA não tem candidato pra escolher e inventaria exercício
  // livre, exatamente o que essa fase existe pra evitar. Bloqueia cedo com
  // mensagem clara em vez de deixar a IA inventar silenciosamente.
  if (await catalogIsEmpty()) {
    throw new DomainError('O catálogo de exercícios ainda não está pronto — geração de treino temporariamente indisponível.');
  }
  const candidates = await listExerciseCandidates({ limit: 200 });
  const candidatesById = new Map(candidates.map((ex) => [ex.id, ex]));

  const baseWorkoutPrompt = buildWorkoutPrompt(student, am, verdict.cautions, formatExerciseCandidates(candidates));
  const userPrompt = opts.adaptationContext
    ? `${baseWorkoutPrompt}\n\nCONTEXTO DE AJUSTE (Coach IA):\n${opts.adaptationContext}`
    : baseWorkoutPrompt;
  const operationId = resolveOperationId(opts.operationId);
  const existing = await findIdempotentPlan(student.id, 'workout_plan', operationId);
  if (existing) return existing;
  const result = await withProviderReservation({ studentId: student.id, coachId: opts.coachId, capability: 'ai_generation', quotaKey: opts.coachId ? 'generations_per_active_student' : 'workouts', units: 1, operationId }, () => chatCompletion(
    [
      { role: 'system', content: WORKOUT_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    { jsonMode: true, temperature: 0.4, operationId },
  ));

  let parsed: ReturnType<typeof parseWorkoutOutput>;
  try {
    parsed = parseWorkoutOutput(parseJsonResponse<unknown>(result.text));
  } catch (error) {
    if (error instanceof z.ZodError) throw new AiUnavailableError('A IA devolveu um treino fora do contrato.', false);
    throw error;
  }

  // Todo exercise_id precisa vir da lista de candidatos — a IA foi
  // instruída a nunca inventar um, mas a validação é o que garante isso de
  // verdade. Falha aqui é rara e sempre retryable (o aluno tenta de novo).
  for (const session of parsed.sessions) {
    for (const exercise of session.exercises) {
      if (!candidatesById.has(exercise.exercise_id)) {
        throw new AiUnavailableError('A IA escolheu um exercício fora do catálogo. Tenta gerar de novo.', true);
      }
    }
  }

  const content = sanitizeWorkoutOutput(parsed);
  // Enriquece com dado do catálogo (nome oficial, equipamento, instrução,
  // vídeo) — sobrescreve o `name` que a IA ecoou, pra nunca divergir do
  // catálogo real mesmo se o modelo escrever o nome um pouco diferente.
  for (const session of content.sessions) {
    for (const exercise of session.exercises as Array<Record<string, unknown>>) {
      const catalogExercise = candidatesById.get(exercise.exercise_id as string);
      if (!catalogExercise) continue;
      exercise.name = catalogExercise.name;
      exercise.equipment = catalogExercise.equipment;
      exercise.instructions = catalogExercise.instructions;
      if (catalogExercise.videoUrl) exercise.video_url = catalogExercise.videoUrl;
    }
  }

  const warnings = validateGeneratedWorkout({ content }, am.training_days_per_week ?? 3, am.injuries);

  const generationId = await logGeneration({
    studentId: student.id,
    purpose: 'workout_plan',
    systemPrompt: WORKOUT_SYSTEM_PROMPT,
    userPrompt,
    result,
    guardrailFlags: warnings,
    reviewStatus: 'pending',
    operationId,
    decision: warnings.length ? 'allow_with_warnings' : 'allow',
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
    aiOriginalContent: content,
    status: 'pending_review',
  });

  await recordAiEvent({ generationId, planId: plan.id, actorKind: opts.coachId ? 'coach' : 'system', actorId: opts.coachId ?? null, eventType: 'generated', operationId, metadata: { warnings: warnings.length } });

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
  if (!(await isWithinStudentMonthlyBudget(opts.studentId))) {
    throw new AiUnavailableError(
      'O limite mensal de custo de IA do seu plano foi atingido. Ele renova no próximo ciclo.',
    );
  }

  const userPrompt = buildSummaryPrompt(facts);
  const operationId = resolveOperationId(opts.operationId);
  const result = await withProviderReservation({ studentId: opts.studentId, coachId: opts.coachId, capability: 'ai_generation', quotaKey: opts.coachId ? 'generations_per_active_student' : 'ai_chat', units: 1, operationId }, () => chatCompletion(
    [
      { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    { temperature: 0.5, maxTokens: 700, operationId },
  ));

  await logGeneration({
    studentId: opts.studentId ?? null,
    purpose: 'progress_summary',
    systemPrompt: SUMMARY_SYSTEM_PROMPT,
    userPrompt,
    result,
    reviewStatus: 'auto_released',
  });

  return result.text.trim();
}
