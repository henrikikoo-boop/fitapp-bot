import type { Anamnesis, Checkin, Measurement, Plan, Student } from '../lib/db.js';

/**
 * Contexto factual do Coach IA para ajustar um plano.
 *
 * Só entram dados que já existem (plano anterior, check-ins, peso) — nada de
 * suposição. É um texto curto anexado ao prompt dos geradores quando o aluno
 * pede ajuste (/ajustar); o gerador decide como reagir, e o aceite continua
 * sendo manual (plan:accept).
 */

export function buildAdaptationContext(input: {
  student: Student;
  anamnesis: Anamnesis | null;
  kind: 'diet' | 'workout';
  currentPlan: Plan | null;
  checkins: Checkin[];
  measurements: Measurement[];
}): string {
  const lines: string[] = [];

  if (input.currentPlan) {
    lines.push(
      `- Plano de ${input.kind} anterior (versão ${input.currentPlan.version}): ${input.currentPlan.title || 'sem título'}.`,
    );
  } else {
    lines.push(`- Sem plano de ${input.kind} anterior ativo: gere do zero.`);
  }

  const recent = input.checkins.slice(0, 14);
  if (recent.length) {
    lines.push('- Últimos check-ins (mais recente primeiro):');
    for (const c of recent) {
      const diet = c.diet_adherence_pct !== null ? `${c.diet_adherence_pct}%` : '?';
      const training = c.workout_completed === null ? 'descanso' : c.workout_completed ? 'treinou' : 'não treinou';
      lines.push(`  - dia ${c.reference_date}: aderência dieta ${diet}, treino ${training}, energia ${c.energy_level ?? '?'}/5`);
    }
  } else {
    lines.push('- Sem check-ins recentes: baseie o ajuste só na anamnese.');
  }

  const weights = input.measurements
    .filter((m): m is Measurement & { weight_kg: number } => m.weight_kg !== null)
    .slice(0, 2);
  const latestWeight = weights[0];
  const previousWeight = weights[1];
  if (latestWeight && previousWeight) {
    const delta = Number((latestWeight.weight_kg - previousWeight.weight_kg).toFixed(1));
    lines.push(`- Peso: ${latestWeight.weight_kg} kg (Δ ${delta > 0 ? '+' : ''}${delta} kg vs. registro anterior).`);
  } else if (latestWeight) {
    lines.push(`- Peso: ${latestWeight.weight_kg} kg.`);
  }

  const am = input.anamnesis;
  if (am) {
    lines.push(
      `- Anamnese: peso ${am.weight_kg ?? '?'} kg, objetivo ${am.goal ?? '?'}, atividade ${am.activity_level ?? '?'}, treina ${am.training_days_per_week ?? '?'}x/semana.`,
    );
  }

  lines.push('- Ajuste para melhorar ADERÊNCIA e progresso, sem mudar o objetivo do aluno.');
  return lines.join('\n');
}
