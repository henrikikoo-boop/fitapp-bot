/**
 * Aderência semanal (cadia-execution-plan.md, Fase 5) — puro, opera sobre o
 * snapshot diário já materializado (student_daily_metrics), não sobre
 * check-ins brutos. `recoveredAfterGap` é o sinal de resiliência: o aluno
 * falhou e voltou dentro da mesma semana, em vez de simplesmente sumir.
 */
export interface DailyMetricRow {
  referenceDate: string;
  checkinCompleted: boolean;
  dietAdherencePct: number | null;
}

export interface WeeklyMetrics {
  adherencePct: number | null;
  daysRegistered: number;
  checkinStreakDays: number;
  recoveredAfterGap: boolean;
}

export function computeWeeklyMetrics(days: readonly DailyMetricRow[]): WeeklyMetrics {
  const registered = days.filter((d) => d.checkinCompleted);
  const daysRegistered = registered.length;

  const adherenceValues = registered
    .map((d) => d.dietAdherencePct)
    .filter((v): v is number => v !== null);
  const adherencePct = adherenceValues.length
    ? Math.round((adherenceValues.reduce((sum, v) => sum + v, 0) / adherenceValues.length) * 10) / 10
    : null;

  const sorted = [...days].sort((a, b) => a.referenceDate.localeCompare(b.referenceDate));
  let streak = 0;
  let maxStreak = 0;
  let sawMiss = false;
  let recoveredAfterGap = false;
  for (const day of sorted) {
    if (day.checkinCompleted) {
      streak++;
      maxStreak = Math.max(maxStreak, streak);
      if (sawMiss) recoveredAfterGap = true;
    } else {
      streak = 0;
      sawMiss = true;
    }
  }

  return { adherencePct, daysRegistered, checkinStreakDays: maxStreak, recoveredAfterGap };
}

/** Segunda-feira da semana que contém `date` (ISO YYYY-MM-DD), sem depender de fuso — opera em datas de calendário. */
export function weekStartFor(dateIso: string): string {
  const date = new Date(`${dateIso}T00:00:00Z`);
  const weekday = date.getUTCDay(); // 0=domingo..6=sábado
  const diffToMonday = weekday === 0 ? 6 : weekday - 1;
  date.setUTCDate(date.getUTCDate() - diffToMonday);
  return date.toISOString().slice(0, 10);
}
