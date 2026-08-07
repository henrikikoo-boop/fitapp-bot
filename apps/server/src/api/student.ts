import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  anamnesisDraftRequestSchema,
  consentRequestSchema,
  idSchema,
  onboardingResponseSchema,
  workoutOperationRequestSchema,
  workoutOperationResponseSchema,
  checkinRequestSchema,
  nutritionActionRequestSchema,
  measurementRequestSchema,
  privacyConsentRequestSchema,
  syncPushRequestSchema,
  idempotencyKeySchema,
  exerciseSearchParamsSchema,
  exerciseListResponseSchema,
} from '@fitapp/contracts';
import { requireAuthenticated, requireStudent, type AuthenticatedRequest } from './auth.js';
import { registerDeviceRoutes, revokeStudentDevices } from '../notifications/devices.js';
import { db, unwrap, unwrapMaybe, type Plan, type Student } from '../lib/db.js';
import { getActivePlan } from '../repos/plans.js';
import { listCheckins, listMeasurements, todayInTimezone } from '../repos/tracking.js';
import { lookupExercises, listExerciseCandidates } from '../repos/exercises.js';
import { ANAMNESIS_STEPS, nextStep, splitAnswers, type AnswerValue } from '../flows/anamnesis.js';
import { payloadHash } from '../repos/phase4.js';
import {
  applyStudentNutritionOperation,
  applyStudentTrackingOperation,
  deleteStudentAccount,
  getPrivacySnapshot,
  listStudentNutrition,
  publishedDietPlan,
  requestStudentExport,
  updateStudentPrivacyConsents,
} from '../repos/student-mvp.js';
import { createProgressPhotoUpload, removeProgressPhoto, signedPhotoUrl } from '../repos/media.js';
import { metrics } from '../observability/metrics.js';
import { features } from '../config.js';

const studentAppColumns =
  'id, status, full_name, email, birth_date, sex, height_cm, timezone, locale, ' +
  'terms_accepted_at, health_disclaimer_ack_at, privacy_consent_at, ' +
  'data_processing_consent_at, communications_consent_at';

function toStudentApp(student: Student) {
  return {
    id: student.id,
    status: student.status,
    full_name: student.full_name,
    email: student.email,
    birth_date: student.birth_date,
    sex: student.sex,
    height_cm: student.height_cm,
    timezone: student.timezone,
    locale: student.locale,
    terms_accepted_at: student.terms_accepted_at,
    health_disclaimer_ack_at: student.health_disclaimer_ack_at,
    privacy_consent_at: student.privacy_consent_at ?? null,
    data_processing_consent_at: student.data_processing_consent_at ?? null,
    communications_consent_at: student.communications_consent_at ?? null,
  };
}

function nextAnamnesisStep(answers: Record<string, AnswerValue>): string | null {
  for (const step of ANAMNESIS_STEPS) {
    if (!step.skipIf?.(answers) && !Object.prototype.hasOwnProperty.call(answers, step.id)) return step.id;
  }
  return null;
}

function operationId(request: AuthenticatedRequest): string {
  const value = request.headers['x-operation-id'] ?? request.headers['idempotency-key'];
  return typeof value === 'string' && value.length > 0 ? value : randomUUID();
}

function sendStudentError(reply: { code: (status: number) => { send: (body: unknown) => unknown } }, error: unknown) {
  if (error instanceof z.ZodError) return reply.code(400).send({ error: 'requisição inválida', code: 'invalid_request', issues: error.issues });
  const candidate = error as { code?: string; message?: string } | null;
  if (candidate?.code === '22023' || /operation_id_reused/i.test(candidate?.message ?? '')) {
    return reply.code(409).send({ error: 'operação já usada com dados diferentes', code: 'operation_conflict' });
  }
  if (candidate?.code === '42501' || /student_identity_required|workout_plan_not_found|workout_session_not_found/i.test(candidate?.message ?? '')) {
    return reply.code(403).send({ error: 'recurso não encontrado', code: 'forbidden' });
  }
  return reply.code(500).send({ error: 'erro interno', code: 'internal_error' });
}

async function loadLatestAnamnesis(studentId: string): Promise<Record<string, unknown> | null> {
  return unwrapMaybe<Record<string, unknown>>(
    await db.from('anamneses').select('id, version, answers, completed_at')
      .eq('student_id', studentId).order('version', { ascending: false }).limit(1).maybeSingle(),
  );
}

