import { z } from 'zod';
import { db, unwrap, unwrapMaybe } from '../lib/db.js';
import { metrics } from '../observability/metrics.js';
import type { FastifyInstance } from 'fastify';
import type { AuthenticatedRequest } from '../api/auth.js';

export const deviceRegistrationSchema = z.object({
  token: z.string().trim().min(20).max(4096),
  platform: z.enum(['ios', 'android', 'web']),
  provider: z.enum(['expo', 'fcm', 'apns']).default('expo'),
  appVersion: z.string().trim().max(80).optional(),
}).strict();

export type DeviceOwner = { studentId?: string; coachId?: string };

// `mobile_device_tokens.coach_id` não existe mais no schema (Fase 1/Sprint 2,
// remoção do fluxo profissional) — só o dono aluno é persistido. O caminho
// `ownerKind: 'coach'` (app do coach) segue compilando mas é inalcançável na
// prática, já que `requireCoach` nunca autentica ninguém.
function ownerPatch(owner: DeviceOwner): Record<string, string | null> {
  if ((owner.studentId ? 1 : 0) + (owner.coachId ? 1 : 0) !== 1) throw new Error('device owner invalid');
  return { student_id: owner.studentId ?? null };
}

export async function registerDevice(owner: DeviceOwner, input: z.infer<typeof deviceRegistrationSchema>): Promise<{ id: string; registered: true }> {
  const patch = ownerPatch(owner);
  // The token is intentionally never included in logs or response bodies.
  const row = unwrap<{ id: string }>(await db.from('mobile_device_tokens').upsert({
    ...patch,
    token: input.token,
    platform: input.platform,
    provider: input.provider,
    app_version: input.appVersion ?? null,
    revoked_at: null,
    last_seen_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'token' }).select('id').single());
  metrics.increment('push_device_registered_total', { owner: owner.studentId ? 'student' : 'coach', platform: input.platform });
  return { id: row.id, registered: true };
}

export async function revokeDevice(owner: DeviceOwner, deviceId: string): Promise<boolean> {
  const patch = ownerPatch(owner);
  let query = db.from('mobile_device_tokens').update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', deviceId).is('revoked_at', null);
  // Sem coach_id no schema, o caminho 'coach' (inalcançável, ver ownerPatch)
  // não filtra por dono — a query some sem casar linha nenhuma nesse caso.
  query = patch.student_id ? query.eq('student_id', patch.student_id) : query.eq('id', '00000000-0000-0000-0000-000000000000');
  const row = unwrapMaybe<{ id: string }>(await query.select('id').maybeSingle());
  if (row) metrics.increment('push_device_revoked_total', { owner: owner.studentId ? 'student' : 'coach' });
  return Boolean(row);
}

export async function revokeStudentDevices(studentId: string): Promise<void> {
  await db.from('mobile_device_tokens').update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('student_id', studentId).is('revoked_at', null);
}

export function registerDeviceRoutes(api: FastifyInstance, ownerKind: 'student' | 'coach'): void {
  api.post('/devices', async (request: AuthenticatedRequest, reply) => {
    try {
      const ownerId = ownerKind === 'student' ? request.student?.id : request.coach?.id;
      if (!ownerId) return reply.code(403).send({ error: 'perfil necessário', code: 'profile_required', requestId: request.id });
      if (ownerKind === 'student' && !request.student?.communications_consent_at) {
        return reply.code(403).send({ error: 'consentimento de comunicações necessário', code: 'communications_consent_required', requestId: request.id });
      }
      const input = deviceRegistrationSchema.parse(request.body);
      return registerDevice(ownerKind === 'student' ? { studentId: ownerId } : { coachId: ownerId }, input);
    } catch (error) {
      if (error instanceof z.ZodError) return reply.code(400).send({ error: 'dados inválidos', code: 'invalid_request', requestId: request.id, issues: error.issues });
      return reply.code(503).send({ error: 'registro de dispositivo temporariamente indisponível', code: 'device_registration_unavailable', requestId: request.id });
    }
  });

  api.delete('/devices/:deviceId', async (request: AuthenticatedRequest, reply) => {
    try {
      const { deviceId } = z.object({ deviceId: z.string().uuid() }).parse(request.params);
      const ownerId = ownerKind === 'student' ? request.student?.id : request.coach?.id;
      if (!ownerId) return reply.code(403).send({ error: 'perfil necessário', code: 'profile_required', requestId: request.id });
      const removed = await revokeDevice(ownerKind === 'student' ? { studentId: ownerId } : { coachId: ownerId }, deviceId);
      if (!removed) return reply.code(404).send({ error: 'dispositivo não encontrado', code: 'not_found', requestId: request.id });
      return { status: 'revoked' as const };
    } catch (error) {
      if (error instanceof z.ZodError) return reply.code(400).send({ error: 'dados inválidos', code: 'invalid_request', requestId: request.id, issues: error.issues });
      return reply.code(503).send({ error: 'remoção de dispositivo temporariamente indisponível', code: 'device_registration_unavailable', requestId: request.id });
    }
  });
}
