import { db, unwrap, unwrapMaybe, type Checkin, type Measurement } from '../lib/db.js';

// O cálculo de progresso é puro e vive em `domain/progress.ts`. Reexportamos
// aqui para que quem já consome o repositório não precise conhecer os dois
// caminhos de import.
export {
  computeProgress,
  todayInTimezone,
  type ProgressStats,
} from '../domain/progress.js';

export interface MeasurementInput {
  studentId: string;
  weightKg?: number | null;
  bodyFatPct?: number | null;
  waistCm?: number | null;
  hipCm?: number | null;
  chestCm?: number | null;
  armCm?: number | null;
  thighCm?: number | null;
  calfCm?: number | null;
  neckCm?: number | null;
  notes?: string | null;
}

export async function recordMeasurement(input: MeasurementInput): Promise<Measurement> {
  return unwrap<Measurement>(
    await db
      .from('measurements')
      .insert({
        student_id: input.studentId,
        weight_kg: input.weightKg ?? null,
        body_fat_pct: input.bodyFatPct ?? null,
        waist_cm: input.waistCm ?? null,
        hip_cm: input.hipCm ?? null,
        chest_cm: input.chestCm ?? null,
        arm_cm: input.armCm ?? null,
        thigh_cm: input.thighCm ?? null,
        calf_cm: input.calfCm ?? null,
        neck_cm: input.neckCm ?? null,
        notes: input.notes ?? null,
      })
      .select('*')
      .single(),
  );
}

export async function listMeasurements(studentId: string, limit = 50): Promise<Measurement[]> {
  return unwrap<Measurement[]>(
    await db
      .from('measurements')
      .select('*')
      .eq('student_id', studentId)
      .order('measured_at', { ascending: false })
      .limit(limit),
  );
}

export interface CheckinInput {
  studentId: string;
  referenceDate: string;
  kind?: 'daily' | 'weekly';
  dietAdherencePct?: number | null;
  workoutCompleted?: boolean | null;
  weightKg?: number | null;
  sleepHours?: number | null;
  waterLiters?: number | null;
  energyLevel?: number | null;
  mood?: number | null;
  notes?: string | null;
}

/**
 * Grava o check-in do dia. Reenvio do mesmo dia sobrescreve em vez de duplicar
 * — o aluno costuma corrigir o que mandou, e dois check-ins no mesmo dia
 * estragariam a série de aderência.
 */
export async function upsertCheckin(input: CheckinInput): Promise<Checkin> {
  return unwrap<Checkin>(
    await db
      .from('checkins')
      .upsert(
        {
          student_id: input.studentId,
          kind: input.kind ?? 'daily',
          reference_date: input.referenceDate,
          diet_adherence_pct: input.dietAdherencePct ?? null,
          workout_completed: input.workoutCompleted ?? null,
          weight_kg: input.weightKg ?? null,
          sleep_hours: input.sleepHours ?? null,
          water_liters: input.waterLiters ?? null,
          energy_level: input.energyLevel ?? null,
          mood: input.mood ?? null,
          notes: input.notes ?? null,
        },
        { onConflict: 'student_id,kind,reference_date' },
      )
      .select('*')
      .single(),
  );
}

export async function listCheckins(studentId: string, sinceDays = 30): Promise<Checkin[]> {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);
  return unwrap<Checkin[]>(
    await db
      .from('checkins')
      .select('*')
      .eq('student_id', studentId)
      .gte('reference_date', since)
      .order('reference_date', { ascending: false }),
  );
}
