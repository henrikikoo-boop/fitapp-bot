import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';
import type { DailyMetricRow, WeeklyMetrics } from '../domain/weekly-adherence.js';

/** Os 7 dias (segunda a domingo) de `weekStart`, direto do snapshot diário (Fase 5). */
export async function listDailyMetrics(studentId: string, weekStart: string): Promise<DailyMetricRow[]> {
  const rows = (await getDrizzleConnection().db.execute(sql`
    select reference_date, checkin_completed, diet_adherence_pct
    from student_daily_metrics
    where student_id = ${studentId}
      and reference_date >= ${weekStart}::date
      and reference_date < ${weekStart}::date + interval '7 days'
    order by reference_date
  `)).rows as unknown as Array<{ reference_date: string; checkin_completed: boolean; diet_adherence_pct: string | null }>;

  return rows.map((row) => ({
    referenceDate: row.reference_date,
    checkinCompleted: row.checkin_completed,
    dietAdherencePct: row.diet_adherence_pct === null ? null : Number(row.diet_adherence_pct),
  }));
}

export interface StoredWeeklyMetrics extends WeeklyMetrics {
  weekStart: string;
}

/** Semanas já calculadas dentro do período — base do relatório (domain/report-data.ts, página 5). */
export async function listWeeklyMetrics(studentId: string, sinceWeekStart: string): Promise<StoredWeeklyMetrics[]> {
  const rows = (await getDrizzleConnection().db.execute(sql`
    select week_start, adherence_pct, days_registered, checkin_streak_days, recovered_after_gap
    from student_weekly_metrics
    where student_id = ${studentId} and week_start >= ${sinceWeekStart}::date
    order by week_start
  `)).rows as unknown as Array<{
    week_start: string; adherence_pct: string | null; days_registered: number;
    checkin_streak_days: number; recovered_after_gap: boolean;
  }>;

  return rows.map((row) => ({
    weekStart: row.week_start,
    adherencePct: row.adherence_pct === null ? null : Number(row.adherence_pct),
    daysRegistered: row.days_registered,
    checkinStreakDays: row.checkin_streak_days,
    recoveredAfterGap: row.recovered_after_gap,
  }));
}

export async function upsertWeeklyMetrics(studentId: string, weekStart: string, metrics: WeeklyMetrics): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    insert into student_weekly_metrics (student_id, week_start, adherence_pct, days_registered, checkin_streak_days, recovered_after_gap)
    values (${studentId}, ${weekStart}, ${metrics.adherencePct}, ${metrics.daysRegistered}, ${metrics.checkinStreakDays}, ${metrics.recoveredAfterGap})
    on conflict (student_id, week_start) do update set
      adherence_pct = excluded.adherence_pct, days_registered = excluded.days_registered,
      checkin_streak_days = excluded.checkin_streak_days, recovered_after_gap = excluded.recovered_after_gap,
      updated_at = now()
  `);
}
