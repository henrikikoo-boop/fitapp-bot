/**
 * Cálculo de progresso — puro, sem I/O.
 *
 * Fica fora de `repos/` de propósito: assim testar não exige banco nem
 * variáveis de ambiente, e a mesma função serve ao bot, ao painel e ao prompt
 * do resumo por IA sem que os três divirjam.
 *
 * Os tipos de entrada são estruturais (só os campos usados) em vez de importar
 * as entidades do banco — é o que mantém este módulo livre de dependências.
 */

export interface CheckinLike {
  reference_date: string;
  diet_adherence_pct: number | null;
  workout_completed: boolean | null;
  weight_kg: number | null;
  water_liters?: number | null;
}

export interface MeasurementLike {
  measured_at: string;
  weight_kg: number | null;
}

export interface HabitStreaks {
  checkinStreakDays: number;
  workoutStreakDays: number;
  /** Dias seguidos com pelo menos 2 L de água. */
  waterStreakDays: number;
  /** Dias com treino concluído no período. */
  workoutsInPeriod: number;
  /** Dias com pelo menos 2 L de água no período. */
  waterDaysInPeriod: number;
}

export interface ProgressStats {
  checkinCount: number;
  /** Dias com check-in dividido pelo período, em %. */
  adherenceRatePct: number;
  avgDietAdherencePct: number | null;
  workoutsCompleted: number;
  weightChangeKg: number | null;
  firstWeightKg: number | null;
  lastWeightKg: number | null;
  currentStreakDays: number;
}

/** Data de hoje (YYYY-MM-DD) no fuso do aluno, não no do servidor. */
export function todayInTimezone(timezone: string, now = new Date()): string {
  // 'en-CA' formata como YYYY-MM-DD, que é exatamente o formato de `date`.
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
    .map((c) => c.diet_adherence_pct)
    .filter((v): v is number => v !== null);

  // Peso pode vir do check-in ou da medição; usa as duas fontes em ordem
  // cronológica para não perder o histórico de quem só registra num lugar.
  const weightPoints = [
    ...sorted
      .filter((c) => c.weight_kg !== null)
      .map((c) => ({ at: c.reference_date, kg: c.weight_kg! })),
    ...measurements
      .filter((m) => m.weight_kg !== null)
      .map((m) => ({ at: m.measured_at.slice(0, 10), kg: m.weight_kg! })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const first = weightPoints[0]?.kg ?? null;
  const last = weightPoints[weightPoints.length - 1]?.kg ?? null;

  return {
    checkinCount: sorted.length,
    adherenceRatePct: periodDays > 0 ? Math.round((sorted.length / periodDays) * 100) : 0,
    avgDietAdherencePct: adherences.length
      ? Math.round(adherences.reduce((a, b) => a + b, 0) / adherences.length)
      : null,
    workoutsCompleted: sorted.filter((c) => c.workout_completed === true).length,
    weightChangeKg: first !== null && last !== null ? Number((last - first).toFixed(1)) : null,
    firstWeightKg: first,
    lastWeightKg: last,
    currentStreakDays: computeStreak(
      sorted.map((c) => c.reference_date),
      today,
    ),
  };
}

/**
 * Sequência de dias consecutivos até hoje.
 *
 * Se ainda não houve check-in hoje, conta a partir de ontem — quem faz o
 * check-in às 22h não deveria ver a sequência zerada às 9h da manhã.
 */
function computeStreak(dates: string[], today: Date): number {
  if (dates.length === 0) return 0;

  const set = new Set(dates);
  const cursor = new Date(today);
  cursor.setUTCHours(0, 0, 0, 0);

  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (!set.has(iso(cursor))) cursor.setUTCDate(cursor.getUTCDate() - 1);

  let streak = 0;
  while (set.has(iso(cursor))) {
    streak++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

/**
 * Streaks de hábitos para a gamificação: check-in, treino concluído e água.
 *
 * Usa a mesma convenção do `computeStreak`: o dia de hoje conta se já houve
 * registro, e uma falha hoje não zera o dia de ontem.
 */
export function computeHabitStreaks(checkins: CheckinLike[], today = new Date()): HabitStreaks {
  const meets = (predicate: (c: CheckinLike) => boolean): number => {
    const set = new Set(checkins.filter(predicate).map((c) => c.reference_date));
    const cursor = new Date(today);
    cursor.setUTCHours(0, 0, 0, 0);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    if (!set.has(iso(cursor))) cursor.setUTCDate(cursor.getUTCDate() - 1);
    let streak = 0;
    while (set.has(iso(cursor))) {
      streak++;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    }
    return streak;
  };

  const workoutsInPeriod = checkins.filter((c) => c.workout_completed === true).length;
  const waterDaysInPeriod = checkins.filter((c) => (c.water_liters ?? 0) >= 2).length;

  return {
    checkinStreakDays: computeStreak(
      checkins.map((c) => c.reference_date),
      today,
    ),
    workoutStreakDays: meets((c) => c.workout_completed === true),
    waterStreakDays: meets((c) => (c.water_liters ?? 0) >= 2),
    workoutsInPeriod,
    waterDaysInPeriod,
  };
}
