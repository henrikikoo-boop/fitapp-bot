import {
  aiBodyAssessmentSchema,
  aiDietOutputSchema,
  aiMealPhotoSchema,
  aiSecondOpinionSchema,
  aiWorkoutOutputSchema,
  type AiBodyAssessment,
  type AiDietOutput,
  type AiMealPhoto,
  type AiSecondOpinion,
  type AiWorkoutOutput,
} from '@fitapp/contracts';
import { ensureMealSlotKeys } from '../domain/meal-slots.js';

/**
 * The LLM is only allowed to choose descriptive items. Numeric nutrition
 * fields returned by a provider are intentionally discarded: the authoritative
 * calorie and macro values live in the deterministic target columns.
 */

export function parseDietOutput(value: unknown): AiDietOutput {
  return aiDietOutputSchema.parse(value);
}

export function sanitizeDietOutput(output: AiDietOutput) {
  const meals = ensureMealSlotKeys(output.meals).map((meal) => ({
    name: meal.name,
    slot_key: meal.slot_key,
    ...(meal.time ? { time: meal.time } : {}),
    items: meal.items.map((item) => ({ food: item.food, qty: item.qty, unit: item.unit })),
    ...(meal.notes ? { notes: meal.notes } : {}),
  }));
  return {
    meals,
    ...(output.notes ? { notes: output.notes } : {}),
  };
}

export function parseWorkoutOutput(value: unknown): AiWorkoutOutput {
  return aiWorkoutOutputSchema.parse(value);
}

export function sanitizeWorkoutOutput(output: AiWorkoutOutput) {
  return {
    sessions: output.sessions.map((session) => ({
      day: session.day,
      focus: session.focus,
      exercises: session.exercises.map((exercise) => ({
        // exercise_id sobrevive ao sanitize (Etapa 5, Fase 4) — é o que
        // permite o registro de treino por série (Etapa 7) e o app do aluno
        // referenciarem o exercício real do catálogo, não só o nome em
        // texto. generate.ts revalida e enriquece contra o catálogo logo
        // depois — aqui só preserva o que a IA devolveu no formato esperado.
        exercise_id: exercise.exercise_id,
        name: exercise.name,
        sets: exercise.sets,
        reps: exercise.reps,
        ...(exercise.rest_s === undefined ? {} : { rest_s: exercise.rest_s }),
        ...(exercise.notes ? { notes: exercise.notes } : {}),
      })),
    })),
    ...(output.notes ? { notes: output.notes } : {}),
  };
}

export function parseBodyAssessmentOutput(value: unknown): AiBodyAssessment {
  return aiBodyAssessmentSchema.parse(value);
}

export type SanitizedBodyAssessment = ReturnType<typeof sanitizeBodyAssessmentOutput>;

/**
 * Normaliza a avaliação visual. O percentual estimado por foto nunca ganha
 * precisão além de um decimal e é descartado fora da janela fisiologicamente
 * plausível (o modelo pode superestimar muito na foto).
 */
export function sanitizeBodyAssessmentOutput(output: AiBodyAssessment): {
  estimatedBodyFatPct: number | null;
  confidence: AiBodyAssessment['confidence'];
  suspiciousPhoto: boolean;
  postureNotes: string | null;
  distributionNotes: string | null;
  redFlags: string[];
  summary: string;
} {
  const raw = output.estimated_body_fat_pct;
  const plausible = raw !== null && raw >= 3 && raw <= 60;
  return {
    estimatedBodyFatPct: plausible ? Math.round(raw * 10) / 10 : null,
    confidence: output.confidence,
    suspiciousPhoto: output.suspicious_photo,
    postureNotes: output.posture_notes?.trim() ? output.posture_notes.trim() : null,
    distributionNotes: output.distribution_notes?.trim() ? output.distribution_notes.trim() : null,
    redFlags: output.red_flags.slice(0, 10),
    summary: output.summary.trim(),
  };
}

/**
 * Guardrails da avaliação por foto. Estimativa visual é dado de apoio, não é
 * medição: toda saída com confiança baixa, foto suspeita ou flags de alerta
 * vai para revisão humana antes de aparecer para o aluno como fato.
 */
export function validateBodyAssessment(assessment: ReturnType<typeof sanitizeBodyAssessmentOutput>): string[] {
  const warnings: string[] = [];
  if (assessment.confidence === 'low') warnings.push('confiança baixa na estimativa');
  if (assessment.suspiciousPhoto) warnings.push('foto inadequada para estimativa');
  if (assessment.estimatedBodyFatPct === null) warnings.push('sem percentual estimado (fotos insuficientes)');
  if (assessment.redFlags.length > 0) warnings.push(`indicadores de alerta: ${assessment.redFlags.length}`);
  if (assessment.estimatedBodyFatPct !== null && (assessment.estimatedBodyFatPct < 3 || assessment.estimatedBodyFatPct > 60)) {
    warnings.push('percentual fora da faixa plausível');
  }
  return warnings;
}

