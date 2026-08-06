import { calculatePollock7, type PollockSex } from '../domain/skinfolds.js';
import {
  db, unwrap, unwrapMaybe, type BiologicalSex, type Checkin, type Measurement,
  type SkinfoldAssessment,
} from '../lib/db.js';

// O cálculo de progresso é puro e vive em `domain/progress.ts`. Reexportamos
// aqui para que quem já consome o repositório não precise conhecer os dois
// caminhos de import.
export {
  computeHabitStreaks,
  computeProgress,
  todayInTimezone,
  type HabitStreaks,
  type ProgressStats,
} from '../domain/progress.js';

export interface MeasurementInput {
  studentId: string;
  measuredAt?: string;
  weightKg?: number | null;
  bodyFatPct?: number | null;
  waistCm?: number | null;
  hipCm?: number | null;
  chestCm?: number | null;
  armCm?: number | null;
  armLeftRelaxedCm?: number | null;
  armRightRelaxedCm?: number | null;
  armLeftContractedCm?: number | null;
  armRightContractedCm?: number | null;
  thighCm?: number | null;
  thighLeftCm?: number | null;
  thighRightCm?: number | null;
  forearmLeftCm?: number | null;
  forearmRightCm?: number | null;
  calfCm?: number | null;
  calfLeftCm?: number | null;
  calfRightCm?: number | null;
  neckCm?: number | null;
  notes?: string | null;
}

export async function recordMeasurement(input: MeasurementInput): Promise<Measurement> {
  return unwrap<Measurement>(
    await db
      .from('measurements')
      .insert({
        student_id: input.studentId,
        measured_at: input.measuredAt ?? new Date().toISOString(),
        weight_kg: input.weightKg ?? null,
        body_fat_pct: input.bodyFatPct ?? null,
        waist_cm: input.waistCm ?? null,
        hip_cm: input.hipCm ?? null,
        chest_cm: input.chestCm ?? null,
        arm_cm: input.armCm ?? null,
        arm_left_relaxed_cm: input.armLeftRelaxedCm ?? null,
        arm_right_relaxed_cm: input.armRightRelaxedCm ?? null,
        arm_left_contracted_cm: input.armLeftContractedCm ?? null,
        arm_right_contracted_cm: input.armRightContractedCm ?? null,
        thigh_cm: input.thighCm ?? null,
        thigh_left_cm: input.thighLeftCm ?? null,
        thigh_right_cm: input.thighRightCm ?? null,
        forearm_left_cm: input.forearmLeftCm ?? null,
        forearm_right_cm: input.forearmRightCm ?? null,
        calf_cm: input.calfCm ?? null,
        calf_left_cm: input.calfLeftCm ?? null,
        calf_right_cm: input.calfRightCm ?? null,
        neck_cm: input.neckCm ?? null,
        notes: input.notes ?? null,
      })
      .select('*')
      .single(),
  );
}

export interface SkinfoldAssessmentInput {
  studentId: string;
  measurementId?: string | null;
  chestMm: number;
  midaxillaryMm: number;
  tricepsMm: number;
  subscapularMm: number;
  abdominalMm: number;
  suprailiacMm: number;
  thighMm: number;
  ageYears?: number | null;
  sex?: BiologicalSex | null;
  measuredAt?: string;
  notes?: string | null;
}

export async function recordSkinfoldAssessment(input: SkinfoldAssessmentInput): Promise<SkinfoldAssessment> {
  const canCalculate =
    input.ageYears !== null && input.ageYears !== undefined &&
    (input.sex === 'female' || input.sex === 'male');
  const result = canCalculate
    ? calculatePollock7({
        chestMm: input.chestMm,
        midaxillaryMm: input.midaxillaryMm,
        tricepsMm: input.tricepsMm,
        subscapularMm: input.subscapularMm,
        abdominalMm: input.abdominalMm,
        suprailiacMm: input.suprailiacMm,
        thighMm: input.thighMm,
        ageYears: input.ageYears!,
        sex: input.sex as PollockSex,
      })
    : null;

  return unwrap<SkinfoldAssessment>(
    await db
      .from('skinfold_assessments')
      .insert({
        student_id: input.studentId,
        measurement_id: input.measurementId ?? null,
        measured_at: input.measuredAt ?? new Date().toISOString(),
        chest_mm: input.chestMm,
        midaxillary_mm: input.midaxillaryMm,
        triceps_mm: input.tricepsMm,
        subscapular_mm: input.subscapularMm,
        abdominal_mm: input.abdominalMm,
        suprailiac_mm: input.suprailiacMm,
        thigh_mm: input.thighMm,
        sum7_mm: result?.sum7Mm ?? input.chestMm + input.midaxillaryMm + input.tricepsMm +
          input.subscapularMm + input.abdominalMm + input.suprailiacMm + input.thighMm,
        age_years: input.ageYears ?? null,
        sex: input.sex ?? null,
        body_density: result?.bodyDensity ?? null,
        estimated_body_fat_pct: result?.estimatedBodyFatPct ?? null,
        notes: input.notes ?? null,
      })
      .select('*')
      .single(),
  );
}

export async function listSkinfoldAssessments(
  studentId: string,
  limit = 50,
): Promise<SkinfoldAssessment[]> {
  return unwrap<SkinfoldAssessment[]>(
    await db
      .from('skinfold_assessments')
      .select('*')
      .eq('student_id', studentId)
      .order('measured_at', { ascending: false })
      .limit(limit),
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
