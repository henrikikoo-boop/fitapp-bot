import { features } from '../config.js';
import { db, unwrap, unwrapMaybe, type ChannelKind, type CheckinCadence, type CommunicationTone } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { telegramAdapter } from '../messaging/telegram.js';
import { whatsappAdapter } from '../messaging/whatsapp.js';
import { todayInTimezone } from '../repos/tracking.js';
import { expireTrials } from '../billing/commercial.js';
import { metrics } from '../observability/metrics.js';
import { buildReminderMessage, shouldRemindToday } from '../domain/reminders.js';
import { computeCurrentWeekSummary, formatWeeklySummary } from '../flows/weekly-summary.js';

/**
 * Agendador simples, em processo.
 *
 * Usa a tabela `scheduled_jobs` como fila com lock por linha. Para o volume
 * desta fase isso basta e evita subir Redis/BullMQ só para mandar lembrete —
 * quando passar de alguns milhares de alunos, troca-se a implementação sem
 * mexer no resto: quem chama só conhece `enqueue`.
 */

const TICK_MS = 60_000;
// Sending is delegated to BullMQ; the scheduler only paginates Postgres and
// can therefore claim a much larger batch without serializing provider calls.
const BATCH_SIZE = 500;
/** Job travado além disso é considerado órfão (processo morreu no meio). */
const LOCK_TIMEOUT_MS = 5 * 60_000;

let timer: NodeJS.Timeout | null = null;
let lastTrialSweep = 0;

export function startScheduler(): void {
  if (timer) return;
  timer = setInterval(() => void tick(), TICK_MS);
  // `unref` para o timer não segurar o processo vivo no shutdown.
  timer.unref();
  logger.info('agendador iniciado');
}

export function stopScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

export async function enqueue(input: {
  jobType: string;
  studentId?: string | null;
  runAt: Date;
  payload?: Record<string, unknown>;
  idempotencyKey?: string;
}): Promise<void> {
  const row = {
    job_type: input.jobType,
    student_id: input.studentId ?? null,
    run_at: input.runAt.toISOString(),
    payload: input.payload ?? {},
    idempotency_key: input.idempotencyKey ?? null,
  };
  if (input.idempotencyKey) {
    await db.from('scheduled_jobs').upsert(row, { onConflict: 'job_type,idempotency_key', ignoreDuplicates: true });
  } else {
    await db.from('scheduled_jobs').insert(row);
  }
}

/**
 * Agenda o lembrete de check-in do dia seguinte.
 *
 * Chamado depois de cada check-in e ao concluir a anamnese, formando uma
 * corrente: cada lembrete atendido agenda o próximo. Não há varredura diária
 * de toda a base — o trabalho acompanha quem está ativo.
 *
 * `hourLocal` é interpretado no fuso do aluno. Um lembrete às 19h de Brasília
 * não pode chegar às 16h para quem está no Acre.
 */
export async function scheduleNextCheckinReminder(
  studentId: string,
  timezone: string,
  hourLocal = 19,
  excludeJobId?: string,
): Promise<void> {
  const runAt = nextLocalOccurrence(timezone, hourLocal);

  // Cancela lembretes futuros ainda não enviados antes de criar o novo, senão
  // dois check-ins no mesmo dia empilhariam dois lembretes para amanhã.
  // `excludeJobId` protege o job que está sendo processado agora: ele ainda
  // não tem `completed_at` e seria apagado do próprio histórico.
  let cancel = db
    .from('scheduled_jobs')
    .delete()
    .eq('student_id', studentId)
    .eq('job_type', 'checkin_reminder')
    .is('completed_at', null);

  if (excludeJobId) cancel = cancel.neq('id', excludeJobId);
  await cancel;

  await enqueue({ jobType: 'checkin_reminder', studentId, runAt, idempotencyKey: `${studentId}:${runAt.toISOString().slice(0, 10)}` });
}

/**
 * Agenda o primeiro resumo semanal para a data exata prometida no onboarding
 * (`students.first_weekly_summary_at`) — depois disso a corrente se re-arma
 * sozinha a cada 7 dias (`scheduleNextWeeklySummary`).
 */
