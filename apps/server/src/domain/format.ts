import type { DietMeal, Measurement, Plan, SkinfoldAssessment, WorkoutSession } from '../lib/db.js';
import type { ProgressStats } from '../repos/tracking.js';
import { calculateBodyComposition } from './body-composition.js';

/** Telegram corta mensagem em 4096 caracteres; deixamos folga para o rodapé. */
const MAX_CHAT_CHARS = 3500;

export function formatDietPlan(plan: Plan): string {
  const content = plan.content as { meals?: DietMeal[]; notes?: string };
  const meals = content.meals ?? [];

  const lines: string[] = [`*${plan.title}*`, ''];

  if (plan.target_kcal) {
    lines.push(
      `🎯 ${plan.target_kcal} kcal · P ${plan.target_protein_g ?? '-'}g · ` +
        `C ${plan.target_carbs_g ?? '-'}g · G ${plan.target_fat_g ?? '-'}g`,
      '',
    );
  }

  for (const meal of meals) {
    lines.push(`*${meal.time ? `${meal.time} — ` : ''}${meal.name}*`);
    for (const item of meal.items ?? []) {
      const kcal = item.kcal ? ` _(${item.kcal} kcal)_` : '';
      lines.push(`• ${item.qty} ${item.unit} de ${item.food}${kcal}`);
    }
    if (meal.notes) lines.push(`_${meal.notes}_`);
    lines.push('');
  }

  if (content.notes) lines.push('📝 *Orientações*', content.notes);

  return truncate(lines.join('\n'));
}

export function formatWorkoutPlan(plan: Plan): string {
  const content = plan.content as { sessions?: WorkoutSession[]; notes?: string };
  const sessions = content.sessions ?? [];

  const lines: string[] = [`*${plan.title}*`, ''];

  for (const session of sessions) {
    lines.push(`*${session.day}* — ${session.focus}`);
    for (const ex of session.exercises ?? []) {
      const rest = ex.rest_s ? ` · ${ex.rest_s}s descanso` : '';
      lines.push(`• ${ex.name} — ${ex.sets}x${ex.reps}${rest}`);
      if (ex.notes) lines.push(`  _${ex.notes}_`);
    }
    lines.push('');
  }

  if (content.notes) lines.push('📝 *Orientações*', content.notes);

  return truncate(lines.join('\n'));
}

export function formatProgress(
  stats: ProgressStats,
  periodDays: number,
  details: {
    latestMeasurement?: Measurement | null;
    previousMeasurement?: Measurement | null;
    latestSkinfold?: SkinfoldAssessment | null;
  } = {},
): string {
  const lines = [
    `📊 *Seu progresso — últimos ${periodDays} dias*`,
    '',
    `Check-ins: *${stats.checkinCount}* (${stats.adherenceRatePct}% dos dias)`,
    `Sequência atual: *${stats.currentStreakDays}* ${stats.currentStreakDays === 1 ? 'dia' : 'dias'}`,
    `Treinos concluídos: *${stats.workoutsCompleted}*`,
  ];

  if (stats.avgDietAdherencePct !== null) {
    lines.push(`Aderência média à dieta: *${stats.avgDietAdherencePct}%*`);
  }

  if (stats.weightChangeKg !== null) {
    const sign = stats.weightChangeKg > 0 ? '+' : '';
    const arrow = stats.weightChangeKg > 0 ? '📈' : stats.weightChangeKg < 0 ? '📉' : '➡️';
    lines.push(
      '',
      `${arrow} Peso: ${stats.firstWeightKg} kg → *${stats.lastWeightKg} kg* ` +
        `(${sign}${stats.weightChangeKg} kg)`,
    );
  } else {
    lines.push('', '⚖️ Ainda sem registros de peso suficientes no período.');
  }

  const latest = details.latestMeasurement;
  const previous = details.previousMeasurement;
  if (latest) {
    lines.push('', `📏 *Medidas antropométricas — ${formatMeasurementDate(latest.measured_at)}*`);
    const measures = [
      ['Peso corporal', latest.weight_kg, 'kg'],
      ['Cintura', latest.waist_cm, 'cm'],
      ['Quadril', latest.hip_cm, 'cm'],
      ['Peito', latest.chest_cm, 'cm'],
      ['Braço E relaxado', latest.arm_left_relaxed_cm, 'cm'],
      ['Braço D relaxado', latest.arm_right_relaxed_cm, 'cm'],
      ['Coxa E', latest.thigh_left_cm, 'cm'],
      ['Coxa D', latest.thigh_right_cm, 'cm'],
      ['Panturrilha E', latest.calf_left_cm, 'cm'],
      ['Panturrilha D', latest.calf_right_cm, 'cm'],
    ] as const;
    lines.push(...measures.filter(([, value]) => value !== null).map(([label, value, unit]) => {
      const oldValue = previous?.[measureKey(label)] ?? null;
      const change = typeof value === 'number' && typeof oldValue === 'number'
        ? ` (${formatSigned(value - oldValue)} ${unit})`
        : '';
      return `${label}: *${value} ${unit}*${change}`;
    }));
  }

  const skinfold = details.latestSkinfold;
  if (skinfold) {
    lines.push('', `🧪 *Composição corporal — Pollock 7 (${formatMeasurementDate(skinfold.measured_at)})*`);
    lines.push(`Soma das 7 dobras: *${skinfold.sum7_mm} mm*`);
    if (skinfold.estimated_body_fat_pct !== null && latest?.weight_kg !== null && latest?.weight_kg !== undefined) {
      const composition = calculateBodyComposition({ weightKg: Number(latest.weight_kg), bodyFatPct: Number(skinfold.estimated_body_fat_pct) });
      lines.push(`Gordura corporal: *${composition.bodyFatPct}%*`);
      lines.push(`Massa gorda: *${composition.fatMassKg} kg*`);
      lines.push(`Massa livre de gordura: *${composition.fatFreeMassKg} kg*`);
    } else {
      lines.push(`Gordura corporal: *${skinfold.estimated_body_fat_pct ?? 'não calculada'}${skinfold.estimated_body_fat_pct !== null ? '%' : ''}*`);
      lines.push('Massa gorda e massa livre de gordura: peso não associado a esta avaliação.');
    }
  }

  return lines.join('\n');
}

function formatSigned(value: number): string {
  const rounded = Number(value.toFixed(1));
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

function formatMeasurementDate(value: string): string {
  return new Date(value).toLocaleDateString('pt-BR');
}

function measureKey(label: string): keyof Measurement {
  const keys: Record<string, keyof Measurement> = {
    'Peso corporal': 'weight_kg', Cintura: 'waist_cm', Quadril: 'hip_cm', Peito: 'chest_cm',
    'Braço E relaxado': 'arm_left_relaxed_cm', 'Braço D relaxado': 'arm_right_relaxed_cm',
    'Coxa E': 'thigh_left_cm', 'Coxa D': 'thigh_right_cm',
    'Panturrilha E': 'calf_left_cm', 'Panturrilha D': 'calf_right_cm',
  };
  return keys[label] ?? 'weight_kg';
}

/**
 * Corta no limite sem partir uma linha ao meio — um plano cortado no meio de
 * "3 ovos" vira desinformação, não só feiura.
 */
function truncate(text: string, limit = MAX_CHAT_CHARS): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const lastBreak = cut.lastIndexOf('\n');
  return `${cut.slice(0, lastBreak > 0 ? lastBreak : limit)}\n\n_…plano completo no painel._`;
}

