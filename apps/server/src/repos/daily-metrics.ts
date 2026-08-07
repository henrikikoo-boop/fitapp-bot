import { getDrizzleConnection } from '../db/drizzle/client.js';
import { sql } from 'drizzle-orm';
import { todayInTimezone } from '../domain/progress.js';

export type DailyMetricKey = 'water_ml';

/** Registra um apontamento incremental (ex.: um copo d'água) — não sobrescreve os anteriores do dia. */
export async function logMetric(
  studentId: string,
  metricKey: DailyMetricKey,
  value: number,
  source: 'checkin' | 'quick_add' = 'quick_add',
): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    insert into daily_metric_logs (student_id, metric_key, value, source)
    values (${studentId}, ${metricKey}, ${value}, ${source})
  `);
}

/** Soma os apontamentos de uma métrica no dia de referência (fuso do aluno). */
export async function sumMetricToday(
  studentId: string,
  metricKey: DailyMetricKey,
  timezone: string,
): Promise<number> {
  const today = todayInTimezone(timezone);
  const row = (await getDrizzleConnection().db.execute(sql`
    select coalesce(sum(value), 0) as total
    from daily_metric_logs
    where student_id = ${studentId} and metric_key = ${metricKey}
      and (logged_at at time zone ${timezone})::date = ${today}::date
  `)).rows[0] as { total: string } | undefined;
  return row ? Number(row.total) : 0;
}