export async function scheduleFirstWeeklySummary(
  studentId: string,
  timezone: string,
  dateIso: string,
  hourLocal: number,
): Promise<void> {
  // Meio-dia UTC do dia alvo só para achar o offset do fuso correto — evita
  // ambiguidade bem na virada de horário de verão à meia-noite.
  const offsetMs = timezoneOffsetMs(timezone, new Date(`${dateIso}T12:00:00Z`));
  const localMidnight = new Date(`${dateIso}T00:00:00Z`);
  localMidnight.setUTCHours(hourLocal, 0, 0, 0);
  const runAt = new Date(localMidnight.getTime() - offsetMs);
  await enqueue({ jobType: 'weekly_summary', studentId, runAt, idempotencyKey: `${studentId}:weekly:${dateIso}` });
}

/** Re-arma a corrente semanal 7 dias à frente, no fuso e horário do aluno. */
export async function scheduleNextWeeklySummary(
  studentId: string,
  timezone: string,
  hourLocal: number,
  excludeJobId?: string,
): Promise<void> {
  const offsetMs = timezoneOffsetMs(timezone, new Date());
  const local = new Date(Date.now() + offsetMs);
  const target = new Date(local);
  target.setUTCHours(hourLocal, 0, 0, 0);
  target.setUTCDate(target.getUTCDate() + 7);
  const runAt = new Date(target.getTime() - offsetMs);

  let cancel = db
    .from('scheduled_jobs')
    .delete()
    .eq('student_id', studentId)
    .eq('job_type', 'weekly_summary')
    .is('completed_at', null);
  if (excludeJobId) cancel = cancel.neq('id', excludeJobId);
  await cancel;

  await enqueue({ jobType: 'weekly_summary', studentId, runAt, idempotencyKey: `${studentId}:weekly:${runAt.toISOString().slice(0, 10)}` });
}

/**
 * Agenda lembretes de refeição (Etapa 8) — um job por slot do plano ativo.
 * Opt-in (`wants_meal_reminder`). Cancela pendentes e recria a corrente.
 */
export async function scheduleMealRemindersForStudent(
  studentId: string,
  excludeJobId?: string,
): Promise<void> {
  let cancel = db
    .from('scheduled_jobs')
    .delete()
    .eq('student_id', studentId)
    .eq('job_type', 'meal_reminder')
    .is('completed_at', null);
  if (excludeJobId) cancel = cancel.neq('id', excludeJobId);
  await cancel;

  const student = unwrapMaybe<{ timezone: string; status: string; wants_meal_reminder: boolean }>(
    await db.from('students').select('timezone, status, wants_meal_reminder').eq('id', studentId).maybeSingle(),
  );
  if (!student || student.status !== 'active' || !student.wants_meal_reminder) return;

  const plan = unwrapMaybe<{ id: string; content: unknown }>(
    await db
      .from('plans')
      .select('id, content')
      .eq('student_id', studentId)
      .eq('kind', 'diet')
      .eq('status', 'active')
      .maybeSingle(),
  );
  if (!plan) return;

  const { ensureMealSlotKeys, parseMealHour, DEFAULT_MEAL_HOURS } = await import('../domain/meal-slots.js');
  const content = plan.content as { meals?: Array<{ name?: string; time?: string; slot_key?: string }> };
  const meals = ensureMealSlotKeys(
    (Array.isArray(content.meals) ? content.meals : []).map((m) => ({
      name: m.name ?? 'Refeição',
      time: m.time,
      slot_key: m.slot_key,
      items: [{ food: '—', qty: 1, unit: 'porção' }],
    })),
  );

  for (let i = 0; i < meals.length; i++) {
    const meal = meals[i]!;
    const hour = parseMealHour(meal.time) ?? DEFAULT_MEAL_HOURS[i % DEFAULT_MEAL_HOURS.length]!;
    const runAt = nextLocalOccurrence(student.timezone, hour);
    await enqueue({
      jobType: 'meal_reminder',
      studentId,
      runAt,
      payload: {
        slotKey: meal.slot_key,
        mealName: meal.name,
        planId: plan.id,
        hourLocal: hour,
      },
      idempotencyKey: `${studentId}:meal:${meal.slot_key}:${runAt.toISOString().slice(0, 10)}`,
    });
  }
}

