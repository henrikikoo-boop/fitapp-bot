import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db, unwrap, unwrapMaybe, type Plan } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { getDrizzleConnection } from '../db/drizzle/client.js';

/**
 * Sessões de treino usadas pelo bot (Etapa 7).
 *
 * A RPC `apply_student_workout_operation` exige `students.auth_user_id` (fluxo
 * do app mobile). Alunos do Telegram/self-serve não têm auth — gravação
 * direta nas mesmas tabelas, com `operation_id` único em `workout_sets` pra
 * manter a idempotência do contrato mobile.
 */

export interface PlanDayExercise {
  index: number;
  name: string;
  sets: number;
  reps: string;
  rest_s: number | null;
  notes: string | null;
  exerciseId?: string;
  equipment?: string[];
  instructions?: string;
  videoUrl?: string;
}

export interface PlanDaySession {
  key: string;
  focus: string;
  exercises: PlanDayExercise[];
}

export interface WorkoutSetRow {
  id: string;
  exercise_index: number;
  set_index: number;
  weight_kg: number | string | null;
  reps: number | null;
  completed_at: string | null;
  exercise_id?: string | null;
}

export interface WorkoutSessionRow {
  id: string;
  student_id: string;
  plan_id: string;
  session_key: string;
  session_date: string;
  status: 'in_progress' | 'completed';
  started_at: string;
  completed_at: string | null;
  sets: WorkoutSetRow[];
}

/** Espelha `planSession` de `api/student.ts` — qual sessão do plano toca hoje. */
export function resolvePlanDaySession(plan: Plan, date: string): PlanDaySession | null {
  const content = plan.content as {
    sessions?: Array<{
      day?: string;
      focus?: string;
      exercises?: Array<{
        name?: string;
        sets?: number;
        reps?: string;
        rest_s?: number;
        notes?: string;
        exercise_id?: string;
        equipment?: string[];
        instructions?: string;
        video_url?: string;
      }>;
    }>;
  };
  const sessions = Array.isArray(content.sessions) ? content.sessions : [];
  if (!sessions.length) return null;
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  const index = weekday % sessions.length;
  const raw = sessions[index]!;
  return {
    key: raw.day?.trim() || `session-${index + 1}`,
    focus: raw.focus ?? 'Treino do dia',
    exercises: (raw.exercises ?? []).map((exercise, exerciseIndex) => ({
      index: exerciseIndex,
      name: exercise.name ?? `Exercício ${exerciseIndex + 1}`,
      sets: Math.min(Math.max(Math.trunc(exercise.sets ?? 1), 1), 100),
      reps: exercise.reps ?? 'conforme orientação',
      rest_s: exercise.rest_s ?? null,
      notes: exercise.notes ?? null,
      ...(exercise.exercise_id ? { exerciseId: exercise.exercise_id } : {}),
      ...(exercise.equipment ? { equipment: exercise.equipment } : {}),
      ...(exercise.instructions ? { instructions: exercise.instructions } : {}),
      ...(exercise.video_url ? { videoUrl: exercise.video_url } : {}),
    })),
  };
}

export async function getWorkoutSessionState(
  studentId: string,
  planId: string,
  date: string,
): Promise<WorkoutSessionRow | null> {
  const session = unwrapMaybe<Omit<WorkoutSessionRow, 'sets'>>(
    await db
      .from('workout_sessions')
      .select('id, student_id, plan_id, session_key, session_date, status, started_at, completed_at')
      .eq('student_id', studentId)
      .eq('plan_id', planId)
      .eq('session_date', date)
      .maybeSingle(),
  );
  if (!session) return null;
  const sets = unwrap<WorkoutSetRow[]>(
    await db
      .from('workout_sets')
      .select('id, exercise_index, set_index, weight_kg, reps, completed_at, exercise_id')
      .eq('session_id', session.id)
      .order('exercise_index')
      .order('set_index'),
  );
  return { ...session, sets };
}

