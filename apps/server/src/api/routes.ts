import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config, features } from '../config.js';
import { db, unwrap, unwrapMaybe, type Plan, type Student } from '../lib/db.js';
import { DomainError, ForbiddenError, toUserMessage } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { generateProgressSummary } from '../ai/generate.js';
import { activatePlan, archivePlan, createPlan, listPlans, updatePlanContent } from '../repos/plans.js';
import { getLatestAnamnesis, listStudentsOfCoach } from '../repos/students.js';
import { createInvite, listOpenInvites } from '../repos/invites.js';
import {
  computeProgress, listCheckins, listMeasurements, listSkinfoldAssessments,
} from '../repos/tracking.js';
import { assertOwnsStudent, requireCoach, type AuthenticatedRequest } from './auth.js';
import { telegramAdapter } from '../messaging/telegram.js';
import { whatsappAdapter } from '../messaging/whatsapp.js';
import { formatDietPlan, formatWorkoutPlan } from '../domain/format.js';

/** Erro de domínio vira 400 com mensagem legível; o resto vira 500 genérico. */
function sendError(reply: import('fastify').FastifyReply, err: unknown) {
  if (err instanceof ForbiddenError) return reply.code(403).send({ error: toUserMessage(err) });
  if (err instanceof DomainError) return reply.code(400).send({ error: toUserMessage(err) });
  logger.error({ err }, 'erro não tratado na API');
  return reply.code(500).send({ error: 'erro interno' });
}

const planContentSchema = z.object({
  title: z.string().min(1).max(120),
  content: z.record(z.unknown()),
  targetKcal: z.number().int().min(800).max(6000).nullable().optional(),
  targetProteinG: z.number().int().min(0).max(500).nullable().optional(),
  targetCarbsG: z.number().int().min(0).max(1000).nullable().optional(),
  targetFatG: z.number().int().min(0).max(400).nullable().optional(),
});