/** Re-arma um único slot para o dia seguinte (após enviar o lembrete). */
async function scheduleNextMealReminder(
  studentId: string,
  timezone: string,
  hourLocal: number,
  payload: Record<string, unknown>,
): Promise<void> {
  const runAt = nextLocalOccurrence(timezone, hourLocal);
  const slotKey = String(payload.slotKey ?? 'meal');
  await enqueue({
    jobType: 'meal_reminder',
    studentId,
    runAt,
    payload,
    idempotencyKey: `${studentId}:meal:${slotKey}:${runAt.toISOString().slice(0, 10)}`,
  });
}

/**
 * Próxima ocorrência de `hourLocal` no fuso indicado, em UTC.
 *
 * Calcula o deslocamento do fuso pela diferença entre o mesmo instante
 * formatado em UTC e no fuso alvo — assim horário de verão é respeitado sem
 * tabela de offsets embutida no código.
 */
export function nextLocalOccurrence(timezone: string, hourLocal: number, now = new Date()): Date {
  const offsetMs = timezoneOffsetMs(timezone, now);

  // "Agora" deslocado para o fuso do aluno, para ler a data local correta.
  const local = new Date(now.getTime() + offsetMs);
  const target = new Date(local);
  target.setUTCHours(hourLocal, 0, 0, 0);

  // Se o horário de hoje já passou, vai para amanhã.
  if (target.getTime() <= local.getTime()) {
    target.setUTCDate(target.getUTCDate() + 1);
  }

  return new Date(target.getTime() - offsetMs);
}

function timezoneOffsetMs(timezone: string, at: Date): number {
  const asUtc = new Date(at.toLocaleString('en-US', { timeZone: 'UTC' }));
  const asLocal = new Date(at.toLocaleString('en-US', { timeZone: timezone }));
  return asLocal.getTime() - asUtc.getTime();
}

async function tick(): Promise<void> {
  try {
    if (Date.now() - lastTrialSweep >= 15 * 60_000) {
      lastTrialSweep = Date.now();
      try {
        await expireTrials();
      } catch (err) {
        // Compatibilidade durante rollout: a migração comercial pode chegar
        // depois do binário sem bloquear os lembretes legados.
        logger.warn({ err }, 'varredura de trials indisponível');
      }
    }
    const staleBefore = new Date(Date.now() - LOCK_TIMEOUT_MS).toISOString();

    const due = unwrap<
      { id: string; job_type: string; student_id: string | null; payload: Record<string, unknown>; attempts: number; max_attempts: number; next_attempt_at: string | null }[]
    >(
      await db
        .from('scheduled_jobs')
        .select('id, job_type, student_id, payload, attempts, max_attempts, next_attempt_at')
        .is('completed_at', null)
        .lte('run_at', new Date().toISOString())
        .or(`locked_at.is.null,locked_at.lt.${staleBefore}`)
        .limit(BATCH_SIZE),
    );

    for (const job of due) {
      if (job.next_attempt_at && new Date(job.next_attempt_at).getTime() > Date.now()) continue;
      // Lock otimista: só processa quem conseguiu marcar a linha. Duas
      // instâncias do servidor competindo — a segunda pega 0 linhas e desiste.
      const claimed = unwrap<{ id: string }[]>(
        await db
          .from('scheduled_jobs')
          .update({ locked_at: new Date().toISOString() })
          .eq('id', job.id)
          .is('completed_at', null)
          .or(`locked_at.is.null,locked_at.lt.${staleBefore}`)
          .select('id'),
      );
      if (claimed.length === 0) continue;
      metrics.increment('jobs_claimed_total', { job_type: job.job_type });
      const startedAt = Date.now();

      try {
        await runJob(job.job_type, job.student_id, job.payload, job.id);
        await db
          .from('scheduled_jobs')
          .update({ completed_at: new Date().toISOString() })
          .eq('id', job.id);
        metrics.increment('jobs_completed_total', { job_type: job.job_type });
        metrics.observe('job_duration_ms', Date.now() - startedAt, { job_type: job.job_type });
      } catch (err) {
        const attempt = job.attempts + 1;
        const maxAttempts = job.max_attempts || 5;
        logger.error({ error: err instanceof Error ? err.name : 'unknown', jobType: job.job_type }, 'job falhou');
        metrics.increment('jobs_failed_total', { job_type: job.job_type });
        metrics.increment('jobs_retries_total', { job_type: job.job_type });
        metrics.observe('job_duration_ms', Date.now() - startedAt, { job_type: job.job_type });
        if (attempt >= maxAttempts) {
          await db.from('scheduled_jobs').update({
            dead_lettered_at: new Date().toISOString(),
            completed_at: new Date().toISOString(),
            locked_at: null,
            attempts: attempt,
            last_error: err instanceof Error ? err.name : 'unknown_error',
          }).eq('id', job.id);
          metrics.increment('jobs_dead_lettered_total', { job_type: job.job_type });
        } else {
          await db.from('scheduled_jobs').update({
            locked_at: null,
            last_error: err instanceof Error ? err.name : 'unknown_error',
            attempts: attempt,
            next_attempt_at: new Date(Date.now() + Math.min(300_000, 1_000 * 2 ** (attempt - 1))).toISOString(),
          }).eq('id', job.id);
        }
      }
    }
  } catch (err) {
    logger.error({ error: describeSchedulerError(err) }, 'tick do agendador falhou');
  }
}

