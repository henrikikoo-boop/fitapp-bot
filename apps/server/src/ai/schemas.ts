import {
  aiBodyAssessmentSchema,
  aiDietOutputSchema,
  aiWorkoutOutputSchema,
  type AiBodyAssessment,
  type AiDietOutput,
  type AiWorkoutOutput,
} from '@fitapp/contracts';

/**
 * The LLM is only allowed to choose descriptive items. Numeric nutrition
 * fields returned by a provider are intentionally discarded: the authoritative
 * calorie and macro values live in the deterministic target columns.
 */
export function parseDietOutput(value: unknown): AiDietOutput {
  return aiDietOutputSchema.parse(value);
}

export function sanitizeDietOutput(output: AiDietOutput) {
  return {
    meals: output.meals.map((meal) => ({
      name: meal.name,
      ...(meal.time ? { time: meal.time } : {}),
      items: meal.items.map((item) => ({ food: item.food, qty: item.qty, unit: item.unit })),
      ...(meal.notes ? { notes: meal.notes } : {}),
    })),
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

