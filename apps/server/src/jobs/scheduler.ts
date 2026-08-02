import { features } from '../config.js';
import { db, unwrap, type ChannelKind } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { telegramAdapter } from '../messaging/telegram.js';
import { whatsappAdapter } from '../messaging/whatsapp.js';
import { todayInTimezone } from '../repos/tracking.js';

/**
 * Agendador simples, em processo.
 *
 * Usa a tabela `scheduled_jobs` como fila com lock por linha. Para o volume
 * desta fase isso basta e evita subir Redis/BullMQ só para mandar lembrete —
 * quando passar de alguns milhares de alunos, troca-se a implementação sem
 * mexer no resto: quem chama só conhece `enqueue`.
 */

const TICK_MS = 60_000;
const BATCH_SIZE = 50;
/** Job travado além disso é considerado órfão (processo morreu no meio). */
const LOCK_TIMEOUT_MS = 5 * 60_000;

let timer: NodeJS.Timeout | null = null;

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
  coachId?: string | null;
  runAt: Date;
  payload?: Record<string, unknown>;
}): Promise<void> {
  await db.from('scheduled_jobs').insert({
    job_type: input.jobType,
    student_id: input.studentId ?? null,
    coach_id: input.coachId ?? null,
    run_at: input.runAt.toISOString(),
    payload: input.payload ?? {},
  });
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

  await enqueue({ jobType: 'checkin_reminder', studentId, runAt });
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
    const staleBefore = new Date(Date.now() - LOCK_TIMEOUT_MS).toISOString();

    const due = unwrap<
      { id: string; job_type: string; student_id: string | null; payload: Record<string, unknown> }[]
    >(
      await db
        .from('scheduled_jobs')
        .select('id, job_type, student_id, payload')
        .is('completed_at', null)
        .lte('run_at', new Date().toISOString())
        .or(`locked_at.is.null,locked_at.lt.${staleBefore}`)
        .limit(BATCH_SIZE),
    );

    for (const job of due) {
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

      try {
        await runJob(job.job_type, job.student_id, job.payload, job.id);
        await db
          .from('scheduled_jobs')
          .update({ completed_at: new Date().toISOString() })
          .eq('id', job.id);
      } catch (err) {
        logger.error({ err, jobId: job.id, type: job.job_type }, 'job falhou');
        await db
          .from('scheduled_jobs')
          .update({
            locked_at: null,
            last_error: String(err).slice(0, 500),
            attempts: (job as { attempts?: number }).attempts ?? 0,
          })
          .eq('id', job.id);
      }
    }
  } catch (err) {
    logger.error({ err }, 'tick do agendador falhou');
  }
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
    case 'custom_message':
      if (studentId) await sendToStudent(studentId, String(payload.text ?? ''));
      break;
    default:
      logger.warn({ jobType }, 'tipo de job desconhecido');
  }
}

/** Não lembra quem já fez o check-in de hoje — nada irrita mais que isso. */
async function sendCheckinReminder(studentId: string, jobId: string): Promise<void> {
  const student = unwrap<{ timezone: string; status: string }>(
    await db.from('students').select('timezone, status').eq('id', studentId).single(),
  );

  // Aluno pausado ou que saiu não recebe lembrete, e a corrente para aqui.
  if (student.status !== 'active') return;

  const today = todayInTimezone(student.timezone);
  const { data: existing } = await db
    .from('checkins')
    .select('id')
    .eq('student_id', studentId)
    .eq('reference_date', today)
    .maybeSingle();

  if (!existing) {
    await sendToStudent(
      studentId,
      'Oi! A Cadia passa para lembrar do check-in de hoje. Leva menos de um minuto. 🙂',
      [{ label: '✅ Fazer check-in', data: 'menu:checkin' }],
    );
  }

  // Re-arma a corrente: quem não respondeu hoje continua sendo lembrado amanhã.
  await scheduleNextCheckinReminder(studentId, student.timezone, 19, jobId);
}

async function sendToStudent(
  studentId: string,
  text: string,
  buttons?: { label: string; data: string }[],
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
      await adapter.send(channel.external_id, { text, parseMode: 'plain', buttons });
    } catch (err) {
      logger.warn({ err, studentId, kind: channel.kind }, 'falha ao enviar lembrete');
    }
  }
}
