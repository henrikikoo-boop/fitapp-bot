import type { OutboundMessage } from '../messaging/types.js';
import type { StudentContext } from '../repos/students.js';
import { listDailyMetrics, upsertWeeklyMetrics } from '../repos/weekly-metrics.js';
import { computeWeeklyMetrics, weekStartFor, type WeeklyMetrics } from '../domain/weekly-adherence.js';
import { todayInTimezone } from '../repos/tracking.js';

/**
 * Resumo semanal (cadia-execution-plan.md, Fase 5). Recalcula e persiste em
 * `student_weekly_metrics` a cada chamada — tanto o /resumosemanal quanto o
 * job proativo (jobs/scheduler.ts) chamam este mesmo caminho, nunca leem um
 * cache potencialmente velho.
 */
export async function computeCurrentWeekSummary(student: { id: string; timezone: string }): Promise<WeeklyMetrics> {
  const today = todayInTimezone(student.timezone);
  const weekStart = weekStartFor(today);
  const days = await listDailyMetrics(student.id, weekStart);
  const metrics = computeWeeklyMetrics(days);
  await upsertWeeklyMetrics(student.id, weekStart, metrics);
  return metrics;
}

export function formatWeeklySummary(metrics: WeeklyMetrics): OutboundMessage {
  if (metrics.daysRegistered === 0) {
    return {
      text: 'Essa semana ainda não teve nenhum check-in registrado. Toda semana começa com o primeiro — sem julgamento, só bora retomar.',
      parseMode: 'plain',
    };
  }

  const lines = [
    '*Seu resumo da semana*',
    '',
    `📅 Dias com check-in: *${metrics.daysRegistered}/7*`,
    metrics.adherencePct !== null ? `🥗 Aderência média à dieta: *${metrics.adherencePct}%*` : null,
    `🔥 Maior sequência na semana: *${metrics.checkinStreakDays}* dia(s)`,
    metrics.recoveredAfterGap ? '💪 Você deu uma pausa e voltou — isso conta muito mais do que parecer.' : null,
  ].filter((line): line is string => line !== null);

  return { text: lines.join('\n'), parseMode: 'markdown' };
}

export async function showWeeklySummary(ctx: StudentContext): Promise<OutboundMessage[]> {
  const metrics = await computeCurrentWeekSummary(ctx.student);
  return [formatWeeklySummary(metrics)];
}