export function parseMealPhotoOutput(value: unknown): AiMealPhoto {
  return aiMealPhotoSchema.parse(value);
}

export type SanitizedMealPhoto = ReturnType<typeof sanitizeMealPhotoOutput>;

/**
 * Normaliza a análise de refeição para persistência/resposta. A IA entrega
 * FAIXAS; aqui garantimos ordem (lo <= hi), limites superiores defensivos e
 * campos de texto sanitizados — nunca precisão falsa.
 */
export function sanitizeMealPhotoOutput(output: AiMealPhoto): {
  detectedItems: { name: string; estimatedPortion: string; confidence: AiMealPhoto['detected_items'][number]['confidence'] }[];
  estimatedCalories: { lo: number; hi: number };
  estimatedProteinG: { lo: number; hi: number };
  estimatedCarbsG: { lo: number; hi: number };
  estimatedFatG: { lo: number; hi: number };
  estimatedMicronutrients: Record<string, number>;
  uncertaintyReasons: string[];
  moderationFlags: string[];
  needsClarification: boolean;
  summary: string;
} {
  const pair = (lo: number, hi: number, cap: number) => ({
    lo: Math.max(0, Math.min(lo, hi, cap)),
    hi: Math.max(0, Math.min(Math.max(lo, hi), cap)),
  });
  return {
    detectedItems: output.detected_items.map((item) => ({
      name: item.name,
      estimatedPortion: item.estimated_portion,
      confidence: item.confidence,
    })),
    estimatedCalories: pair(output.estimated_calories_lo, output.estimated_calories_hi, 5000),
    estimatedProteinG: pair(output.estimated_protein_g_lo, output.estimated_protein_g_hi, 500),
    estimatedCarbsG: pair(output.estimated_carbs_g_lo, output.estimated_carbs_g_hi, 1000),
    estimatedFatG: pair(output.estimated_fat_g_lo, output.estimated_fat_g_hi, 500),
    estimatedMicronutrients: Object.fromEntries(
      Object.entries(output.estimated_micronutrients).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)),
    ) as Record<string, number>,
    uncertaintyReasons: output.uncertainty_reasons.slice(0, 10),
    moderationFlags: output.moderation_flags.slice(0, 10),
    needsClarification: output.needs_clarification,
    summary: output.summary.trim(),
  };
}

/**
 * Guardrails da análise de refeição: marca para revisão quando o modelo pede
 * esclarecimento, sinaliza moderação ou tem confiança baixa — nunca exibe
 * precisão falsa. Não bloqueia a resposta por si só.
 */
export function validateMealPhoto(assessment: ReturnType<typeof sanitizeMealPhotoOutput>): string[] {
  const warnings: string[] = [];
  if (assessment.needsClarification) warnings.push('refeição ambígua: pede esclarecimento do aluno');
  if (assessment.moderationFlags.length > 0) warnings.push(`alerta de moderação: ${assessment.moderationFlags.length}`);
  if (assessment.detectedItems.length > 0 && assessment.detectedItems.every((item) => item.confidence === 'low')) {
    warnings.push('confiança baixa: a foto não permite identificar os alimentos');
  }
  if (assessment.estimatedCalories.hi > 4000) warnings.push('calorias fora da faixa plausível para uma refeição');
  return warnings;
}

export function parseSecondOpinionOutput(value: unknown): AiSecondOpinion {
  return aiSecondOpinionSchema.parse(value);
}

export type SanitizedSecondOpinion = ReturnType<typeof sanitizeSecondOpinionOutput>;

/** Normaliza a 2ª opinião para persistência/resposta (trim + máximos). */
export function sanitizeSecondOpinionOutput(output: AiSecondOpinion): {
  overall: AiSecondOpinion['overall_assessment'];
  strengths: string[];
  concerns: string[];
  suggestedAdjustments: string[];
  summary: string;
} {
  return {
    overall: output.overall_assessment,
    strengths: output.strengths.slice(0, 8),
    concerns: output.concerns.slice(0, 8),
    suggestedAdjustments: output.suggested_adjustments.slice(0, 8),
    summary: output.summary.trim(),
  };
}

/**
 * Guardrails da 2ª opinião: avaliação "preocupante" nunca chega ao aluno como
 * fato — vai para revisão do profissional.
 */
export function validateSecondOpinion(assessment: ReturnType<typeof sanitizeSecondOpinionOutput>): string[] {
  if (assessment.overall !== 'concerning') return [];
  return ['avaliação "preocupante": precisa revisão profissional antes de aparecer como veredito'];
}

