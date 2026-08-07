import type { FastifyReply } from 'fastify';
import { db, unwrap, unwrapMaybe, type Plan, type Student } from '../../lib/db.js';
import { DomainError, ForbiddenError, toUserMessage } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { features } from '../../config.js';
import { telegramAdapter } from '../../messaging/telegram.js';
import { whatsappAdapter } from '../../messaging/whatsapp.js';
import { formatDietPlan, formatWorkoutPlan } from '../../domain/format.js';
import { z } from 'zod';

/** Erro de domínio vira 400 com mensagem legível; o resto vira 500 genérico. */
export function sendError(reply: FastifyReply, err: unknown) {
  const requestId = reply.request.id;
  if (err instanceof ForbiddenError) return reply.code(403).send({ error: toUserMessage(err), requestId });
  if (err instanceof DomainError) return reply.code(400).send({ error: toUserMessage(err), requestId });
  logger.error({ err }, 'erro não tratado na API');
  return reply.code(500).send({ error: 'erro interno', requestId });
}

export const planContentSchema = z.object({
  title: z.string().min(1).max(120),
  content: z.record(z.unknown()),
  targetKcal: z.number().int().min(800).max(6000).nullable().optional(),
  targetProteinG: z.number().int().min(0).max(500).nullable().optional(),
  targetCarbsG: z.number().int().min(0).max(1000).nullable().optional(),
  targetFatG: z.number().int().min(0).max(400).nullable().optional(),
});

export const urlSchema = z.string().url().refine(
  (value) => ['http:', 'https:'].includes(new URL(value).protocol),
  'URL inválida',
);

export const agendaEventInputSchema = z.object({
  studentId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(1).max(160),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  notes: z.string().max(4000).nullable().optional(),
  idempotencyKey: z.string().min(8).max(200).optional(),
});

export const agendaEventSchema = agendaEventInputSchema.refine(
  (value) => value.endsAt > value.startsAt,
  { message: 'endsAt deve ser depois de startsAt' },
);

/**
 * Alunos de um coach — usado só pelo namespace `/api` legado (painel web do
 * coach, `requireCoach`). `coaches`/`students.coach_id` não existem mais no
 * schema (Fase 1/Sprint 2, remoção do fluxo profissional): esta rota fica
 * inalcançável na prática, já que `requireCoach` nunca autentica ninguém.
 * Mantido compilando de propósito — dismantlar o backend do painel do coach
 * de verdade é trabalho fora do escopo desta sessão (bots de
 * Telegram/WhatsApp).
 */
export async function listStudentsOfCoach(coachId: string): Promise<Student[]> {
  return unwrap<Student[]>(
    await db.from('students').select('*').eq('coach_id', coachId).order('created_at', { ascending: false }),
  );
}

export async function loadOwnedPlan(planId: string, coachId: string): Promise<Plan> {
  const plan = unwrapMaybe<Plan>(
    await db.from('plans').select('*').eq('id', planId).maybeSingle(),
  );
  if (!plan) throw new ForbiddenError('Plano não encontrado.');
  const owned = unwrapMaybe<{ id: string }>(
    await db.from('students').select('id').eq('id', plan.student_id).eq('coach_id', coachId).maybeSingle(),
  );
  if (!owned) throw new ForbiddenError('Plano não encontrado.');
  return plan;
}

/** Avisa o aluno, pelo canal que ele usa, que saiu prescrição nova. */
export async function notifyStudent(plan: Plan): Promise<void> {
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
