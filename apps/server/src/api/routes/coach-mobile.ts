import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  coachNotificationPreferencesPatchSchema,
  coachStudentsQuerySchema,
  coachReplyRequestSchema,
  coachReviewStatusRequestSchema,
} from '@fitapp/contracts';
import { features } from '../../config.js';
import { db, unwrap, unwrapMaybe, type Coach, type Student } from '../../lib/db.js';
import { ForbiddenError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { listStudentsOfCoach } from '../../repos/students.js';
import { activatePlan, archivePlan } from '../../repos/plans.js';
import { logMessage } from '../../repos/conversation.js';
import { telegramAdapter } from '../../messaging/telegram.js';
import { whatsappAdapter } from '../../messaging/whatsapp.js';
import { notifyStudent } from './shared.js';
import { recordAiEvent } from '../../repos/ai-audit.js';
import type { AuthenticatedRequest } from '../auth.js';
import { registerDeviceRoutes } from '../../notifications/devices.js';

type Channel = 'telegram' | 'whatsapp';
type Risk = 'risk' | 'warning' | 'on_track' | 'onboarding';
type StudentSummary = {
  id: string; full_name: string | null; status: Student['status']; risk: Risk;
  risk_reason: string | null; adherence_pct: number | null; last_checkin_at: string | null;
  active_plan_status: 'draft' | 'pending_review' | 'active' | 'archived' | null; consent: 'active';
};
type MessageRow = {
  id: string; student_id: string | null; kind: Channel; external_id: string;
  direction: 'in' | 'out'; body: string | null; created_at: string;
};

const studentColumns = 'id, coach_id, profile, status, full_name, email, birth_date, sex, height_cm, timezone, locale, terms_accepted_at, health_disclaimer_ack_at, last_seen_at, created_at';
const DEFAULT_PREFERENCES = {
  enabled: true, push_messages: true, push_urgent: true, push_ai_badge: true,
  push_risk_digest: true, push_agenda: false, push_daily_summary: true,
  business_hours_start: '08:00', business_hours_end: '20:00', timezone: 'America/Sao_Paulo',
  class_mode_until: null as string | null, grouping_window_minutes: 30,
  content_policy: 'no_clinical_content_in_push' as const,
};

function errorResponse(reply: FastifyReply, error: unknown) {
  if (error instanceof z.ZodError) return reply.code(400).send({ error: 'requisição inválida', code: 'invalid_request', requestId: reply.request.id, issues: error.issues });
  if (error instanceof ForbiddenError) return reply.code(403).send({ error: 'recurso não encontrado', code: 'forbidden', requestId: reply.request.id });
  logger.error({ err: error, requestId: reply.request.id }, 'erro na superfície coach mobile');
  return reply.code(500).send({ error: 'erro interno', code: 'internal_error', requestId: reply.request.id });
}

async function assertProfessionalEntitlement(coach: Coach): Promise<void> {
  // requireCoach already proves the authenticated role and ownership root. This
  // second check is intentionally server-side and cannot be bypassed by clients.
  if (!coach.profession && !coach.professional_reg) throw new ForbiddenError('perfil profissional incompleto');
  const entitlement = unwrapMaybe<{ id: string }>(await db.from('billing_entitlements')
    .select('id, billing_plans!inner(audience)')
    .eq('coach_id', coach.id)
    .eq('status', 'active')
    .eq('billing_plans.audience', 'professional')
    .limit(1)
    .maybeSingle());
  if (!entitlement) throw new ForbiddenError('entitlement profissional ausente');
}

async function loadAccessibleStudents(coachId: string): Promise<Student[]> {
  const owned = await listStudentsOfCoach(coachId);
  if (!owned.length) return [];
  const ids = owned.map((student) => student.id);
  const [privacy, links] = await Promise.all([
    unwrap<Array<{ student_id: string; granted: boolean }>>(await db.from('student_privacy_consents')
      .select('student_id, granted').in('student_id', ids).eq('consent_kind', 'professional_sharing').eq('granted', true)),
    unwrap<Array<{ student_id: string }>>(await db.from('billing_pro_links')
      .select('student_id').eq('coach_id', coachId).eq('status', 'active').eq('consent_status', 'active').eq('content_access_enabled', true)),
  ]);
  const consented = new Set([...privacy.map((row) => row.student_id), ...links.map((row) => row.student_id)]);
  return owned.filter((student) => consented.has(student.id));
}

function dayAge(date: string | null): number | null {
  if (!date) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000));
}

