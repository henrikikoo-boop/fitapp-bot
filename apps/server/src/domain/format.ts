import type { DietMeal, Plan, WorkoutSession } from '../lib/db.js';
import type { ProgressStats } from '../repos/tracking.js';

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

export function formatProgress(stats: ProgressStats, periodDays: number): string {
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

  return lines.join('\n');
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

