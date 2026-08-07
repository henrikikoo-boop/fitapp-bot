import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  checkinRequestSchema,
  idSchema,
  operationIdSchema,
  paginationQuerySchema,
  syncPullQuerySchema,
  syncPushRequestSchema,
  type SyncOperationResult,
  trackingQuerySchema,
  type PublicStudent,
} from '@fitapp/contracts';
import { registerHealthRoute } from './health.js';
import { requireCoach, assertOwnsStudent, type AuthenticatedRequest } from './auth.js';
import { db, unwrap, unwrapMaybe, type Coach, type Student } from '../lib/db.js';
import { ForbiddenError, ServiceUnavailableError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { listCheckins, listMeasurements, upsertCheckin } from '../repos/tracking.js';
import { applyCheckinOperation } from '../repos/phase4.js';
import { registerStudentAppRoutes } from './student.js';
import { registerCoachMobileRoutes } from './routes/coach-mobile.js';
import { registerPlanRoutes } from './routes/plans.js';
import { metrics } from '../observability/metrics.js';
import { features } from '../config.js';

const studentColumns =
  'id, profile, status, full_name, email, birth_date, sex, height_cm, ' +
  'timezone, locale, terms_accepted_at, health_disclaimer_ack_at, last_seen_at, created_at';

/**
 * Alunos vinculados a um coach — usado só pelo namespace `/v1` legado do app
 * do coach (`requireCoach`). Como `coaches`/`students.coach_id` não existem
 * mais no schema (Fase 1/Sprint 2, remoção do fluxo profissional), essa rota
 * fica inalcançável na prática — `requireCoach` nunca autentica ninguém.
 * Mantido compilando de propósito em vez de reescrito: dismantle-la de
 * verdade é trabalho do backend do app do coach, fora do escopo desta
 * sessão (bots de Telegram/WhatsApp).
 */
async function listStudentsOfCoach(coachId: string): Promise<Student[]> {
  return unwrap<Student[]>(
    await db.from('students').select(studentColumns).eq('coach_id', coachId).order('created_at', { ascending: false }),
  );
}

/** Only fields intended for the public API are copied from the service-role row. */
export function toPublicStudent(student: Student, lastCheckinAt: string | null = null): PublicStudent {
  return {
    id: student.id,
    profile: student.profile,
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
    last_seen_at: student.last_seen_at,
    created_at: student.created_at,
    last_checkin_at: lastCheckinAt,
  };
}

function encodeCursor(student: Student): string {
  return Buffer.from(JSON.stringify({ createdAt: student.created_at, id: student.id }), 'utf8')
    .toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    const parsed = z.object({ createdAt: z.string(), id: z.string().uuid() }).safeParse(value);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function sendV1Error(reply: FastifyReply, error: unknown) {
  const requestId = reply.request.id;
  if (error instanceof z.ZodError) {
    return reply.code(400).send({
      error: 'requisição inválida',
      code: 'invalid_request',
      requestId,
      issues: error.issues,
    });
  }
  if (error instanceof ForbiddenError) {
    return reply.code(403).send({
      error: 'recurso não encontrado',
      code: 'forbidden',
      requestId,
    });
  }
  if (error instanceof ServiceUnavailableError) {
    return reply.code(503).send({
      error: 'serviço temporariamente indisponível',
      code: 'service_unavailable',
      requestId,
    });
  }
  if (isOperationConflict(error)) {
    return reply.code(409).send({
      error: 'operação já usada com dados diferentes',
      code: 'operation_conflict',
      requestId,
    });
  }
  logger.error({ err: error, requestId }, 'erro não tratado na API v1');
  return reply.code(500).send({ error: 'erro interno', code: 'internal_error', requestId });
}

function isOperationConflict(error: unknown): boolean {
  const candidate = error as { code?: string; message?: string } | null;
  return candidate?.code === '22023' || /operation_id_reused_with_different_payload/i.test(candidate?.message ?? '');
}

function operationId(request: AuthenticatedRequest): string {
  const value = request.headers['x-operation-id'] ?? request.headers['idempotency-key'];
  return typeof value === 'string' && value.length > 0 ? operationIdSchema.parse(value) : randomUUID();
}

function checkinPayload(studentId: string, input: z.infer<typeof checkinRequestSchema>): Record<string, unknown> {
  return { studentId, ...input };
}

function resultError(requestId: string, code: string, error: string) {
  return { error, code, requestId };
}

async function loadOwnedStudent(coachId: string, studentId: string): Promise<Student> {
  if (!(await assertOwnsStudent(coachId, studentId))) throw new ForbiddenError('Aluno não encontrado.');
  return unwrap<Student>(
    await db.from('students').select(studentColumns).eq('id', studentId).eq('coach_id', coachId).single(),
  );
}

function registerProfileRoute(api: FastifyInstance): void {
  api.get('/me', async (request: AuthenticatedRequest, reply) => {
    try {
      const coach = request.coach as Coach;
      return {
        coach: {
          id: coach.id,
          full_name: coach.full_name,
          email: coach.email,
          phone: coach.phone,
          professional_reg: coach.professional_reg,
          profession: coach.profession,
          timezone: coach.timezone,
          locale: coach.locale,
          seat_limit: coach.seat_limit,
          onboarded_at: coach.onboarded_at,
        },
      };
    } catch (error) {
      return sendV1Error(reply, error);
    }
  });
}

function registerAccessRoutes(api: FastifyInstance): void {
  api.get('/entitlement', async (request: AuthenticatedRequest, reply) => {
    try {
      const entitlement = unwrapMaybe<Record<string, unknown>>(
        await db.from('billing_entitlements')
          .select('id, status, source, starts_at, ends_at, billing_plans!inner(code, audience)')
          .eq('coach_id', request.coach!.id)
          .in('status', ['trialing', 'active', 'past_due'])
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      );
      if (!entitlement) return { entitlement: null };
      const plan = entitlement.billing_plans as { code?: string; audience?: string } | null;
      return {
        entitlement: {
          id: entitlement.id,
          plan_code: plan?.code,
          audience: plan?.audience,
          status: entitlement.status,
          source: entitlement.source,
          starts_at: entitlement.starts_at,
          ends_at: entitlement.ends_at,
        },
      };
    } catch (error) {
      return sendV1Error(reply, error);
    }
  });
}

function registerStudentRoutes(api: FastifyInstance): void {
  api.get('/students', async (request: AuthenticatedRequest, reply) => {
    try {
      const query = paginationQuerySchema.parse(request.query);
      const students = (await listStudentsOfCoach(request.coach!.id))
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
      const cursor = query.cursor ? decodeCursor(query.cursor) : null;
      if (query.cursor && !cursor) throw new z.ZodError([{ code: 'custom', path: ['cursor'], message: 'cursor inválido' }]);

      const start = cursor
        ? students.findIndex((student) =>
            student.created_at < cursor.createdAt ||
            (student.created_at === cursor.createdAt && student.id < cursor.id))
        : 0;
      const offset = start < 0 ? students.length : start;
      const pageStudents = students.slice(offset, offset + query.limit);
      const ids = pageStudents.map((student) => student.id);
      const checkins = ids.length
        ? unwrap<{ student_id: string; reference_date: string }[]>(
            await db.from('checkins').select('student_id, reference_date')
              .in('student_id', ids).order('reference_date', { ascending: false }),
          )
        : [];
      const lastByStudent = new Map<string, string>();
      for (const checkin of checkins) {
        if (!lastByStudent.has(checkin.student_id)) lastByStudent.set(checkin.student_id, checkin.reference_date);
      }
      const nextStudent = students[offset + query.limit];
      return {
        students: pageStudents.map((student) => toPublicStudent(student, lastByStudent.get(student.id) ?? null)),
        page: {
          nextCursor: nextStudent ? encodeCursor(pageStudents[pageStudents.length - 1]!) : null,
          hasMore: Boolean(nextStudent),
        },
      };
    } catch (error) {
      return sendV1Error(reply, error);
    }
  });

  api.get('/students/:studentId', async (request: AuthenticatedRequest, reply) => {
    try {
      const { studentId } = z.object({ studentId: z.string().uuid() }).parse(request.params);
      const student = await loadOwnedStudent(request.coach!.id, studentId);
      const latest = unwrapMaybe<{ reference_date: string }>(
        await db.from('checkins').select('reference_date').eq('student_id', studentId)
          .order('reference_date', { ascending: false }).limit(1).maybeSingle(),
      );
      return { student: toPublicStudent(student, latest?.reference_date ?? null) };
    } catch (error) {
      return sendV1Error(reply, error);
    }
  });
}

function registerTrackingRoutes(api: FastifyInstance): void {
  api.get('/students/:studentId/tracking', async (request: AuthenticatedRequest, reply) => {
    try {
      const { studentId } = z.object({ studentId: z.string().uuid() }).parse(request.params);
      const query = trackingQuerySchema.parse(request.query);
      await loadOwnedStudent(request.coach!.id, studentId);
      const [checkins, measurements] = await Promise.all([
        listCheckins(studentId, query.sinceDays),
        listMeasurements(studentId, query.limit),
      ]);
      return { checkins: checkins.slice(0, query.limit), measurements };
    } catch (error) {
      return sendV1Error(reply, error);
    }
  });

  api.post('/students/:studentId/check-ins', async (request: AuthenticatedRequest, reply) => {
    try {
      const { studentId } = z.object({ studentId: z.string().uuid() }).parse(request.params);
      const input = checkinRequestSchema.parse(request.body);
      await loadOwnedStudent(request.coach!.id, studentId);
      const operation = operationId(request);
      const payload = checkinPayload(studentId, input);
      let applied;
      try {
        applied = await applyCheckinOperation({
          coachId: request.coach!.id,
          operationId: operation,
          action: 'upsert',
          payload,
        });
      } catch (error) {
        // A pre-Phase-4 database remains compatible with the legacy API. It
        // does not claim durable idempotency until migration 0016 is present.
        if (!String(error).includes('phase4 migration unavailable')) throw error;
      }
      if (applied) {
        if (applied.result.status === 'conflict') {
          return reply.code(409).send({
            ...resultError(reply.request.id, 'sync_conflict', 'operação em conflito'),
            operationId: operation,
          });
        }
        if (applied.result.status !== 'accepted' || !applied.result.checkin) {
          return reply.code(400).send({
            ...resultError(reply.request.id, applied.result.error?.code ?? 'operation_rejected', 'operação rejeitada'),
            operationId: operation,
          });
        }
        return reply.code(200).send({ checkin: applied.result.checkin, idempotency: { operationId: operation } });
      }

      const checkin = await upsertCheckin({
        studentId,
        referenceDate: input.referenceDate,
        kind: input.kind,
        dietAdherencePct: input.dietAdherencePct,
        workoutCompleted: input.workoutCompleted,
        weightKg: input.weightKg,
        sleepHours: input.sleepHours,
        waterLiters: input.waterLiters,
        energyLevel: input.energyLevel,
        mood: input.mood,
        notes: input.notes,
      });
      return reply.code(200).send({ checkin, idempotency: { operationId: operation } });
    } catch (error) {
      return sendV1Error(reply, error);
    }
  });

  api.post('/sync/push', async (request: AuthenticatedRequest, reply) => {
    try {
      if (!features.offlineSync) return reply.code(503).send({ error: 'sincronização offline temporariamente desativada', code: 'offline_sync_disabled', requestId: request.id });
      const input = syncPushRequestSchema.parse(request.body);
      const results: SyncOperationResult[] = [];
      for (const operation of input.operations) {
        if (operation.entity !== 'checkin') {
          results.push({
            operationId: operation.operationId,
            status: 'rejected',
            error: { error: 'entidade ainda não habilitada para escrita offline', code: 'unsupported_entity', requestId: request.id },
          });
          continue;
        }

        let payload: Record<string, unknown>;
        if (operation.action === 'upsert') {
          payload = z.object({ studentId: idSchema }).and(checkinRequestSchema).parse(operation.payload);
        } else {
          payload = z.object({ id: idSchema }).parse(operation.payload);
        }

        let applied;
        try {
          applied = await applyCheckinOperation({
            coachId: request.coach!.id,
            operationId: operation.operationId,
            action: operation.action,
            payload,
            baseVersion: operation.baseVersion ?? null,
          });
        } catch (error) {
          if (isOperationConflict(error)) {
            results.push({
              operationId: operation.operationId,
              status: 'conflict',
              error: { error: 'operação já usada com dados diferentes', code: 'operation_conflict', requestId: request.id },
            });
            continue;
          }
          throw new ServiceUnavailableError(String(error).includes('phase4 migration unavailable')
            ? 'sync migration unavailable'
            : 'sync database unavailable');
        }
        results.push({
          operationId: operation.operationId,
          status: applied.result.status,
          ...(applied.result.error ? {
            error: {
              error: applied.result.error.error ?? 'operação rejeitada',
              code: applied.result.error.code ?? 'operation_rejected',
              requestId: request.id,
            },
          } : {}),
        });
        metrics.increment('sync_operations_total', { surface: 'coach', entity: operation.entity, status: applied.result.status });
      }
      return reply.code(200).send({ results });
    } catch (error) {
      return sendV1Error(reply, error);
    }
  });

  api.get('/sync/pull', async (request: AuthenticatedRequest, reply) => {
    try {
      const query = syncPullQuerySchema.parse(request.query);
      const cursor = query.cursor ?? '0';
      if (!/^\d+$/.test(cursor)) {
        throw new z.ZodError([{ code: 'custom', path: ['cursor'], message: 'cursor inválido' }]);
      }
      const rows = unwrap<Array<{
        id: string | number;
        entity: 'checkin' | 'measurement' | 'anamnesis';
        entity_id: string;
        action: 'upsert' | 'delete';
        version: number;
        changed_at: string;
        payload: Record<string, unknown> | null;
      }>>(await db.from('sync_changes').select('id, entity, entity_id, action, version, changed_at, payload')
        .eq('coach_id', request.coach!.id)
        .gt('id', cursor)
        .order('id', { ascending: true })
        .limit(query.limit + 1));
      const hasMore = rows.length > query.limit;
      const page = rows.slice(0, query.limit);
      const changes = page.map((row) => ({
        cursor: String(row.id),
        entity: row.entity,
        entityId: row.entity_id,
        action: row.action,
        version: row.version,
        changedAt: row.changed_at,
        payload: row.payload,
      }));
      return { changes, nextCursor: changes.at(-1)?.cursor ?? (query.cursor ?? null), hasMore };
    } catch (error) {
      if (!(error instanceof z.ZodError)) return sendV1Error(reply, new ServiceUnavailableError());
      return sendV1Error(reply, error);
    }
  });
}

/** Versioned public surface. Legacy `/api` routes are registered separately. */
export async function registerV1Routes(app: FastifyInstance): Promise<void> {
  registerHealthRoute(app, '/v1');
  // Keep the student surface under the same explicit version prefix as the
  // SDK. The legacy `/api` namespace remains coach-only and separate.
  app.register(async (studentApi) => {
    registerStudentAppRoutes(studentApi);
  }, { prefix: '/v1' });
  app.register(async (api) => {
    api.addHook('preHandler', requireCoach);
    registerProfileRoute(api);
    registerAccessRoutes(api);
    registerStudentRoutes(api);
    registerTrackingRoutes(api);
    registerCoachMobileRoutes(api);
    registerPlanRoutes(api);
  }, { prefix: '/v1' });
}