async function buildStudentSummaries(students: Student[]): Promise<StudentSummary[]> {
  if (!students.length) return [];
  const ids = students.map((student) => student.id);
  const [checkins, plans] = await Promise.all([
    unwrap<Array<{ student_id: string; reference_date: string; diet_adherence_pct: number | null }>>(await db.from('checkins')
      .select('student_id, reference_date, diet_adherence_pct').in('student_id', ids).order('reference_date', { ascending: false })),
    unwrap<Array<{ student_id: string; status: StudentSummary['active_plan_status']; created_at: string }>>(await db.from('plans')
      .select('student_id, status, created_at').in('student_id', ids).order('created_at', { ascending: false })),
  ]);
  const latest = new Map<string, { date: string; adherence: number | null }>();
  for (const checkin of checkins) if (!latest.has(checkin.student_id)) latest.set(checkin.student_id, { date: checkin.reference_date, adherence: checkin.diet_adherence_pct });
  const latestPlan = new Map<string, StudentSummary['active_plan_status']>();
  for (const plan of plans) if (!latestPlan.has(plan.student_id) && plan.status !== 'archived') latestPlan.set(plan.student_id, plan.status);
  return students.map((student) => {
    const item = latest.get(student.id);
    const age = dayAge(item?.date ?? null);
    let risk: Risk = 'on_track';
    let reason: string | null = null;
    if (student.status === 'pending_anamnesis') { risk = 'onboarding'; reason = 'anamnese incompleta'; }
    else if (age === null || age >= 7) { risk = 'risk'; reason = age === null ? 'sem check-in registrado' : `${age} dias sem check-in`; }
    else if ((item?.adherence ?? 100) < 70) { risk = 'warning'; reason = 'aderência abaixo de 70%'; }
    return { id: student.id, full_name: student.full_name, status: student.status, risk, risk_reason: reason,
      adherence_pct: item?.adherence ?? null, last_checkin_at: item?.date ?? null,
      active_plan_status: latestPlan.get(student.id) ?? null, consent: 'active' as const };
  }).sort((a, b) => riskRank(b.risk) - riskRank(a.risk) || (a.full_name ?? '').localeCompare(b.full_name ?? ''));
}

function riskRank(risk: Risk): number { return risk === 'risk' ? 4 : risk === 'warning' ? 3 : risk === 'onboarding' ? 2 : 1; }
function conversationId(kind: Channel, externalId: string): string { return Buffer.from(`${kind}:${externalId}`, 'utf8').toString('base64url'); }
function decodeConversationId(value: string): { kind: Channel; externalId: string } {
  const decoded = Buffer.from(value, 'base64url').toString('utf8');
  const [kind, ...rest] = decoded.split(':');
  if ((kind !== 'telegram' && kind !== 'whatsapp') || !rest.join(':')) throw new z.ZodError([{ code: 'custom', path: ['conversationId'], message: 'conversa inválida' }]);
  return { kind, externalId: rest.join(':') };
}