export async function registerApiRoutes(app: FastifyInstance): Promise<void> {
  // Tudo sob /api exige um coach autenticado.
  app.register(async (api) => {
    api.addHook('preHandler', requireCoach);

    // --- perfil ------------------------------------------------------------

    api.get('/me', async (request: AuthenticatedRequest) => ({ coach: request.coach }));

    // --- alunos ------------------------------------------------------------

    api.get('/students', async (request: AuthenticatedRequest, reply) => {
      try {
        const students = await listStudentsOfCoach(request.coach!.id);

        // Uma consulta agregada em vez de N+1: com 200 alunos a diferença
        // entre isto e um loop é a tela carregar ou dar timeout.
        const ids = students.map((s) => s.id);
        const lastCheckins = ids.length
          ? unwrap<{ student_id: string; reference_date: string }[]>(
              await db
                .from('checkins')
                .select('student_id, reference_date')
                .in('student_id', ids)
                .order('reference_date', { ascending: false }),
            )
          : [];

        const lastByStudent = new Map<string, string>();
        for (const c of lastCheckins) {
          if (!lastByStudent.has(c.student_id)) lastByStudent.set(c.student_id, c.reference_date);
        }

        return {
          students: students.map((s) => ({ ...s, last_checkin_at: lastByStudent.get(s.id) ?? null })),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    });

    api.get('/students/:studentId', async (request: AuthenticatedRequest, reply) => {
      const { studentId } = request.params as { studentId: string };
      try {
        if (!(await assertOwnsStudent(request.coach!.id, studentId))) {
          throw new ForbiddenError('Aluno não encontrado.');
        }

        const [student, anamnesis, plans, checkins, measurements, skinfolds] = await Promise.all([
          db.from('students').select('*').eq('id', studentId).single().then(unwrap<Student>),
          getLatestAnamnesis(studentId),
          listPlans(studentId),
          listCheckins(studentId, 90),
          listMeasurements(studentId, 200),
          listSkinfoldAssessments(studentId, 50),
        ]);

        return {
          student,
          anamnesis,
          plans,
          checkins,
          measurements,
          skinfolds,
          progress: computeProgress(checkins, measurements, 30),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    });

    // --- planos ------------------------------------------------------------

    api.post('/students/:studentId/plans/:kind', async (request: AuthenticatedRequest, reply) => {
      const { studentId, kind } = request.params as { studentId: string; kind: 'diet' | 'workout' };
      try {
        if (!(await assertOwnsStudent(request.coach!.id, studentId))) {
          throw new ForbiddenError('Aluno não encontrado.');
        }
        if (kind !== 'diet' && kind !== 'workout') {
          throw new DomainError('Tipo de plano inválido.');
        }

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
        if (err instanceof z.ZodError) {
          return reply.code(400).send({ error: 'dados inválidos', issues: err.issues });
        }
        return sendError(reply, err);
      }
    });

    api.patch('/plans/:planId', async (request: AuthenticatedRequest, reply) => {
      const { planId } = request.params as { planId: string };
      try {
        const plan = await loadOwnedPlan(planId, request.coach!.id);
        const body = planContentSchema.partial().parse(request.body);
        const updated = await updatePlanContent(
          plan.id,
          (body.content ?? plan.content) as never,
          body.title,
        );
        return { plan: updated };
      } catch (err) {
        if (err instanceof z.ZodError) {
          return reply.code(400).send({ error: 'dados inválidos', issues: err.issues });
        }
        return sendError(reply, err);
      }
    });

    /**
     * Publicar = ativar o plano e avisar o aluno no chat.
     * É o momento em que o coach assume a responsabilidade técnica pela
     * prescrição, inclusive sobre um rascunho que veio da IA.
     */
    api.post('/plans/:planId/publish', async (request: AuthenticatedRequest, reply) => {
      const { planId } = request.params as { planId: string };
      try {
        const plan = await loadOwnedPlan(planId, request.coach!.id);
        const activated = await activatePlan(plan.id, request.coach!.id);

        if (activated.ai_generation_id) {
          await db
            .from('ai_generations')
            .update({
              review_status: 'approved',
              reviewed_by_coach_id: request.coach!.id,
              reviewed_at: new Date().toISOString(),
            })
            .eq('id', activated.ai_generation_id);
        }

        void notifyStudent(activated).catch((err) =>
          logger.warn({ err, planId }, 'não consegui avisar o aluno'),
        );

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

    // --- IA ----------------------------------------------------------------

    api.post('/students/:studentId/summary', async (request: AuthenticatedRequest, reply) => {
      const { studentId } = request.params as { studentId: string };
      try {
        if (!(await assertOwnsStudent(request.coach!.id, studentId))) {
          throw new ForbiddenError('Aluno não encontrado.');
        }
        if (!features.ai) throw new DomainError('IA não está configurada.');

        const [student, checkins, measurements] = await Promise.all([
          db.from('students').select('*').eq('id', studentId).single().then(unwrap<Student>),
          listCheckins(studentId, 30),
          listMeasurements(studentId, 100),
        ]);

        const stats = computeProgress(checkins, measurements, 30);
        const summary = await generateProgressSummary(
          {
            studentName: student.full_name ?? 'Aluno',
            periodDays: 30,
            ...stats,
            recentNotes: checkins.map((c) => c.notes).filter((n): n is string => Boolean(n)),
          },
          { studentId, coachId: request.coach!.id, operationId: String(request.headers['x-request-id'] ?? request.id) },
        );

        return { summary, stats };
      } catch (err) {
        return sendError(reply, err);
      }
    });

    /** Fila de revisão: rascunhos de IA aguardando o aval do profissional. */
    api.get('/review-queue', async (request: AuthenticatedRequest, reply) => {
      try {
        const students = await listStudentsOfCoach(request.coach!.id);
        const ids = students.map((s) => s.id);
        if (!ids.length) return { plans: [] };

        const plans = unwrap<Plan[]>(
          await db
            .from('plans')
            .select('*')
            .in('student_id', ids)
            .eq('status', 'pending_review')
            .order('created_at', { ascending: true }),
        );

        const nameById = new Map(students.map((s) => [s.id, s.full_name]));
        return {
          plans: plans.map((p) => ({ ...p, student_name: nameById.get(p.student_id) ?? null })),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    });

    // --- convites ----------------------------------------------------------

    /**
     * Gera um código de convite.
     *
     * `student_invite` vincula um aluno à carteira do coach (perfil 'coached').
     * `coach_link` conecta o chat do próprio coach ao perfil dele.
     */
    api.post('/invites', async (request: AuthenticatedRequest, reply) => {
      try {
        const body = z
          .object({ kind: z.enum(['coach_link', 'student_invite']) })
          .parse(request.body);

        // Convite de aluno consome vaga: recusar aqui é mais honesto que
        // deixar o aluno resgatar um código e levar erro no chat.
        if (body.kind === 'student_invite') {
          const students = await listStudentsOfCoach(request.coach!.id);
          const occupied = students.filter((s) =>
            ['active', 'pending_anamnesis'].includes(s.status),
          ).length;

          if (occupied >= request.coach!.seat_limit) {
            throw new DomainError(
              `Você atingiu o limite de ${request.coach!.seat_limit} alunos ativos.`,
            );
          }
        }

        const invite = await createInvite(request.coach!.id, body.kind);
        return reply.code(201).send({ invite });
      } catch (err) {
        if (err instanceof z.ZodError) {
          return reply.code(400).send({ error: 'tipo de convite inválido' });
        }
        return sendError(reply, err);
      }
    });

    api.get('/invites', async (request: AuthenticatedRequest, reply) => {
      try {
        const kind = (request.query as { kind?: string }).kind === 'coach_link'
          ? 'coach_link'
          : 'student_invite';
        return { invites: await listOpenInvites(request.coach!.id, kind) };
      } catch (err) {
        return sendError(reply, err);
      }
    });

    // --- financeiro --------------------------------------------------------

    api.get('/finance/summary', async (request: AuthenticatedRequest, reply) => {
      try {
        const coachId = request.coach!.id;
        const students = await listStudentsOfCoach(coachId);
        const studentIds = students.map((s) => s.id);

        const payments = unwrap<
          { amount_cents: number; fee_cents: number; status: string; paid_at: string | null }[]
        >(
          await db
            .from('payments')
            .select('amount_cents, fee_cents, status, paid_at')
            .or(
              studentIds.length
                ? `coach_id.eq.${coachId},student_id.in.(${studentIds.join(',')})`
                : `coach_id.eq.${coachId}`,
            )
            .order('paid_at', { ascending: false }),
        );

        const paid = payments.filter((p) => p.status === 'paid' && p.paid_at);
        const now = new Date();
        const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

        const inMonth = paid.filter((p) => new Date(p.paid_at!) >= monthStart);
        const sum = (rows: typeof paid) =>
          rows.reduce((acc, p) => acc + p.amount_cents - p.fee_cents, 0);

        const activeSubs = unwrap<{ id: string }[]>(
          await db
            .from('subscriptions')
            .select('id')
            .in('status', ['active', 'trialing'])
            .or(
              studentIds.length
                ? `coach_id.eq.${coachId},student_id.in.(${studentIds.join(',')})`
                : `coach_id.eq.${coachId}`,
            ),
        );

        return {
          currency: 'brl',
          netThisMonthCents: sum(inMonth),
          netAllTimeCents: sum(paid),
          paidInvoices: paid.length,
          failedInvoices: payments.filter((p) => p.status === 'failed').length,
          activeSubscriptions: activeSubs.length,
          activeStudents: students.filter((s) => s.status === 'active').length,
          seatLimit: request.coach!.seat_limit,
        };
      } catch (err) {
        return sendError(reply, err);
      }
    });

    api.get('/finance/payments', async (request: AuthenticatedRequest, reply) => {
      try {
        const students = await listStudentsOfCoach(request.coach!.id);
        const ids = students.map((s) => s.id);
        const nameById = new Map(students.map((s) => [s.id, s.full_name]));

        const payments = unwrap<Record<string, unknown>[]>(
          await db
            .from('payments')
            .select('*')
            .or(
              ids.length
                ? `coach_id.eq.${request.coach!.id},student_id.in.(${ids.join(',')})`
                : `coach_id.eq.${request.coach!.id}`,
            )
            .order('paid_at', { ascending: false, nullsFirst: false })
            .limit(200),
        );

        return {
          payments: payments.map((p) => ({
            ...p,
            student_name: nameById.get(p.student_id as string) ?? null,
          })),
        };
      } catch (err) {
        return sendError(reply, err);
      }
    });
  }, { prefix: '/api' });
}

async function loadOwnedPlan(planId: string, coachId: string): Promise<Plan> {
  const plan = unwrapMaybe<Plan>(
    await db.from('plans').select('*').eq('id', planId).maybeSingle(),
  );
  if (!plan) throw new ForbiddenError('Plano não encontrado.');
  if (!(await assertOwnsStudent(coachId, plan.student_id))) {
    throw new ForbiddenError('Plano não encontrado.');
  }
  return plan;
}

/** Avisa o aluno, pelo canal que ele usa, que saiu prescrição nova. */
async function notifyStudent(plan: Plan): Promise<void> {
  const channels = unwrap<{ kind: 'telegram' | 'whatsapp'; external_id: string }[]>(
    await db
      .from('student_channels')
      .select('kind, external_id')
      .eq('student_id', plan.student_id)
      .is('blocked_at', null),
  );

  const label = plan.kind === 'diet' ? 'dieta' : 'treino';
  const body = plan.kind === 'diet' ? formatDietPlan(plan) : formatWorkoutPlan(plan);
  const text = `📢 Seu professor publicou uma nova ${label}!\n\n${body}`;

  for (const channel of channels) {
    const adapter = channel.kind === 'telegram' ? telegramAdapter : whatsappAdapter;
    if (channel.kind === 'whatsapp' && !features.whatsapp) continue;
    if (channel.kind === 'telegram' && !features.telegram) continue;
    await adapter.send(channel.external_id, { text, parseMode: 'markdown' });
  }
}

export { config };
