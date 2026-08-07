import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';

export type AdherenceArea =
  | 'breakfast' | 'lunch' | 'dinner' | 'snacks' | 'training' | 'hydration' | 'sleep' | 'general';
export type AdherenceResult = 'completed' | 'partial' | 'missed' | 'not_reported';
export type AdherenceBarrier =
  | 'lack_of_time' | 'lack_of_planning' | 'hunger' | 'cravings' | 'social_events' | 'weekends'
  | 'emotional_eating' | 'food_cost' | 'limited_options' | 'travel' | 'forgetfulness'
  | 'low_motivation' | 'unclear_plan' | 'other';
export type AdherenceSource = 'checkin' | 'message' | 'meal' | 'system';

export async function recordAdherenceEvent(input: {
  studentId: string;
  referenceDate: string;
  area: AdherenceArea;
  result: AdherenceResult;
  barrier?: AdherenceBarrier | null;
  severity?: 1 | 2 | 3 | 4 | 5 | null;
  note?: string | null;
  source: AdherenceSource;
}): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    insert into adherence_events (student_id, reference_date, area, result, barrier, severity, note, source)
    values (
      ${input.studentId}, ${input.referenceDate}, ${input.area}, ${input.result},
      ${input.barrier ?? null}, ${input.severity ?? null}, ${input.note ?? null}, ${input.source}
    )
  `);
}

export interface AdherenceEventRow {
  referenceDate: string;
  area: AdherenceArea;
  result: AdherenceResult;
  barrier: AdherenceBarrier | null;
}

/** Eventos do período — base do relatório (domain/report-data.ts, página 5). */
export async function listAdherenceEvents(studentId: string, sinceDate: string): Promise<AdherenceEventRow[]> {
  const rows = (await getDrizzleConnection().db.execute(sql`
    select reference_date, area, result, barrier
    from adherence_events
    where student_id = ${studentId} and reference_date >= ${sinceDate}
    order by reference_date
  `)).rows as unknown as Array<{ reference_date: string; area: AdherenceArea; result: AdherenceResult; barrier: AdherenceBarrier | null }>;

  return rows.map((row) => ({
    referenceDate: row.reference_date, area: row.area, result: row.result, barrier: row.barrier,
  }));
}
