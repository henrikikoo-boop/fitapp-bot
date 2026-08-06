import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DomainError } from '../../lib/errors.js';
import { createInvite, listOpenInvites } from '../../repos/invites.js';
import { listStudentsOfCoach } from '../../repos/students.js';
import { type AuthenticatedRequest } from '../auth.js';
import { sendError } from './shared.js';

export function registerInviteRoutes(api: FastifyInstance): void {
  api.post('/invites', async (request: AuthenticatedRequest, reply) => {
    try {
      const body = z.object({ kind: z.enum(['coach_link', 'student_invite']) }).parse(request.body);
      if (body.kind === 'student_invite') {
        const students = await listStudentsOfCoach(request.coach!.id);
        const occupied = students.filter((student) => ['active', 'pending_anamnesis'].includes(student.status)).length;
        if (occupied >= request.coach!.seat_limit) throw new DomainError(`Você atingiu o limite de ${request.coach!.seat_limit} alunos ativos.`);
      }
      const invite = await createInvite(request.coach!.id, body.kind);
      return reply.code(201).send({ invite });
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'tipo de convite inválido' });
      return sendError(reply, err);
    }
  });

  api.get('/invites', async (request: AuthenticatedRequest, reply) => {
    try {
      const kind = (request.query as { kind?: string }).kind === 'coach_link' ? 'coach_link' : 'student_invite';
      return { invites: await listOpenInvites(request.coach!.id, kind) };
    } catch (err) {
      return sendError(reply, err);
    }
  });
}
