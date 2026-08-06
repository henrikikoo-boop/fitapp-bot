import { config } from '../config.js';
import { db, unwrap, type Anamnesis, type Checkin, type Plan, type Student } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { evaluateAiEligibility } from '../domain/guardrails.js';
import { resolveOperationId } from './operation-id.js';
import { withProviderReservation } from '../billing/ai-gate.js';
import {
  AiUnavailableError, chatCompletion, estimateCostUsdMicros,
  isWithinDailyBudget, isWithinStudentMonthlyBudget, logGeneration, parseJsonResponse,
} from './client.js';
import {
  parseSecondOpinionOutput, sanitizeSecondOpinionOutput, validateSecondOpinion,
  type SanitizedSecondOpinion,
} from './schemas.js';
import { z } from 'zod';

/**
 * Segunda opinião de IA sobre o plano ativo (dieta ou treino).
 *
 * Custo na classe texto (Hy3) é de frações de centavo; mesmo assim entra na
 * cota `second_opinions` (2/mês no Full) — a 2ª opinião é um recurso de
 * segurança/confiança, não um consumo irrestrito. Qualquer veredito
 * "preocupante" vai para revisão humana, nunca direto ao aluno como fato.
 */

export const SECOND_OPINION_SYSTEM_PROMPT = `Você é um segundo par de olhos na revisão de um plano de dieta ou treino de um aluno de acompanhamento físico.

Regras:
- Responda somente em JSON, sem preâmbulo, seguindo este contrato:
  overall_assessment ("on_track"|"needs_tweaks"|"concerning"), strengths (array),
  concerns (array), suggested_adjustments (array), summary (string).
- Você analisa o plano junto do contexto (anamnese + aderência dos últimos
  check-ins) e aponta riscos práticos de aderência, lacunas e ajustes — sempre
  em português, curto e objetivo.
- Você NUNCA prescreve nem diagnostica: sugerir ajustes é ok, recomendar
  tratamento não. Se algo parecer clinicamente relevante, registre em concerns
  e sugira validar com o profissional responsável.
- Use "concerning" apenas para problemas sérios de segurança/adequação.
- summary: 1-3 frases, em português.`;

export interface SecondOpinionResult {
  opinion: SanitizedSecondOpinion;
  warnings: string[];
  generationId: string;
}

async function recordSecondOpinion(input: {
  studentId: string;
  generationId: string;
  coachId: string | null;
  planId: string | null;
  kind: 'diet' | 'workout';
  opinion: SanitizedSecondOpinion;
  warnings: string[];
}): Promise<void> {
  unwrap(
    await db.from('second_opinions').insert({
      student_id: input.studentId,
      ai_generation_id: input.generationId,
      coach_id: input.coachId,
      plan_id: input.planId,
      kind: input.kind,
      overall_assessment: input.opinion.overall,
      strengths: input.opinion.strengths,
      concerns: input.opinion.concerns,
      suggested_adjustments: input.opinion.suggestedAdjustments,
      summary: input.opinion.summary,
      guardrail_flags: input.warnings,
      review_status: input.warnings.length ? 'pending' : 'auto_released',
    }).select('id').single(),
  );
}

function planToContext(plan: Plan): string {
  const title = plan.title ? `Título: ${plan.title}` : '';
  const targets = [
    plan.target_kcal ? `${plan.target_kcal} kcal` : null,
    plan.target_protein_g ? `${plan.target_protein_g} g proteína` : null,
    plan.target_carbs_g ? `${plan.target_carbs_g} g carbo` : null,
    plan.target_fat_g ? `${plan.target_fat_g} g gordura` : null,
  ].filter(Boolean).join(' | ');
  const content = JSON.stringify(plan.content ?? {});
  return [title, targets ? `Alvos: ${targets}` : '', `Conteúdo: ${content.slice(0, 6000)}`]
    .filter(Boolean)
    .join('\n');
}

export async function generateSecondOpinion(input: {
  student: Student;
  anamnesis: Anamnesis | null;
  plan: Plan;
  kind: 'diet' | 'workout';
  recentCheckins: Checkin[];
  operationId?: string;
  coachId?: string;
}): Promise<SecondOpinionResult> {
  const { student, plan } = input;

  const verdict = evaluateAiEligibility(student, input.anamnesis);
  if (!verdict.allowed) {
    throw new DomainError(verdict.message ?? 'A segunda opinião de IA não está liberada para você.');
  }
  if (!(await isWithinDailyBudget())) {
    throw new AiUnavailableError('O limite diário de uso da IA foi atingido. Tente novamente amanhã.');
  }
  const headroom = estimateCostUsdMicros({ promptTokens: 4_000, completionTokens: 800 });
  if (!(await isWithinStudentMonthlyBudget(student.id, headroom))) {
    throw new AiUnavailableError('O limite mensal de custo de IA do seu plano foi atingido.');
  }

  const adherence = input.recentCheckins.length
    ? input.recentCheckins
        .slice(-14)
        .map((c) => `dia ${c.reference_date}: dieta ${c.diet_adherence_pct ?? '?'}%, treino ${c.workout_completed === null ? 'descanso' : c.workout_completed ? 'sim' : 'não'}`)
        .join('\n')
    : 'sem check-ins recentes';
  const userPrompt = [
    `Plano de ${input.kind === 'diet' ? 'DIETA' : 'TREINO'} do aluno (${student.sex ?? 'sexo não informado'}, ${student.birth_date ?? 'idade não informada'}):`,
    planToContext(plan),
    '',
    'Contexto do aluno:',
    input.anamnesis
      ? `peso ${input.anamnesis.weight_kg ?? '?'} kg, objetivo ${input.anamnesis.goal ?? '?'}, atividade ${input.anamnesis.activity_level ?? '?'}, treina ${input.anamnesis.training_days_per_week ?? '?'}x/semana`
      : 'sem anamnese completa',
    '',
    'Aderência (últimos 14 dias):',
    adherence,
    '',
    'Faça a revisão crítica deste plano.',
  ].join('\n');

  const operationId = resolveOperationId(input.operationId);
  const result = await withProviderReservation(
    {
      studentId: student.id,
      coachId: input.coachId,
      capability: 'ai_generation',
      quotaKey: 'second_opinions',
      units: 1,
      operationId,
    },
    () =>
      chatCompletion(
        [
          { role: 'system', content: SECOND_OPINION_SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        { jsonMode: true, temperature: 0.3, operationId },
      ),
  );

  let parsed;
  try {
    parsed = parseSecondOpinionOutput(parseJsonResponse<unknown>(result.text));
  } catch (error) {
    if (error instanceof z.ZodError) throw new AiUnavailableError('A IA devolveu uma revisão fora do contrato.', false);
    throw error;
  }
  const opinion = sanitizeSecondOpinionOutput(parsed);
  const warnings = validateSecondOpinion(opinion);

  const generationId = await logGeneration({
    studentId: student.id,
    coachId: input.coachId ?? null,
    purpose: 'second_opinion',
    systemPrompt: SECOND_OPINION_SYSTEM_PROMPT,
    userPrompt,
    result,
    guardrailFlags: warnings,
    reviewStatus: warnings.length ? 'pending' : 'auto_released',
    operationId,
    decision: warnings.length ? 'allow_with_warnings' : 'allow',
  });

  await recordSecondOpinion({
    studentId: student.id,
    generationId,
    coachId: input.coachId ?? null,
    planId: plan.id,
    kind: input.kind,
    opinion,
    warnings,
  });

  return { opinion, warnings, generationId };
}