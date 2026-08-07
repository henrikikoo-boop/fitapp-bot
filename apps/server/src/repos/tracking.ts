import { calculatePollock7, type PollockSex } from '../domain/skinfolds.js';
import { type BiologicalSex, type Checkin, type Measurement, type SkinfoldAssessment } from '../lib/db.js';
import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';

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
  const row = (await getDrizzleConnection().db.execute(sql`
    insert into measurements (
      student_id, measured_at, weight_kg, body_fat_pct, waist_cm, hip_cm, chest_cm,
      arm_cm, arm_left_relaxed_cm, arm_right_relaxed_cm, arm_left_contracted_cm,
      arm_right_contracted_cm, thigh_cm, thigh_left_cm, thigh_right_cm,
      forearm_left_cm, forearm_right_cm, calf_cm, calf_left_cm, calf_right_cm,
      neck_cm, notes
    ) values (
      ${input.studentId}, ${input.measuredAt ?? new Date().toISOString()}, ${input.weightKg ?? null},
      ${input.bodyFatPct ?? null}, ${input.waistCm ?? null}, ${input.hipCm ?? null}, ${input.chestCm ?? null},
      ${input.armCm ?? null}, ${input.armLeftRelaxedCm ?? null}, ${input.armRightRelaxedCm ?? null},
      ${input.armLeftContractedCm ?? null}, ${input.armRightContractedCm ?? null}, ${input.thighCm ?? null},
      ${input.thighLeftCm ?? null}, ${input.thighRightCm ?? null}, ${input.forearmLeftCm ?? null},
      ${input.forearmRightCm ?? null}, ${input.calfCm ?? null}, ${input.calfLeftCm ?? null},
      ${input.calfRightCm ?? null}, ${input.neckCm ?? null}, ${input.notes ?? null}
    ) returning *
  `)).rows[0] as unknown as Measurement | undefined;
  if (!row) throw new Error('db: measurement insert returned no row');
  return row;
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

  const sum7Mm = result?.sum7Mm ?? input.chestMm + input.midaxillaryMm + input.tricepsMm +
    input.subscapularMm + input.abdominalMm + input.suprailiacMm + input.thighMm;

  const row = (await getDrizzleConnection().db.execute(sql`
    insert into skinfold_assessments (
      student_id, measurement_id, measured_at, chest_mm, midaxillary_mm, triceps_mm,
      subscapular_mm, abdominal_mm, suprailiac_mm, thigh_mm, sum7_mm, age_years, sex,
      body_density, estimated_body_fat_pct, notes
    ) values (
      ${input.studentId}, ${input.measurementId ?? null}, ${input.measuredAt ?? new Date().toISOString()},
      ${input.chestMm}, ${input.midaxillaryMm}, ${input.tricepsMm}, ${input.subscapularMm},
      ${input.abdominalMm}, ${input.suprailiacMm}, ${input.thighMm}, ${sum7Mm}, ${input.ageYears ?? null},
      ${input.sex ?? null}, ${result?.bodyDensity ?? null}, ${result?.estimatedBodyFatPct ?? null}, ${input.notes ?? null}
    ) returning *
  `)).rows[0] as unknown as SkinfoldAssessment | undefined;
  if (!row) throw new Error('db: skinfold assessment insert returned no row');
  return row;
}

export async function listSkinfoldAssessments(
  studentId: string,
  limit = 50,
): Promise<SkinfoldAssessment[]> {
  return (await getDrizzleConnection().db.execute(sql`
    select * from skinfold_assessments where student_id = ${studentId}
    order by measured_at desc limit ${limit}
  `)).rows as unknown as SkinfoldAssessment[];
}

export async function listMeasurements(studentId: string, limit = 50): Promise<Measurement[]> {
  return (await getDrizzleConnection().db.execute(sql`
    select * from measurements where student_id = ${studentId}
    order by measured_at desc limit ${limit}
  `)).rows as unknown as Measurement[];
}

export async function latestMeasurement(studentId: string): Promise<Measurement | null> {
  const row = (await getDrizzleConnection().db.execute(sql`
    select * from measurements where student_id = ${studentId}
    order by measured_at desc limit 1
  `)).rows[0] as unknown as Measurement | undefined;
  return row ?? null;
}

export async function firstMeasurement(studentId: string): Promise<Measurement | null> {
  const row = (await getDrizzleConnection().db.execute(sql`
    select * from measurements where student_id = ${studentId}
    order by measured_at asc limit 1
  `)).rows[0] as unknown as Measurement | undefined;
  return row ?? null;
}

/**
 * Garante um ponto de peso na série canônica `measurements` naquele dia,
 * sem duplicar quando já existe medição em `measured_at::date`. Usado pelos
 * caminhos que gravam peso fora do /peso (check-in da API e anamnese refeita)
 * para que o registro seja idempotente e a série continue sendo a fonte única.
 */
