import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config, features } from '../../config.js';
import { db, unwrap, type Plan, type Student } from '../../lib/db.js';
import { DomainError, ForbiddenError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { generateProgressSummary, generateDietPlan, generateWorkoutPlan } from '../../ai/generate.js';
import { AiUnavailableError } from '../../ai/client.js';
import { assertCoachCanGenerate } from '../../ai/access.js';
import { resolveOperationId } from '../../ai/operation-id.js';
import { parseDietOutput, parseWorkoutOutput, sanitizeDietOutput, sanitizeWorkoutOutput } from '../../ai/schemas.js';
import { recordAiEvent } from '../../repos/ai-audit.js';
import { activatePlan, archivePlan, createPlan, updatePlanContent } from '../../repos/plans.js';
import { getLatestAnamnesis, listStudentsOfCoach } from '../../repos/students.js';
import { computeProgress, listCheckins, listMeasurements } from '../../repos/tracking.js';
import { assertOwnsStudent, type AuthenticatedRequest } from '../auth.js';
import { loadOwnedPlan, notifyStudent, planContentSchema, sendError } from './shared.js';

export function registerPlanRoutes(api: FastifyInstance): void {
  api.post('/students/:studentId/ai/:kind/generate', async (request: AuthenticatedRequest, reply) => {
    const { studentId, kind } = request.params as { studentId: string; kind: string };
    try {
      if (kind !== 'diet' && kind !== 'workout') throw new DomainError('Tipo de plano inválido.');
      const operationId = resolveOperationId(typeof request.headers['x-operation-id'] === 'string' ? request.headers['x-operation-id'] : undefined);
      const access = await assertCoachCanGenerate(request.coach!, studentId);
      const result = kind === 'diet'
        ? await generateDietPlan(access.student, access.anamnesis, { operationId, coachId: access.coachId })
        : await generateWorkoutPlan(access.student, access.anamnesis, { operationId, coachId: access.coachId });
      return reply.code(202).send({ ...result, operationId, review: { status: 'pending_review', requiresProfessional: true } });
    } catch (err) {
      if (err instanceof AiUnavailableError) {
        return reply.code(503).send({ error: err.message, code: 'ai_unavailable', fallback: { kind: 'manual_template', available: true }, requestId: reply.request.id });
      }
      return sendError(reply, err);
    }
  });

  api.post('/students/:studentId/plans/:kind', async (request: AuthenticatedRequest, reply) => {
    const { studentId, kind } = request.params as { studentId: string; kind: 'diet' | 'workout' };
    try {
      if (!(await assertOwnsStudent(request.coach!.id, studentId))) throw new ForbiddenError('Aluno não encontrado.');
      if (kind !== 'diet' && kind !== 'workout') throw new DomainError('Tipo de plano inválido.');
      const body = planContentSchema.parse(request.body);
      const plan = await createPlan({
        studentId,
        kind,
        title: body.title,
        content: body.content as never,
        createdBy: 'coach',
        createdByCoachId: request.coach!.id,
        targetKcal: body.targetKcal ?? null,
        targetProteinG: body.targetProteinG ?? null,
        targetCarbsG: body.targetCarbsG ?? null,
        targetFatG: body.targetFatG ?? null,
      });
      return reply.code(201).send({ plan });
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'dados inválidos', issues: err.issues });
      return sendError(reply, err);
    }
  });

  api.patch('/plans/:planId', async (request: AuthenticatedRequest, reply) => {
    const { planId } = request.params as { planId: string };
    try {
      const plan = await loadOwnedPlan(planId, request.coach!.id);
      const body = planContentSchema.partial().parse(request.body);
      let content = (body.content ?? plan.content) as never;
      if (plan.created_by === 'ai' && body.content) {
        const candidate = { title: body.title ?? plan.title, ...(body.content as Record<string, unknown>) };
        content = (plan.kind === 'diet' ? sanitizeDietOutput(parseDietOutput(candidate)) : sanitizeWorkoutOutput(parseWorkoutOutput(candidate))) as never;
      }
      const updated = await updatePlanContent(plan.id, content, body.title);
      return { plan: updated };
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'dados inválidos', issues: err.issues });
      return sendError(reply, err);
    }
  });

  api.post('/plans/:planId/approve', async (request: AuthenticatedRequest, reply) => {
    const { planId } = request.params as { planId: string };
    try {
      const plan = await loadOwnedPlan(planId, request.coach!.id);
      if (plan.status !== 'pending_review' || !plan.ai_generation_id) throw new DomainError('Somente rascunhos de IA pendentes podem ser aprovados.');
      unwrap(await db.from('ai_generations').update({ review_status: 'approved', reviewed_by_coach_id: request.coach!.id, reviewed_at: new Date().toISOString() }).eq('id', plan.ai_generation_id).select('id').single());
      await recordAiEvent({ generationId: plan.ai_generation_id, planId, actorKind: 'coach', actorId: request.coach!.id, eventType: 'approved', metadata: { review_diff_changed: Boolean((plan.review_diff as { changed?: boolean } | null)?.changed) } });
      return { plan: { ...plan, review_status: 'approved' }, next: 'publish' as const };
    } catch (err) { return sendError(reply, err); }
  });

  api.post('/plans/:planId/reject', async (request: AuthenticatedRequest, reply) => {
    const { planId } = request.params as { planId: string };
    try {
      const plan = await loadOwnedPlan(planId, request.coach!.id);
      if (plan.status !== 'pending_review' || !plan.ai_generation_id) throw new DomainError('Somente rascunhos de IA pendentes podem ser rejeitados.');
      const reason = z.object({ reason: z.string().trim().max(1000).optional() }).parse(request.body ?? {});
      await archivePlan(plan.id);
      unwrap(await db.from('ai_generations').update({ review_status: 'rejected', reviewed_by_coach_id: request.coach!.id, reviewed_at: new Date().toISOString() }).eq('id', plan.ai_generation_id).select('id').single());
      await recordAiEvent({ generationId: plan.ai_generation_id, planId, actorKind: 'coach', actorId: request.coach!.id, eventType: 'rejected', metadata: { has_reason: Boolean(reason.reason) } });
      return { status: 'rejected' as const, plan_id: plan.id };
    } catch (err) { return sendError(reply, err); }
  });

  api.post('/plans/:planId/publish', async (request: AuthenticatedRequest, reply) => {
    const { planId } = request.params as { planId: string };
    try {
      const plan = await loadOwnedPlan(planId, request.coach!.id);
      if (plan.ai_generation_id) {
        const generation = unwrap<{ review_status: string }>(await db.from('ai_generations').select('review_status').eq('id', plan.ai_generation_id).single());
        if (generation.review_status !== 'approved') throw new DomainError('A IA precisa ser aprovada antes da publicação.');
      }
      const activated = await activatePlan(plan.id, request.coach!.id);
      if (activated.ai_generation_id) {
        await recordAiEvent({ generationId: activated.ai_generation_id, planId: activated.id, actorKind: 'coach', actorId: request.coach!.id, eventType: 'published', metadata: {} });
      }
      void notifyStudent(activated).catch((err) => logger.warn({ err, planId }, 'não consegui avisar o aluno'));
      return { plan: activated };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  api.delete('/plans/:planId', async (request: AuthenticatedRequest, reply) => {
    const { planId } = request.params as { planId: string };
    try {
      const plan = await loadOwnedPlan(planId, request.coach!.id);
      await archivePlan(plan.id);
      return { ok: true };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  api.post('/students/:studentId/summary', async (request: AuthenticatedRequest, reply) => {
    const { studentId } = request.params as { studentId: string };
    try {
      if (!(await assertOwnsStudent(request.coach!.id, studentId))) throw new ForbiddenError('Aluno não encontrado.');
      if (!features.ai) throw new DomainError('IA não está configurada.');
      const [student, checkins, measurements] = await Promise.all([
        db.from('students').select('*').eq('id', studentId).single().then(unwrap<Student>),
        listCheckins(studentId, 30),
        listMeasurements(studentId, 100),
      ]);
      const stats = computeProgress(checkins, measurements, 30);
      const summary = await generateProgressSummary({
        studentName: student.full_name ?? 'Aluno',
        periodDays: 30,
        ...stats,
        recentNotes: checkins.map((checkin) => checkin.notes).filter((note): note is string => Boolean(note)),
      }, { studentId, coachId: request.coach!.id, operationId: String(request.headers['x-operation-id'] ?? request.id) });
      return { summary, stats };
    } catch (err) {
      return sendError(reply, err);
    }
  });

  api.get('/review-queue', async (request: AuthenticatedRequest, reply) => {
    try {
      const students = await listStudentsOfCoach(request.coach!.id);
      const ids = students.map((student) => student.id);
      if (!ids.length) return { plans: [] };
      const plans = unwrap<Plan[]>(await db.from('plans').select('*').in('student_id', ids).eq('status', 'pending_review').order('created_at', { ascending: true }));
      const nameById = new Map(students.map((student) => [student.id, student.full_name]));
       return { plans: plans.map((plan) => ({ ...plan, student_name: nameById.get(plan.student_id) ?? null })) };
    } catch (err) {
      return sendError(reply, err);
    }
  });
}
