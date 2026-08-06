export interface BodyCompositionInput {
  weightKg: number;
  bodyFatPct: number;
}

export interface BodyCompositionResult {
  weightKg: number;
  bodyFatPct: number;
  fatMassKg: number;
  fatFreeMassKg: number;
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function calculateBodyComposition(input: BodyCompositionInput): BodyCompositionResult {
  if (!Number.isFinite(input.weightKg) || input.weightKg <= 0) {
    throw new RangeError('peso corporal deve ser positivo');
  }
  if (!Number.isFinite(input.bodyFatPct) || input.bodyFatPct < 0 || input.bodyFatPct > 100) {
    throw new RangeError('percentual de gordura deve estar entre 0 e 100');
  }

  const fatMassKg = input.weightKg * (input.bodyFatPct / 100);
  return {
    weightKg: round(input.weightKg),
    bodyFatPct: round(input.bodyFatPct, 1),
    fatMassKg: round(fatMassKg),
    fatFreeMassKg: round(input.weightKg - fatMassKg),
  };
}

export interface CheckinLike {
  reference_date: string;
  diet_adherence_pct: number | null;
  workout_completed: boolean | null;
  weight_kg: number | null;
}

export interface MeasurementLike {
  measured_at: string;
  weight_kg: number | null;
}

export interface ProgressStats {
  checkinCount: number;
  adherenceRatePct: number;
  avgDietAdherencePct: number | null;
  workoutsCompleted: number;
  weightChangeKg: number | null;
  firstWeightKg: number | null;
  lastWeightKg: number | null;
  currentStreakDays: number;
}

export function todayInTimezone(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function computeProgress(
  checkins: CheckinLike[],
  measurements: MeasurementLike[],
  periodDays: number,
  today = new Date(),
): ProgressStats {
  const sorted = [...checkins].sort((a, b) => a.reference_date.localeCompare(b.reference_date));
  const adherences = sorted
    .map((checkin) => checkin.diet_adherence_pct)
    .filter((value): value is number => value !== null);
  const weightPoints = [
    ...sorted.filter((checkin) => checkin.weight_kg !== null).map((checkin) => ({ at: checkin.reference_date, kg: checkin.weight_kg! })),
    ...measurements.filter((measurement) => measurement.weight_kg !== null).map((measurement) => ({ at: measurement.measured_at.slice(0, 10), kg: measurement.weight_kg! })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const first = weightPoints[0]?.kg ?? null;
  const last = weightPoints[weightPoints.length - 1]?.kg ?? null;

  return {
    checkinCount: sorted.length,
    adherenceRatePct: periodDays > 0 ? Math.round((sorted.length / periodDays) * 100) : 0,
    avgDietAdherencePct: adherences.length ? Math.round(adherences.reduce((a, b) => a + b, 0) / adherences.length) : null,
    workoutsCompleted: sorted.filter((checkin) => checkin.workout_completed === true).length,
    weightChangeKg: first !== null && last !== null ? Number((last - first).toFixed(1)) : null,
    firstWeightKg: first,
    lastWeightKg: last,
    currentStreakDays: computeStreak(sorted.map((checkin) => checkin.reference_date), today),
  };
}

function computeStreak(dates: string[], today: Date): number {
  if (dates.length === 0) return 0;
  const set = new Set(dates);
  const cursor = new Date(today);
  cursor.setUTCHours(0, 0, 0, 0);
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  if (!set.has(iso(cursor))) cursor.setUTCDate(cursor.getUTCDate() - 1);
  let streak = 0;
  while (set.has(iso(cursor))) {
    streak++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}