function describeSchedulerError(error: unknown): Record<string, string> {
  if (error instanceof Error) {
    return { name: error.name, message: error.message.slice(0, 240) };
  }

  if (typeof error === 'object' && error !== null) {
    const value = error as Record<string, unknown>;
    return Object.fromEntries(
      ['name', 'message', 'code', 'details', 'hint']
        .filter((key) => typeof value[key] === 'string')
        .map((key) => [key, String(value[key]).slice(0, 240)]),
    );
  }

  return { name: 'unknown', message: String(error).slice(0, 240) };
}

async function runJob(
  jobType: string,
  studentId: string | null,
  payload: Record<string, unknown>,
  jobId: string,
): Promise<void> {
  switch (jobType) {
    case 'checkin_reminder':
      if (studentId) await sendCheckinReminder(studentId, jobId);
      break;
    case 'weekly_summary':
      if (studentId) await sendWeeklySummary(studentId, jobId);
      break;
    case 'meal_reminder':
      if (studentId) await sendMealReminder(studentId, payload, jobId);
      break;
    case 'custom_message':
      if (studentId) await sendToStudent(studentId, String(payload.text ?? ''));
      break;
    default:
      logger.warn({ jobType }, 'tipo de job desconhecido');
  }
}

/**
 * Não lembra quem já fez o check-in de hoje — nada irrita mais que isso.
 * Lembrete adaptativo (domain/reminders.ts): respeita a cadência escolhida
 * no onboarding, o tom de comunicação, e espaça o envio para quem já
 * acumulou vários lembretes seguidos sem resposta.
 */
async function sendCheckinReminder(studentId: string, jobId: string): Promise<void> {
  const student = unwrap<{
    timezone: string; status: string; checkin_cadence: CheckinCadence; reminder_hour: number;
    communication_tone: CommunicationTone; consecutive_missed_checkins: number;
  }>(
    await db.from('students')
      .select('timezone, status, checkin_cadence, reminder_hour, communication_tone, consecutive_missed_checkins')
      .eq('id', studentId).single(),
  );

  // Aluno pausado ou que saiu não recebe lembrete, e a corrente para aqui.
  if (student.status !== 'active') return;

  const today = todayInTimezone(student.timezone);
  const yesterday = todayInTimezone(student.timezone, new Date(Date.now() - 86_400_000));
  const [{ data: existingToday }, { data: existingYesterday }] = await Promise.all([
    db.from('checkins').select('id').eq('student_id', studentId).eq('reference_date', today).maybeSingle(),
    db.from('checkins').select('id').eq('student_id', studentId).eq('reference_date', yesterday).maybeSingle(),
  ]);

  // O resultado de ontem decide o contador de hoje: respondeu, zera; não
  // respondeu, acumula — é o sinal que faz o backoff entrar em ação.
  const consecutiveMissed = existingYesterday ? 0 : student.consecutive_missed_checkins + 1;
  if (consecutiveMissed !== student.consecutive_missed_checkins) {
    await db.from('students').update({ consecutive_missed_checkins: consecutiveMissed }).eq('id', studentId);
  }

  if (!existingToday && shouldRemindToday(student.checkin_cadence, localNow(student.timezone), consecutiveMissed)) {
    const { text, buttons } = buildReminderMessage(student.communication_tone, consecutiveMissed);
    await sendToStudent(studentId, text, buttons);
  }

  // Re-arma a corrente: quem não respondeu hoje continua sendo lembrado amanhã.
  await scheduleNextCheckinReminder(studentId, student.timezone, student.reminder_hour, jobId);
}

