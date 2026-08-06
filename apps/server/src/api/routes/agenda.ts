import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { db, unwrap, unwrapMaybe } from '../../lib/db.js';
import { ForbiddenError } from '../../lib/errors.js';
import { assertOwnsStudent, type AuthenticatedRequest } from '../auth.js';
import { sendError, agendaEventInputSchema, agendaEventSchema } from './shared.js';

export function registerAgendaRoutes(api: FastifyInstance): void {
  api.get('/agenda', async (request: AuthenticatedRequest, reply) => {
    try {
      const query = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }).parse(request.query);
      let builder = db.from('agenda_events').select('*').eq('coach_id', request.coach!.id).order('starts_at', { ascending: true });
      if (query.from) builder = builder.gte('starts_at', query.from.toISOString());
      if (query.to) builder = builder.lt('starts_at', query.to.toISOString());
      return { events: unwrap<Record<string, unknown>[]>(await builder) };
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'filtro inválido', issues: err.issues });
      return sendError(reply, err);
    }
  });

  api.post('/agenda', async (request: AuthenticatedRequest, reply) => {
    try {
      const body = agendaEventSchema.parse(request.body);
      if (body.studentId && !(await assertOwnsStudent(request.coach!.id, body.studentId))) throw new ForbiddenError('Aluno não encontrado.');
      const idempotencyKey = body.idempotencyKey ? `${request.coach!.id}:${body.idempotencyKey}` : `agenda:${request.coach!.id}:${randomUUID()}`;
      const existing = unwrapMaybe<Record<string, unknown>>(await db.from('agenda_events').select('*').eq('coach_id', request.coach!.id).eq('idempotency_key', idempotencyKey).maybeSingle());
      if (existing) return { event: existing };
      const event = unwrap<Record<string, unknown>>(await db.from('agenda_events').insert({
        coach_id: request.coach!.id, student_id: body.studentId ?? null, title: body.title,
        starts_at: body.startsAt.toISOString(), ends_at: body.endsAt.toISOString(), notes: body.notes ?? null,
        idempotency_key: idempotencyKey,
      }).select('*').single());
      return reply.code(201).send({ event });
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'dados inválidos', issues: err.issues });
      return sendError(reply, err);
    }
  });

  api.patch('/agenda/:eventId', async (request: AuthenticatedRequest, reply) => {
    try {
      const { eventId } = request.params as { eventId: string };
      const body = agendaEventInputSchema.partial().parse(request.body);
      const current = unwrapMaybe<{ student_id: string | null }>(await db.from('agenda_events').select('student_id').eq('id', eventId).eq('coach_id', request.coach!.id).maybeSingle());
      if (!current) throw new ForbiddenError('Evento não encontrado.');
      if (body.studentId && !(await assertOwnsStudent(request.coach!.id, body.studentId))) throw new ForbiddenError('Aluno não encontrado.');
      const update = {
        ...(body.studentId !== undefined ? { student_id: body.studentId } : {}), ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.startsAt ? { starts_at: body.startsAt.toISOString() } : {}), ...(body.endsAt ? { ends_at: body.endsAt.toISOString() } : {}),
        ...(body.notes !== undefined ? { notes: body.notes } : {}), updated_at: new Date().toISOString(),
      };
      return { event: unwrap<Record<string, unknown>>(await db.from('agenda_events').update(update).eq('id', eventId).eq('coach_id', request.coach!.id).select('*').single()) };
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'dados inválidos', issues: err.issues });
      return sendError(reply, err);
    }
  });

  api.delete('/agenda/:eventId', async (request: AuthenticatedRequest, reply) => {
    try {
      const { eventId } = request.params as { eventId: string };
      const updated = unwrap<Record<string, unknown>>(await db.from('agenda_events').update({ status: 'canceled', updated_at: new Date().toISOString() }).eq('id', eventId).eq('coach_id', request.coach!.id).select('id').maybeSingle());
      if (!updated) throw new ForbiddenError('Evento não encontrado.');
      return { ok: true };
    } catch (err) { return sendError(reply, err); }
  });
}
