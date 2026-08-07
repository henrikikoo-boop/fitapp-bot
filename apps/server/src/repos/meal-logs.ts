import { db, unwrap, unwrapMaybe, type DietMeal } from '../lib/db.js';
import { ensureMealSlotKeys } from '../domain/meal-slots.js';

export type MealLogStatus = 'as_planned' | 'substituted' | 'skipped';

export interface MealLogRow {
  id: string;
  student_id: string;
  plan_id: string | null;
  meal_slot_key: string;
  meal_name: string;
  reference_date: string;
  status: MealLogStatus;
  meal_photo_id: string | null;
  notes: string | null;
  logged_at: string;
}

export async function listMealLogsForDate(
  studentId: string,
  referenceDate: string,
): Promise<MealLogRow[]> {
  const rows = unwrap<MealLogRow[]>(
    await db
      .from('meal_logs')
      .select('*')
      .eq('student_id', studentId)
      .eq('reference_date', referenceDate)
      .order('logged_at', { ascending: true }),
  );
  return rows ?? [];
}

export async function getMealLogForSlot(input: {
  studentId: string;
  slotKey: string;
  referenceDate: string;
}): Promise<MealLogRow | null> {
  // Não filtra por plan_id (ver migration 0050) — o registro é identificado
  // por aluno+slot+data, não por qual plano estava ativo quando foi feito.
  // Filtrar por plan_id aqui faria essa consulta não achar um registro que
  // já existe, só porque o plano ativo mudou entre o registro e a checagem.
  return unwrapMaybe<MealLogRow>(
    await db
      .from('meal_logs')
      .select('*')
      .eq('student_id', input.studentId)
      .eq('meal_slot_key', input.slotKey)
      .eq('reference_date', input.referenceDate)
      .limit(1)
      .maybeSingle(),
  );
}

export async function upsertMealLog(input: {
  studentId: string;
  planId: string | null;
  slotKey: string;
  mealName: string;
  referenceDate: string;
  status: MealLogStatus;
  mealPhotoId?: string | null;
  notes?: string | null;
}): Promise<MealLogRow> {
  const row = {
    student_id: input.studentId,
    plan_id: input.planId,
    meal_slot_key: input.slotKey,
    meal_name: input.mealName,
    reference_date: input.referenceDate,
    status: input.status,
    meal_photo_id: input.mealPhotoId ?? null,
    notes: input.notes ?? null,
    logged_at: new Date().toISOString(),
  };

  return unwrap<MealLogRow>(
    await db
      .from('meal_logs')
      // plan_id fica de fora do conflict target de propósito — ver
      // migration 0050. Um aluno só tem um registro real por slot/dia,
      // não importa qual plano estava ativo quando ele registrou.
      .upsert(row, { onConflict: 'student_id,meal_slot_key,reference_date' })
      .select('*')
      .single(),
  );
}

export async function linkMealPhotoToLog(mealLogId: string, mealPhotoId: string): Promise<void> {
  await db.from('meal_logs').update({ meal_photo_id: mealPhotoId }).eq('id', mealLogId);
  await db.from('meal_photos').update({ meal_log_id: mealLogId }).eq('id', mealPhotoId);
}

/** % sugerido pro check-in: as_planned / slots do plano (só status não-skipped conta no numerador). */
export function adherencePctFromLogs(
  planMeals: readonly DietMeal[],
  logs: readonly MealLogRow[],
): number | null {
  const meals = ensureMealSlotKeys(planMeals);
  if (!meals.length) return null;
  const bySlot = new Map(logs.map((l) => [l.meal_slot_key, l]));
  let done = 0;
  let total = meals.length;
  for (const meal of meals) {
    const log = bySlot.get(meal.slot_key);
    if (!log) continue;
    if (log.status === 'as_planned') done += 1;
    else if (log.status === 'substituted') done += 0.5;
    // skipped: 0
  }
  // Se ninguém registrou nada, não sugerir.
  if (![...bySlot.keys()].some((k) => meals.some((m) => m.slot_key === k))) return null;
  return Math.round((done / total) * 100);
}

export interface MealSlotAdherence {
  slotKey: string;
  mealName: string;
  asPlannedDays: number;
  substitutedDays: number;
  skippedDays: number;
  loggedDays: number;
  asPlannedPct: number | null;
}

export async function summarizeMealSlotAdherence(input: {
  studentId: string;
  fromDate: string;
  toDate: string;
}): Promise<MealSlotAdherence[]> {
  const rows = unwrap<MealLogRow[]>(
    await db
      .from('meal_logs')
      .select('*')
      .eq('student_id', input.studentId)
      .gte('reference_date', input.fromDate)
      .lte('reference_date', input.toDate),
  ) ?? [];

  const bySlot = new Map<string, MealSlotAdherence>();
  for (const row of rows) {
    const cur = bySlot.get(row.meal_slot_key) ?? {
      slotKey: row.meal_slot_key,
      mealName: row.meal_name,
      asPlannedDays: 0,
      substitutedDays: 0,
      skippedDays: 0,
      loggedDays: 0,
      asPlannedPct: null,
    };
    cur.loggedDays += 1;
    if (row.status === 'as_planned') cur.asPlannedDays += 1;
    else if (row.status === 'substituted') cur.substitutedDays += 1;
    else cur.skippedDays += 1;
    cur.mealName = row.meal_name;
    bySlot.set(row.meal_slot_key, cur);
  }

  return [...bySlot.values()].map((s) => ({
    ...s,
    asPlannedPct: s.loggedDays > 0 ? Math.round((s.asPlannedDays / s.loggedDays) * 100) : null,
  }));
}