/** Mesma convenção de `nextLocalOccurrence`: um `Date` cujos campos UTC representam o horário local. */
function localNow(timezone: string, now = new Date()): Date {
  return new Date(now.getTime() + timezoneOffsetMs(timezone, now));
}

/** Resumo semanal proativo (Fase 5) — respeita a preferência do aluno e sempre re-arma para +7 dias. */
async function sendWeeklySummary(studentId: string, jobId: string): Promise<void> {
  const student = unwrap<{ timezone: string; status: string; wants_weekly_summary: boolean; reminder_hour: number }>(
    await db.from('students').select('timezone, status, wants_weekly_summary, reminder_hour').eq('id', studentId).single(),
  );

  if (student.status === 'active' && student.wants_weekly_summary) {
    const metrics = await computeCurrentWeekSummary({ id: studentId, timezone: student.timezone });
    const message = formatWeeklySummary(metrics);
    await sendToStudent(studentId, message.text, undefined, message.parseMode === 'markdown' ? 'markdown' : 'plain');
  }

  if (student.status === 'active') {
    await scheduleNextWeeklySummary(studentId, student.timezone, student.reminder_hour, jobId);
  }
}

/** Lembrete de refeição opt-in (Etapa 8). */
async function sendMealReminder(
  studentId: string,
  payload: Record<string, unknown>,
  _jobId: string,
): Promise<void> {
  const student = unwrapMaybe<{ timezone: string; status: string; wants_meal_reminder: boolean }>(
    await db.from('students').select('timezone, status, wants_meal_reminder').eq('id', studentId).maybeSingle(),
  );
  if (!student || student.status !== 'active') return;

  const slotKey = String(payload.slotKey ?? '');
  const mealName = String(payload.mealName ?? 'Refeição');
  const hourLocal = Number(payload.hourLocal ?? 12);
  const planId = typeof payload.planId === 'string' ? payload.planId : null;

  if (student.wants_meal_reminder && slotKey) {
    const today = todayInTimezone(student.timezone);
    const { getMealLogForSlot } = await import('../repos/meal-logs.js');
    const existing = await getMealLogForSlot({
      studentId,
      slotKey,
      referenceDate: today,
    });
    if (!existing) {
      const preview = typeof payload.preview === 'string' ? payload.preview : '';
      const text =
        `🍽️ Hora do *${mealName}*${preview ? ` (${preview})` : ''}, conforme seu plano.\n\nComo foi?`;
      await sendToStudent(
        studentId,
        text,
        [
          { label: '✅ Conforme o plano', data: `meal:q:p:${slotKey}`.slice(0, 64) },
          { label: '🔁 Outra coisa', data: `meal:q:u:${slotKey}`.slice(0, 64) },
          { label: '📸 Foto', data: `meal:q:f:${slotKey}`.slice(0, 64) },
          { label: '❌ Não comi', data: `meal:q:k:${slotKey}`.slice(0, 64) },
        ],
        'markdown',
      );
    }
  }

  if (student.status === 'active' && student.wants_meal_reminder) {
    await scheduleNextMealReminder(studentId, student.timezone, hourLocal, {
      slotKey,
      mealName,
      planId,
      hourLocal,
    });
  }
}

async function sendToStudent(
  studentId: string,
  text: string,
  buttons?: { label: string; data: string }[],
  parseMode: 'plain' | 'markdown' = 'plain',
): Promise<void> {
  if (!text.trim()) return;

  const channels = unwrap<{ kind: ChannelKind; external_id: string }[]>(
    await db
      .from('student_channels')
      .select('kind, external_id')
      .eq('student_id', studentId)
      .is('blocked_at', null),
  );

  for (const channel of channels) {
    if (channel.kind === 'telegram' && !features.telegram) continue;
    if (channel.kind === 'whatsapp' && !features.whatsapp) continue;

    const adapter = channel.kind === 'telegram' ? telegramAdapter : whatsappAdapter;
    try {
      await adapter.send(channel.external_id, { text, parseMode, buttons });
    } catch (err) {
      logger.warn({ err, studentId, kind: channel.kind }, 'falha ao enviar lembrete');
    }
  }
}