export async function startWorkoutSession(input: {
  studentId: string;
  planId: string;
  sessionKey: string;
  sessionDate: string;
}): Promise<WorkoutSessionRow> {
  const existing = await getWorkoutSessionState(input.studentId, input.planId, input.sessionDate);
  if (existing) return existing;

  // Upsert (não insert simples) por causa da corrida entre a checagem acima
  // e esta escrita — duas mensagens quase simultâneas do mesmo aluno (ex.:
  // retry de job após timeout) podiam disparar o unique(student, plan, date)
  // da 0017 e derrubar com um erro de banco não tratado, em vez de
  // simplesmente reaproveitar a sessão que já existe.
  // `ignoreDuplicates: true` → ON CONFLICT DO NOTHING: numa corrida real, a
  // tentativa perdedora não retorna linha nenhuma (não é erro, só um upsert
  // que não escreveu nada) — por isso não usa `.select().single()` aqui, só
  // dispara o upsert e busca o estado autoritativo logo depois.
  const { error } = await db
    .from('workout_sessions')
    .upsert(
      {
        student_id: input.studentId,
        plan_id: input.planId,
        session_key: input.sessionKey.slice(0, 120),
        session_date: input.sessionDate,
        status: 'in_progress',
      },
      { onConflict: 'student_id,plan_id,session_date', ignoreDuplicates: true },
    );
  if (error) throw error;

  const state = await getWorkoutSessionState(input.studentId, input.planId, input.sessionDate);
  if (!state) throw new DomainError('Não consegui abrir a sessão de treino.');
  return state;
}

export async function logWorkoutSet(input: {
  sessionId: string;
  exerciseIndex: number;
  setIndex: number;
  weightKg: number;
  reps: number;
  exerciseId?: string | null;
  operationId?: string;
}): Promise<WorkoutSetRow> {
  const operationId = input.operationId ?? `bot:set:${input.sessionId}:${input.exerciseIndex}:${input.setIndex}:${randomUUID()}`;

  // Idempotência: mesmo operation_id não duplica.
  const prior = unwrapMaybe<WorkoutSetRow>(
    await db.from('workout_sets').select('id, exercise_index, set_index, weight_kg, reps, completed_at, exercise_id')
      .eq('operation_id', operationId).maybeSingle(),
  );
  if (prior) return prior;

  const session = unwrapMaybe<{ id: string; status: string }>(
    await db.from('workout_sessions').select('id, status').eq('id', input.sessionId).maybeSingle(),
  );
  if (!session || session.status === 'completed') {
    throw new DomainError('Essa sessão de treino não está aberta pra registrar séries.');
  }

  const upserted = unwrap<WorkoutSetRow>(
    await db
      .from('workout_sets')
      .upsert(
        {
          session_id: input.sessionId,
          exercise_index: input.exerciseIndex,
          set_index: input.setIndex,
          weight_kg: input.weightKg,
          reps: input.reps,
          operation_id: operationId,
          completed_at: new Date().toISOString(),
          ...(input.exerciseId ? { exercise_id: input.exerciseId } : {}),
        },
        { onConflict: 'session_id,exercise_index,set_index' },
      )
      .select('id, exercise_index, set_index, weight_kg, reps, completed_at, exercise_id')
      .single(),
  );

  // Upsert do supabase pode não atualizar exercise_id se a coluna for nova —
  // reforça quando temos o id do catálogo.
  if (input.exerciseId && upserted.exercise_id !== input.exerciseId) {
    await db.from('workout_sets').update({ exercise_id: input.exerciseId }).eq('id', upserted.id);
    return { ...upserted, exercise_id: input.exerciseId };
  }
  return upserted;
}

export async function completeWorkoutSession(sessionId: string): Promise<WorkoutSessionRow> {
  const updated = unwrap<Omit<WorkoutSessionRow, 'sets'>>(
    await db
      .from('workout_sessions')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', sessionId)
      .select('id, student_id, plan_id, session_key, session_date, status, started_at, completed_at')
      .single(),
  );
  const sets = unwrap<WorkoutSetRow[]>(
    await db
      .from('workout_sets')
      .select('id, exercise_index, set_index, weight_kg, reps, completed_at, exercise_id')
      .eq('session_id', sessionId)
      .order('exercise_index')
      .order('set_index'),
  );
  return { ...updated, sets };
}

/** Última carga/rep registrada pra um exercício do catálogo (contexto no prompt). */
export async function lastLoadForExercise(
  studentId: string,
  exerciseId: string,
): Promise<{ weightKg: number; reps: number; completedAt: string } | null> {
  const { db: drizzle } = getDrizzleConnection();
  const result = await drizzle.execute(sql`
    select ws.weight_kg, ws.reps, ws.completed_at
    from workout_sets ws
    join workout_sessions s on s.id = ws.session_id
    where s.student_id = ${studentId}
      and ws.exercise_id = ${exerciseId}
      and ws.weight_kg is not null
      and ws.reps is not null
    order by ws.completed_at desc nulls last
    limit 1
  `);
  const row = result.rows[0] as { weight_kg: string | number; reps: number; completed_at: string } | undefined;
  if (!row) return null;
  const weightKg = Number(row.weight_kg);
  const reps = Number(row.reps);
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps)) return null;
  return { weightKg, reps, completedAt: row.completed_at };
}