async function unreadByConversation(coachId: string, messages: MessageRow[]) {
  const reads = messages.length ? unwrap<Array<{ channel_kind: Channel; external_id: string; last_read_at: string }>>(await db.from('coach_conversation_reads')
    .select('channel_kind, external_id, last_read_at').eq('coach_id', coachId)) : [];
  const readAt = new Map(reads.map((row) => [`${row.channel_kind}:${row.external_id}`, row.last_read_at]));
  const counts = new Map<string, number>();
  for (const message of messages) if (message.direction === 'in' && (!readAt.get(`${message.kind}:${message.external_id}`) || message.created_at > readAt.get(`${message.kind}:${message.external_id}`)!)) {
    const key = `${message.kind}:${message.external_id}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return { readAt, counts };
}

async function loadMessages(students: Student[]): Promise<MessageRow[]> {
  if (!students.length) return [];
  return unwrap<MessageRow[]>(await db.from('messages')
    .select('id, student_id, kind, external_id, direction, body, created_at')
    .in('student_id', students.map((student) => student.id)).order('created_at', { ascending: false }).limit(2000));
}

function messageView(message: MessageRow) { return { id: message.id, direction: message.direction, body: message.body, created_at: message.created_at, channel: message.kind }; }

async function buildInbox(coachId: string, students: Student[], summaries: StudentSummary[]) {
  const messages = await loadMessages(students);
  const { readAt, counts } = await unreadByConversation(coachId, messages);
  const summaryById = new Map(summaries.map((summary) => [summary.id, summary]));
  const groups = new Map<string, MessageRow[]>();
  for (const message of messages) {
    const key = `${message.kind}:${message.external_id}`;
    const group = groups.get(key) ?? [];
    group.push(message);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]) => {
    const [kind, externalId] = key.split(':', 2) as [Channel, string];
    const ordered = [...group].sort((a, b) => a.created_at.localeCompare(b.created_at));
    const latest = ordered.at(-1)!;
    const student = summaryById.get(latest.student_id!);
    return { conversation_id: conversationId(kind, externalId), student: student!, channel: kind,
      unread_count: counts.get(key) ?? 0, last_message: messageView(latest),
      messages: ordered.slice(-100).map(messageView), read_at: readAt.get(key) ?? null };
  }).filter((item) => Boolean(item.student)).sort((a, b) => b.last_message!.created_at.localeCompare(a.last_message!.created_at));
}

async function markRead(coachId: string, kind: Channel, externalId: string): Promise<void> {
  unwrap(await db.from('coach_conversation_reads').upsert({ coach_id: coachId, channel_kind: kind, external_id: externalId, last_read_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'coach_id,channel_kind,external_id' }).select('coach_id').single());
}

export function registerCoachMobileRoutes(api: FastifyInstance): void {
  registerDeviceRoutes(api, 'coach');

  api.get('/coach/summary', async (request: AuthenticatedRequest, reply) => {
    try {
      const coach = request.coach!;
      await assertProfessionalEntitlement(coach);
      const students = await loadAccessibleStudents(coach.id);
      const summaries = await buildStudentSummaries(students);
      const conversations = await buildInbox(coach.id, students, summaries);
      const reviews = students.length ? unwrap<Array<{ id: string; student_id: string; title: string; created_at: string }>>(await db.from('plans').select('id, student_id, title, created_at').in('student_id', students.map((student) => student.id)).eq('status', 'pending_review')) : [];
      const queue = [
        ...conversations.filter((conversation) => conversation.unread_count > 0).slice(0, 10).map((conversation) => ({ id: conversation.conversation_id, kind: 'message' as const, student_id: conversation.student.id, student_name: conversation.student.full_name, title: 'Mensagem de aluno', preview: conversation.last_message?.body?.slice(0, 400) ?? null, created_at: conversation.last_message!.created_at, action: 'respond' as const, conversation_id: conversation.conversation_id, plan_id: null })),
        ...reviews.slice(0, 10).map((review) => ({ id: review.id, kind: 'review' as const, student_id: review.student_id, student_name: students.find((student) => student.id === review.student_id)?.full_name ?? null, title: review.title, preview: 'Rascunho aguardando sua revisão', created_at: review.created_at, action: 'review' as const, conversation_id: null, plan_id: review.id })),
        ...summaries.filter((student) => student.risk === 'risk').slice(0, 10).map((student) => ({ id: `risk:${student.id}`, kind: 'risk' as const, student_id: student.id, student_name: student.full_name, title: 'Aluno em risco', preview: student.risk_reason, created_at: new Date().toISOString(), action: 'profile' as const, conversation_id: null, plan_id: null })),
      ].slice(0, 30);
      return { coach: { id: coach.id, full_name: coach.full_name, email: coach.email, phone: coach.phone, professional_reg: coach.professional_reg, profession: coach.profession, timezone: coach.timezone, locale: coach.locale, seat_limit: coach.seat_limit, onboarded_at: coach.onboarded_at }, counters: {
        active_students: summaries.filter((student) => student.status === 'active').length,
        at_risk: summaries.filter((student) => student.risk === 'risk').length,
        pending_reviews: reviews.length,
        unread_messages: conversations.reduce((total, conversation) => total + conversation.unread_count, 0),
      }, queue, policy: { role: 'professional' as const, entitlement: 'active' as const }, updated_at: new Date().toISOString() };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.get('/coach/students', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const query = coachStudentsQuerySchema.parse(request.query);
      let students = await buildStudentSummaries(await loadAccessibleStudents(request.coach!.id));
      if (query.q) students = students.filter((student) => (student.full_name ?? '').toLocaleLowerCase().includes(query.q!.toLocaleLowerCase()));
      if (query.risk) students = students.filter((student) => student.risk === query.risk);
      const start = query.cursor ? Number(Buffer.from(query.cursor, 'base64url').toString('utf8')) : 0;
      if (!Number.isInteger(start) || start < 0) throw new z.ZodError([{ code: 'custom', path: ['cursor'], message: 'cursor inválido' }]);
      const page = students.slice(start, start + query.limit);
      return { students: page, page: { nextCursor: start + query.limit < students.length ? Buffer.from(String(start + query.limit)).toString('base64url') : null, hasMore: start + query.limit < students.length } };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.get('/coach/inbox', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const query = z.object({ cursor: z.string().max(512).optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }).parse(request.query);
      const students = await loadAccessibleStudents(request.coach!.id);
      const items = await buildInbox(request.coach!.id, students, await buildStudentSummaries(students));
      const start = query.cursor ? Number(Buffer.from(query.cursor, 'base64url').toString('utf8')) : 0;
      if (!Number.isInteger(start) || start < 0) throw new z.ZodError([{ code: 'custom', path: ['cursor'], message: 'cursor inválido' }]);
      const page = items.slice(start, start + query.limit);
      return { conversations: page.map(({ read_at: _readAt, ...item }) => item), page: { nextCursor: start + query.limit < items.length ? Buffer.from(String(start + query.limit)).toString('base64url') : null, hasMore: start + query.limit < items.length } };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.get('/coach/conversations/:conversationId', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const { conversationId: id } = z.object({ conversationId: z.string().min(1).max(200) }).parse(request.params);
      const { kind, externalId } = decodeConversationId(id);
      const students = await loadAccessibleStudents(request.coach!.id);
      const summaries = await buildStudentSummaries(students);
      const inbox = await buildInbox(request.coach!.id, students, summaries);
      const item = inbox.find((conversation) => conversation.conversation_id === id && conversation.channel === kind);
      if (!item) throw new ForbiddenError('conversa não encontrada');
      await markRead(request.coach!.id, kind, externalId);
      const { read_at: _readAt, ...result } = item;
      return { ...result, unread_count: 0 };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.post('/coach/conversations/:conversationId/messages', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const { conversationId: id } = z.object({ conversationId: z.string().min(1).max(200) }).parse(request.params);
      const body = coachReplyRequestSchema.parse(request.body);
      const { kind, externalId } = decodeConversationId(id);
      const students = await loadAccessibleStudents(request.coach!.id);
      const channel = unwrapMaybe<{ student_id: string }>(await db.from('student_channels').select('student_id').in('student_id', students.map((candidate) => candidate.id)).eq('kind', kind).eq('external_id', externalId).maybeSingle());
      const student = students.find((candidate) => candidate.id === channel?.student_id);
      if (!student) throw new ForbiddenError('conversa não encontrada');
      const adapter = kind === 'telegram' ? telegramAdapter : whatsappAdapter;
      if (!(await adapter.canSendFreeform(externalId))) return reply.code(409).send({ error: 'janela de atendimento encerrada', code: 'channel_window_closed', requestId: reply.request.id });
      const sent = await adapter.send(externalId, { text: body.body, parseMode: 'plain' });
      await logMessage({ kind, externalId, studentId: student.id, coachId: request.coach!.id, direction: 'out', body: body.body, providerMessageId: sent.providerMessageId ?? null });
      await markRead(request.coach!.id, kind, externalId);
      const summaries = await buildStudentSummaries([student]);
      const inbox = await buildInbox(request.coach!.id, [student], summaries);
      const item = inbox.find((conversation) => conversation.conversation_id === id);
      if (!item) throw new Error('conversa enviada não encontrada');
      const { read_at: _readAt, ...result } = item;
      return { ...result, unread_count: 0 };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.get('/coach/reviews', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const students = await loadAccessibleStudents(request.coach!.id);
      if (!students.length) return { reviews: [] };
       const plans = unwrap<Array<{ id: string; student_id: string; kind: 'diet' | 'workout'; title: string; status: 'pending_review'; created_at: string; ai_generation_id: string | null; review_diff: Record<string, unknown> | null }>>(await db.from('plans').select('id, student_id, kind, title, status, created_at, ai_generation_id, review_diff').in('student_id', students.map((student) => student.id)).eq('status', 'pending_review').order('created_at', { ascending: true }));
      const generations = plans.filter((plan) => plan.ai_generation_id).length ? unwrap<Array<{ id: string; guardrail_flags: string[] }>>(await db.from('ai_generations').select('id, guardrail_flags').in('id', plans.map((plan) => plan.ai_generation_id).filter((id): id is string => Boolean(id)))) : [];
      const flags = new Map(generations.map((generation) => [generation.id, generation.guardrail_flags]));
      const names = new Map(students.map((student) => [student.id, student.full_name]));
       return { reviews: plans.map((plan) => ({ plan_id: plan.id, student_id: plan.student_id, student_name: names.get(plan.student_id) ?? null, kind: plan.kind, title: plan.title, status: plan.status, created_at: plan.created_at, guardrail_flags: plan.ai_generation_id ? flags.get(plan.ai_generation_id) ?? [] : [], review_diff: plan.review_diff })) };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.patch('/coach/reviews/:planId/status', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const { planId } = z.object({ planId: z.string().uuid() }).parse(request.params);
      const { status } = coachReviewStatusRequestSchema.parse(request.body);
      const plan = unwrapMaybe<{ id: string; student_id: string; ai_generation_id: string | null; status: 'pending_review' }>(await db.from('plans').select('id, student_id, ai_generation_id, status').eq('id', planId).eq('status', 'pending_review').maybeSingle());
      if (!plan) throw new ForbiddenError('revisão não encontrada');
      const accessible = await loadAccessibleStudents(request.coach!.id);
      if (!accessible.some((student) => student.id === plan.student_id)) throw new ForbiddenError('revisão não encontrada');
      if (status === 'approved') {
        const activated = await activatePlan(plan.id, request.coach!.id);
        if (plan.ai_generation_id) {
          await db.from('ai_generations').update({ review_status: 'approved', reviewed_by_coach_id: request.coach!.id, reviewed_at: new Date().toISOString() }).eq('id', plan.ai_generation_id);
          await recordAiEvent({ generationId: plan.ai_generation_id, planId: plan.id, actorKind: 'coach', actorId: request.coach!.id, eventType: 'approved', metadata: { combined_publish: true } });
          await recordAiEvent({ generationId: plan.ai_generation_id, planId: plan.id, actorKind: 'coach', actorId: request.coach!.id, eventType: 'published', metadata: { combined_publish: true } });
        }
        void notifyStudent(activated).catch((error) => logger.warn({ err: error, planId: plan.id }, 'não consegui avisar o aluno sobre a publicação'));
      } else {
        await archivePlan(plan.id);
        if (plan.ai_generation_id) {
          await db.from('ai_generations').update({ review_status: 'rejected', reviewed_by_coach_id: request.coach!.id, reviewed_at: new Date().toISOString() }).eq('id', plan.ai_generation_id);
          await recordAiEvent({ generationId: plan.ai_generation_id, planId: plan.id, actorKind: 'coach', actorId: request.coach!.id, eventType: 'rejected', metadata: {} });
        }
      }
      return { status, plan_id: plan.id };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.get('/coach/notification-preferences', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const row = unwrapMaybe<Record<string, unknown>>(await db.from('coach_notification_preferences').select('*').eq('coach_id', request.coach!.id).maybeSingle());
      return { ...DEFAULT_PREFERENCES, ...(row ? normalizePreferences(row) : {}) };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.patch('/coach/notification-preferences', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const patch = coachNotificationPreferencesPatchSchema.parse(request.body);
      const row = unwrap<Record<string, unknown>>(await db.from('coach_notification_preferences').upsert({ coach_id: request.coach!.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'coach_id' }).select('*').single());
      return { ...DEFAULT_PREFERENCES, ...normalizePreferences(row) };
    } catch (error) { return errorResponse(reply, error); }
  });

  api.patch('/coach/notification-preferences/class-mode', async (request: AuthenticatedRequest, reply) => {
    try {
      await assertProfessionalEntitlement(request.coach!);
      const { duration_minutes } = z.object({ duration_minutes: z.number().int().min(1).max(180) }).parse(request.body);
      const classModeUntil = new Date(Date.now() + duration_minutes * 60_000).toISOString();
      const row = unwrap<Record<string, unknown>>(await db.from('coach_notification_preferences').upsert({ coach_id: request.coach!.id, class_mode_until: classModeUntil, updated_at: new Date().toISOString() }, { onConflict: 'coach_id' }).select('*').single());
      return { ...DEFAULT_PREFERENCES, ...normalizePreferences(row) };
    } catch (error) { return errorResponse(reply, error); }
  });
}

function normalizePreferences(row: Record<string, unknown>): Record<string, unknown> {
  const result = { ...row };
  if (typeof result.business_hours_start === 'string') result.business_hours_start = result.business_hours_start.slice(0, 5);
  if (typeof result.business_hours_end === 'string') result.business_hours_end = result.business_hours_end.slice(0, 5);
  delete result.coach_id;
  return result;
}