export async function recordWeightOnDay(
  studentId: string,
  weightKg: number,
  referenceDate: string,
): Promise<Measurement | null> {
  const existing = await getDrizzleConnection().db.execute(sql`
    select 1 from measurements
    where student_id = ${studentId} and measured_at::date = ${referenceDate}::date
    limit 1
  `);
  if (existing.rows.length > 0) return null;
  return recordMeasurement({ studentId, weightKg, measuredAt: `${referenceDate}T12:00:00.000Z` });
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
  const row = (await getDrizzleConnection().db.execute(sql`
    insert into checkins (
      student_id, kind, reference_date, diet_adherence_pct, workout_completed,
      weight_kg, sleep_hours, water_liters, energy_level, mood, notes
    ) values (
      ${input.studentId}, ${input.kind ?? 'daily'}, ${input.referenceDate}, ${input.dietAdherencePct ?? null},
      ${input.workoutCompleted ?? null}, ${input.weightKg ?? null}, ${input.sleepHours ?? null},
      ${input.waterLiters ?? null}, ${input.energyLevel ?? null}, ${input.mood ?? null}, ${input.notes ?? null}
    ) on conflict (student_id, kind, reference_date) do update set
      diet_adherence_pct = excluded.diet_adherence_pct,
      workout_completed = excluded.workout_completed, weight_kg = excluded.weight_kg,
      sleep_hours = excluded.sleep_hours, water_liters = excluded.water_liters,
      energy_level = excluded.energy_level, mood = excluded.mood, notes = excluded.notes
    returning *
  `)).rows[0] as unknown as Checkin | undefined;
  if (!row) throw new Error('db: checkin upsert returned no row');

  // Write-through para o snapshot diário (Fase 5) — só o check-in 'daily'
  // conta para aderência; o 'weekly' é outro tipo de registro, não entra aqui.
  if (row.kind === 'daily') {
    await getDrizzleConnection().db.execute(sql`
      insert into student_daily_metrics (student_id, reference_date, checkin_completed, diet_adherence_pct, workout_completed, weight_kg, water_liters)
      values (${row.student_id}, ${row.reference_date}, true, ${row.diet_adherence_pct}, ${row.workout_completed}, ${row.weight_kg}, ${row.water_liters})
      on conflict (student_id, reference_date) do update set
        checkin_completed = true, diet_adherence_pct = excluded.diet_adherence_pct,
        workout_completed = excluded.workout_completed,
        weight_kg = coalesce(excluded.weight_kg, student_daily_metrics.weight_kg),
        water_liters = coalesce(excluded.water_liters, student_daily_metrics.water_liters),
        updated_at = now()
    `);
  }

  // Write-through para a série canônica de peso: o peso do check-in vira um
  // ponto de `measurements` na data de referência. Dedupe por dia — reenviar
  // o mesmo check-in não duplica medição.
  if (typeof input.weightKg === 'number') {
    await recordWeightOnDay(input.studentId, input.weightKg, input.referenceDate);
  }

  return row;
}

/**
 * Registra peso no snapshot diário sem exigir um check-in completo — chamado
 * por `recordMeasurement` (peso pode vir de /peso, fora do check-in).
 */
export async function touchDailyMetricWeight(studentId: string, referenceDate: string, weightKg: number): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    insert into student_daily_metrics (student_id, reference_date, weight_kg)
    values (${studentId}, ${referenceDate}, ${weightKg})
    on conflict (student_id, reference_date) do update set
      weight_kg = excluded.weight_kg, updated_at = now()
  `);
}

export async function listCheckins(studentId: string, sinceDays = 30): Promise<Checkin[]> {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);
  return (await getDrizzleConnection().db.execute(sql`
    select * from checkins where student_id = ${studentId} and reference_date >= ${since}
    order by reference_date desc
  `)).rows as unknown as Checkin[];
}

export async function getCheckinOnDate(studentId: string, referenceDate: string): Promise<Checkin | null> {
  const row = (await getDrizzleConnection().db.execute(sql`
    select * from checkins where student_id = ${studentId} and kind = 'daily' and reference_date = ${referenceDate}
    limit 1
  `)).rows[0] as unknown as Checkin | undefined;
  return row ?? null;
}

/**
 * Soma o que já foi registrado por foto de refeição hoje, no fuso do aluno —
 * base determinística do consultor de macros (domain/macro-budget.ts). Usa o
 * ponto médio de cada faixa (lo/hi): para orçamento restante precisa de um
 * número, não de um intervalo.
 */
export async function sumMealPhotosToday(
  studentId: string,
  referenceDate: string,
  timezone: string,
): Promise<{ kcal: number; proteinG: number; carbsG: number; fatG: number }> {
  const row = (await getDrizzleConnection().db.execute(sql`
    select
      coalesce(sum((estimated_calories_lo + estimated_calories_hi) / 2.0), 0) as kcal,
      coalesce(sum((estimated_protein_g_lo + estimated_protein_g_hi) / 2.0), 0) as protein_g,
      coalesce(sum((estimated_carbs_g_lo + estimated_carbs_g_hi) / 2.0), 0) as carbs_g,
      coalesce(sum((estimated_fat_g_lo + estimated_fat_g_hi) / 2.0), 0) as fat_g
    from meal_photos
    where student_id = ${studentId}
      and (created_at at time zone ${timezone})::date = ${referenceDate}::date
  `)).rows[0] as unknown as { kcal: string; protein_g: string; carbs_g: string; fat_g: string } | undefined;

  return {
    kcal: Math.round(Number(row?.kcal ?? 0)),
    proteinG: Math.round(Number(row?.protein_g ?? 0)),
    carbsG: Math.round(Number(row?.carbs_g ?? 0)),
    fatG: Math.round(Number(row?.fat_g ?? 0)),
  };
}