function planSession(plan: Plan, date: string) {
  const content = plan.content as {
    sessions?: Array<{
      day?: string; focus?: string;
      exercises?: Array<{
        name?: string; sets?: number; reps?: string; rest_s?: number; notes?: string;
        // Presentes só em planos gerados depois da Etapa 5/Fase 4 — templates
        // e planos antigos não têm, por isso tudo aqui é opcional.
        exercise_id?: string; equipment?: string[]; instructions?: string; video_url?: string;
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

async function sessionState(studentId: string, planId: string, date: string) {
  const session = unwrapMaybe<Record<string, unknown>>(
    await db.from('workout_sessions').select('id, session_key, session_date, status, started_at, completed_at')
      .eq('student_id', studentId).eq('plan_id', planId).eq('session_date', date).maybeSingle(),
  );
  if (!session) return null;
  const sets = unwrap<Array<Record<string, unknown>>>(
    await db.from('workout_sets').select('id, exercise_index, set_index, weight_kg, reps, completed_at')
      .eq('session_id', session.id).order('exercise_index').order('set_index'),
  );
  return { ...session, sets };
}

function migrationUnavailable(error: unknown): boolean {
  return /apply_student_(nutrition|tracking)_operation|student_nutrition|student_privacy/i.test(String(error));
}

function parsedOperationId(request: AuthenticatedRequest): string {
  return idempotencyKeySchema.parse(operationId(request));
}

async function deleteAccountRoute(request: AuthenticatedRequest, reply: FastifyReply) {
  try {
    const authUserId = request.userId!;
    const existing = unwrapMaybe<{ operation_id: string }>(await db.from('student_account_deletion_requests')
      .select('operation_id').eq('auth_user_id', authUserId).maybeSingle());
    if (existing) return { status: 'accepted', operationId: existing.operation_id };
    const student = unwrapMaybe<{ id: string }>(await db.from('students').select('id').eq('auth_user_id', authUserId).maybeSingle());
    if (!student) return reply.code(403).send({ error: 'usuário sem perfil de aluno', code: 'student_profile_required' });
    const operation = parsedOperationId(request);
    await deleteStudentAccount(student.id, authUserId, operation);
    return { status: 'accepted', operationId: operation };
  } catch (error) { return sendStudentError(reply, error); }
}

export function registerStudentAppRoutes(app: FastifyInstance): void {
  // Remains authenticated-only, but outside requireStudent so a retry after
  // erasure returns the same idempotent result instead of a 403.
  app.register(async (api) => {
    api.delete('/account', { preHandler: requireAuthenticated }, deleteAccountRoute);
  }, { prefix: '/student' });

  app.register(async (api) => {
    api.addHook('preHandler', requireStudent);

    registerDeviceRoutes(api, 'student');

    api.get('/me', async (request: AuthenticatedRequest, reply) => {
      try {
        const student = unwrap<Student>(await db.from('students').select(studentAppColumns).eq('id', request.student!.id).single());
        return { student: toStudentApp(student) };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.get('/onboarding', async (request: AuthenticatedRequest, reply) => {
      try {
        const student = unwrap<Student>(await db.from('students').select(studentAppColumns).eq('id', request.student!.id).single());
        const anamnesis = await loadLatestAnamnesis(student.id);
        const answers = (anamnesis?.answers ?? {}) as Record<string, AnswerValue>;
        return onboardingResponseSchema.parse({
          student: toStudentApp(student),
          anamnesis: anamnesis ? { id: anamnesis.id, version: anamnesis.version, answers: anamnesis.answers, completed_at: anamnesis.completed_at } : null,
          next_step_id: nextAnamnesisStep(answers),
        });
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.patch('/onboarding/consents', async (request: AuthenticatedRequest, reply) => {
      try {
        const input = consentRequestSchema.parse(request.body);
        const now = new Date().toISOString();
        const patch: Record<string, string> = {};
        if (input.terms) patch.terms_accepted_at = now;
        if (input.health_disclaimer) patch.health_disclaimer_ack_at = now;
        if (input.privacy) patch.privacy_consent_at = now;
        if (input.data_processing) patch.data_processing_consent_at = now;
        if (input.communications) patch.communications_consent_at = now;
        const student = unwrap<Student>(await db.from('students').update(patch).eq('id', request.student!.id).select(studentAppColumns).single());
        return { student: toStudentApp(student) };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.put('/anamnesis', async (request: AuthenticatedRequest, reply) => {
      try {
        const input = anamnesisDraftRequestSchema.parse(request.body);
        const answers = input.answers as Record<string, AnswerValue>;
        for (const key of Object.keys(answers)) if (!ANAMNESIS_STEPS.some((step) => step.id === key)) {
          throw new z.ZodError([{ code: 'custom', path: ['answers', key], message: 'pergunta desconhecida' }]);
        }
        const canComplete = nextAnamnesisStep(answers) === null;
        if (input.completed && !canComplete) throw new z.ZodError([{ code: 'custom', path: ['completed'], message: 'anamnese incompleta' }]);
        const split = splitAnswers(answers);
        const operation = operationId(request);
        const payload = { answers: split.raw, studentPatch: split.studentPatch, anamnesisColumns: split.anamnesisColumns, completed: input.completed };
        const applied = await db.rpc('apply_student_anamnesis_operation', {
          p_student_id: request.student!.id,
          p_operation_id: operation,
          p_payload: payload,
          p_request_hash: payloadHash(payload),
        });
        if (applied.error) throw applied.error;
        const result = applied.data as { status?: string; error?: { code?: string; error?: string } };
        if (result.status !== 'accepted') return reply.code(400).send({ error: result.error?.error ?? 'anamnese rejeitada', code: result.error?.code ?? 'anamnesis_rejected', operationId: operation });
        const anamnesis = await loadLatestAnamnesis(request.student!.id);
        if (!anamnesis) throw new Error('anamnese não encontrada após gravação');
        const student = unwrap<Student>(await db.from('students').select(studentAppColumns).eq('id', request.student!.id).single());
        return { student: toStudentApp(student), anamnesis, next_step_id: nextAnamnesisStep(answers) };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.get('/today', async (request: AuthenticatedRequest, reply) => {
      try {
        const student = request.student!;
        const date = todayInTimezone(student.timezone);
        const plan = await getActivePlan(student.id, 'workout');
        const session = plan ? planSession(plan, date) : null;
        const activeSession = plan && session ? await sessionState(student.id, plan.id, date) : null;
        return {
          date,
          student: { id: student.id, full_name: student.full_name, status: student.status },
          workout: plan && session ? { plan: { id: plan.id, title: plan.title, version: plan.version }, session, active_session: activeSession } : null,
        };
      } catch (error) { return sendStudentError(reply, error); }
    });

    // Etapa 5 (PLANO_MELHORIAS_UX_TRACKING.md): catálogo de exercícios —
    // busca por nome (`q`) ou navegação por músculo/equipamento. Sem `q`,
    // devolve os candidatos do músculo/equipamento pedido (útil pra montar
    // um treino manual); com `q`, busca por nome/alias.
    api.get('/exercises', async (request: AuthenticatedRequest, reply) => {
      try {
        const params = exerciseSearchParamsSchema.parse(request.query);
        const exercises = params.q
          ? await lookupExercises(params.q, 20)
          : await listExerciseCandidates({
              muscleGroups: params.muscle ? [params.muscle] : undefined,
              equipment: params.equipment ? [params.equipment] : undefined,
              limit: 40,
            });
        return exerciseListResponseSchema.parse({
          exercises: exercises.map((e) => ({
            id: e.id, sourceCode: e.sourceCode, externalCode: e.externalCode, name: e.name,
            aliases: e.aliases, movementPattern: e.movementPattern, primaryMuscle: e.primaryMuscle,
            secondaryMuscles: e.secondaryMuscles, equipment: e.equipment, difficulty: e.difficulty,
            unilateral: e.unilateral, compound: e.compound, contraindicationTags: e.contraindicationTags,
            techniqueRequirements: e.techniqueRequirements, instructions: e.instructions,
            alternatives: e.alternatives, imageUrl: e.imageUrl, videoUrl: e.videoUrl,
          })),
        });
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.get('/nutrition', async (request: AuthenticatedRequest, reply) => {
      try {
        const date = todayInTimezone(request.student!.timezone);
        const [plan, data] = await Promise.all([
          getActivePlan(request.student!.id, 'diet'),
          listStudentNutrition(request.student!.id, date),
        ]);
        return { date, plan: publishedDietPlan(plan), adherence: data.adherence, today_entries: data.todayEntries, favorites: data.favorites };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.post('/nutrition/actions', async (request: AuthenticatedRequest, reply) => {
      try {
        const input = nutritionActionRequestSchema.parse(request.body);
        const operation = parsedOperationId(request);
        const result = await applyStudentNutritionOperation({
          studentId: request.student!.id,
          operationId: operation,
          action: input.action,
          payload: { ...input },
        });
        if (result.status !== 'accepted') return reply.code(400).send({ error: 'ação nutricional rejeitada', code: 'nutrition_action_rejected', operationId: operation });
        return { ...result, operationId: operation };
      } catch (error) {
        if (migrationUnavailable(error)) return reply.code(503).send({ error: 'nutrição temporariamente indisponível', code: 'migration_required' });
        return sendStudentError(reply, error);
      }
    });

    api.get('/tracking', async (request: AuthenticatedRequest, reply) => {
      try {
        const query = z.object({ sinceDays: z.coerce.number().int().min(1).max(365).default(90), limit: z.coerce.number().int().min(1).max(200).default(100) }).parse(request.query);
        const [checkins, measurements] = await Promise.all([
          listCheckins(request.student!.id, query.sinceDays),
          listMeasurements(request.student!.id, query.limit),
        ]);
        const weights = measurements.filter((item) => item.weight_kg !== null).sort((a, b) => b.measured_at.localeCompare(a.measured_at));
        const latest = weights[0]?.weight_kg ?? null;
        const oldest = weights.at(-1)?.weight_kg ?? null;
        return {
          checkins: checkins.slice(0, query.limit),
          measurements,
          summary: { latest_weight_kg: latest, weight_delta_kg: latest !== null && oldest !== null ? Number((latest - oldest).toFixed(2)) : null, latest_measured_at: weights[0]?.measured_at ?? null },
        };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.post('/check-ins', async (request: AuthenticatedRequest, reply) => {
      try {
        const input = checkinRequestSchema.parse(request.body);
        const operation = parsedOperationId(request);
        const result = await applyStudentTrackingOperation({ studentId: request.student!.id, operationId: operation, entity: 'checkin', payload: input });
        if (result.status !== 'accepted' || !result.checkin) return reply.code(409).send({ error: 'check-in em conflito; histórico é somente acréscimo', code: 'append_only_conflict', operationId: operation });
        return { checkin: result.checkin, idempotency: { operationId: operation } };
      } catch (error) {
        if (migrationUnavailable(error)) return reply.code(503).send({ error: 'check-in temporariamente indisponível', code: 'migration_required' });
        return sendStudentError(reply, error);
      }
    });

    api.post('/measurements', async (request: AuthenticatedRequest, reply) => {
      try {
        const input = measurementRequestSchema.parse(request.body);
        const operation = parsedOperationId(request);
        const result = await applyStudentTrackingOperation({ studentId: request.student!.id, operationId: operation, entity: 'measurement', payload: input });
        if (result.status !== 'accepted' || !result.measurement) return reply.code(409).send({ error: 'medição em conflito', code: 'append_only_conflict', operationId: operation });
        return { measurement: result.measurement, idempotency: { operationId: operation } };
      } catch (error) {
        if (migrationUnavailable(error)) return reply.code(503).send({ error: 'medição temporariamente indisponível', code: 'migration_required' });
        return sendStudentError(reply, error);
      }
    });

    api.post('/sync/push', async (request: AuthenticatedRequest, reply) => {
      try {
        if (!features.offlineSync) return reply.code(503).send({ error: 'sincronização offline temporariamente desativada', code: 'offline_sync_disabled', requestId: request.id });
        const input = syncPushRequestSchema.parse(request.body);
        const results: Array<Record<string, unknown>> = [];
        for (const operation of input.operations) {
          if ((operation.entity !== 'checkin' && operation.entity !== 'measurement') || operation.action !== 'upsert') {
            results.push({ operationId: operation.operationId, status: 'rejected', error: { error: 'entidade ou ação não habilitada', code: 'unsupported_entity' } });
            continue;
          }
          const result = await applyStudentTrackingOperation({ studentId: request.student!.id, operationId: operation.operationId, entity: operation.entity, payload: operation.payload });
          metrics.increment('sync_operations_total', { surface: 'student', entity: operation.entity, status: String(result.status) });
          results.push({ operationId: operation.operationId, status: result.status, ...(result.error ? { error: result.error } : {}) });
        }
        return { results };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.get('/progress-photos', async (request: AuthenticatedRequest, reply) => {
      try {
        const rows = unwrap<Array<{ id: string; storage_path: string; captured_on: string; created_at: string }>>(await db.from('student_progress_photos')
          .select('id, storage_path, captured_on, created_at').eq('student_id', request.student!.id).is('deleted_at', null).order('created_at', { ascending: false }));
        const photos = await Promise.all(rows.map(async (row) => ({ id: row.id, captured_on: row.captured_on, created_at: row.created_at, url: await signedPhotoUrl(row.storage_path, 900) })));
        return { photos };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.post('/progress-photos/upload', async (request: AuthenticatedRequest, reply) => {
      try {
        const input = z.object({
          mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/heic']),
          capturedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        }).parse(request.body);
        const consent = unwrapMaybe<{ granted: boolean }>(await db.from('student_privacy_consents').select('granted')
          .eq('student_id', request.student!.id).eq('consent_kind', 'progress_photos').maybeSingle());
        if (!consent?.granted) return reply.code(403).send({ error: 'consentimento de fotos necessário', code: 'progress_photo_consent_required' });
        const upload = await createProgressPhotoUpload(request.student!.id, input.mimeType);
        const photo = unwrap<{ id: string; captured_on: string; created_at: string }>(await db.from('student_progress_photos')
          .insert({ student_id: request.student!.id, storage_path: upload.path, captured_on: input.capturedOn ?? todayInTimezone(request.student!.timezone), metadata: {} })
          .select('id, captured_on, created_at').single());
        return { photo: { ...photo, url: null }, upload };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.delete('/progress-photos/:photoId', async (request: AuthenticatedRequest, reply) => {
      try {
        const { photoId } = z.object({ photoId: idSchema }).parse(request.params);
        const row = unwrapMaybe<{ storage_path: string }>(await db.from('student_progress_photos').select('storage_path')
          .eq('id', photoId).eq('student_id', request.student!.id).is('deleted_at', null).maybeSingle());
        if (!row) return reply.code(404).send({ error: 'foto não encontrada', code: 'not_found' });
        await removeProgressPhoto(row.storage_path);
        unwrap(await db.from('student_progress_photos').update({ deleted_at: new Date().toISOString() })
          .eq('id', photoId).eq('student_id', request.student!.id).select('id').single());
        return { status: 'deleted' as const };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.get('/privacy', async (request: AuthenticatedRequest, reply) => {
      try { return await getPrivacySnapshot(request.student!.id, request.userId!); }
      catch (error) { return sendStudentError(reply, error); }
    });

    api.patch('/privacy/consents', async (request: AuthenticatedRequest, reply) => {
      try {
        const input = privacyConsentRequestSchema.parse(request.body);
        await updateStudentPrivacyConsents(request.student!.id, input);
        if (input.communications === false) await revokeStudentDevices(request.student!.id);
        return await getPrivacySnapshot(request.student!.id, request.userId!);
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.post('/privacy/export', async (request: AuthenticatedRequest, reply) => {
      try {
        const item = await requestStudentExport(request.userId!, request.student!.id, parsedOperationId(request));
        return { id: item.id, status: item.status, requested_at: item.created_at };
      } catch (error) { return sendStudentError(reply, error); }
    });

    api.post('/workouts/operations', async (request: AuthenticatedRequest, reply) => {
      try {
        const input = workoutOperationRequestSchema.parse(request.body);
        const operation = operationId(request);
        const payload: Record<string, unknown> = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
        const result = await db.rpc('apply_student_workout_operation', {
          p_student_id: request.student!.id,
          p_operation_id: operation,
          p_action: input.action,
          p_payload: payload,
          p_request_hash: payloadHash({ action: input.action, payload }),
        });
        if (result.error) throw result.error;
        const raw = result.data as Record<string, unknown>;
        const session = raw.session as Record<string, unknown> | undefined;
        const hydrated = session?.id
          ? await sessionState(request.student!.id, String((session as { id: string }).id), String(session.session_date ?? ''))
          : undefined;
        return reply.code(200).send(workoutOperationResponseSchema.parse({
          ...raw,
          operationId: operation,
          ...(hydrated ? { session: hydrated } : {}),
        }));
      } catch (error) { return sendStudentError(reply, error); }
    });
  }, { prefix: '/student' });
}
