import { features } from '../config.js';
import { db, unwrap } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, setState } from '../repos/conversation.js';
import {
  findStudentByChannel, getLatestAnamnesis, updateStudent, type StudentContext,
} from '../repos/students.js';
import { suggestFirstCommitment } from '../domain/barriers.js';
import type { AdherenceBarrier } from '../repos/adherence.js';
import { recordMeasurement } from '../repos/tracking.js';
import { scheduleFirstWeeklySummary, scheduleNextCheckinReminder } from '../jobs/scheduler.js';
import { ANAMNESIS_STEPS, nextStep, splitAnswers, stepById, progressLabel, type AnswerValue } from './anamnesis.js';
import { hasCompletedAnamnesis, mainMenu, welcome } from './menu.js';

const CADENCE_LABEL: Record<string, string> = {
  daily: 'todo dia', weekdays: 'nos dias de semana', few_times_week: 'algumas vezes por semana',
};

/** Data (YYYY-MM-DD) do primeiro resumo semanal, 7 dias à frente no fuso do aluno. */
function firstWeeklySummaryDate(timezone: string, from = new Date()): string {
  const sevenDaysLater = new Date(from.getTime() + 7 * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(sevenDaysLater);
}

export async function startCommand(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
  if (!ctx.student.terms_accepted_at) return welcome();
  if (await hasCompletedAnamnesis(ctx.student.id)) {
    await clearState(msg.channel, msg.externalId);
    return [{
      text: '✅ Seu cadastro já está concluído. Não vou começar tudo de novo.',
      parseMode: 'plain',
    }, mainMenu(ctx)];
  }
  return startAnamnesis(ctx, msg);
}

export async function startAnamnesis(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  if (!ctx.student.terms_accepted_at) {
    return welcome();
  }

  const first = nextStep({});
  if (!first) return [{ text: 'Questionário indisponível.', parseMode: 'plain' }];

  await setState(msg.channel, msg.externalId, `anamnesis.${first.id}`, { answers: {} });

  return [
    {
      text: [
        '📋 *Anamnese*',
        '',
        `São ${ANAMNESIS_STEPS.length} perguntas rápidas, em partes: primeiro sua saúde e segurança,`,
        'depois seu objetivo, sua rotina hoje, sua maior dificuldade e como você',
        'quer que eu te acompanhe. Elas são a base de tudo: sem elas eu não',
        'consigo montar nada seguro para o seu acompanhamento.',
        '',
        'Pode responder com calma. Se quiser parar, manda /cancelar.',
      ].join('\n'),
      parseMode: 'markdown',
    },
    askStep(first.id),
  ];
}

function askStep(stepId: string): OutboundMessage {
  const step = stepById(stepId)!;
  return {
    text: `${step.prompt}\n${progressLabel(stepId)}`,
    parseMode: 'markdown',
    buttons: step.buttons,
  };
}

export async function continueAnamnesis(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepId: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const step = stepById(stepId);
  if (!step) {
    await clearState(msg.channel, msg.externalId);
    return [{ text: 'Perdi o fio da meada. Manda /anamnese para recomeçar.', parseMode: 'plain' }];
  }

  const answers = (draft.answers ?? {}) as Record<string, AnswerValue>;
  const parsed = step.parse(input);

  if ('error' in parsed) {
    return [
      { text: `${parsed.error}${step.hint ? `\n_${step.hint}_` : ''}`, parseMode: 'markdown', buttons: step.buttons },
    ];
  }

  answers[step.id] = parsed.value;
  const following = nextStep(answers, step.id);

  if (following) {
    await setState(msg.channel, msg.externalId, `anamnesis.${following.id}`, { answers });
    return [askStep(following.id)];
  }

  await finishAnamnesis(ctx, answers);
  await clearState(msg.channel, msg.externalId);

  const refreshed = await findStudentByChannel(msg.channel, msg.externalId);
  return completionMessages(refreshed ?? ctx);
}

async function finishAnamnesis(
  ctx: StudentContext,
  answers: Record<string, AnswerValue>,
): Promise<void> {
  const { studentPatch, anamnesisColumns, raw } = splitAnswers(answers);

  const previous = await getLatestAnamnesis(ctx.student.id);
  unwrap(
    await db
      .from('anamneses')
      .insert({
        student_id: ctx.student.id,
        version: (previous?.version ?? 0) + 1,
        answers: raw,
        ...anamnesisColumns,
        completed_at: new Date().toISOString(),
      })
      .select('id')
      .single(),
  );

  // Resultado do onboarding (cadia-refactor.md §4): compromisso pequeno a
  // partir da barreira declarada, e data do primeiro resumo semanal.
  const barrier = anamnesisColumns.primary_barrier as AdherenceBarrier | undefined;
  const firstWeeklySummaryAt = firstWeeklySummaryDate(ctx.student.timezone);
  const finalPatch: Record<string, unknown> = {
    ...studentPatch,
    status: 'active',
    first_weekly_summary_at: firstWeeklySummaryAt,
  };
  if (barrier) finalPatch.first_commitment = suggestFirstCommitment(barrier);
  await updateStudent(ctx.student.id, finalPatch as never);

  // Aluno recém-ativado entra na corrente de lembretes, no horário que ele escolheu.
  const reminderHour = typeof studentPatch.reminder_hour === 'number' ? studentPatch.reminder_hour : ctx.student.reminder_hour;
  void scheduleNextCheckinReminder(ctx.student.id, ctx.student.timezone, reminderHour).catch((err) =>
    logger.warn({ err, studentId: ctx.student.id }, 'não consegui agendar o lembrete'),
  );
  void scheduleFirstWeeklySummary(ctx.student.id, ctx.student.timezone, firstWeeklySummaryAt, reminderHour).catch((err) =>
    logger.warn({ err, studentId: ctx.student.id }, 'não consegui agendar o primeiro resumo semanal'),
  );

  // O peso da anamnese vira o primeiro ponto da série histórica — senão o
  // gráfico de progresso começaria vazio até o primeiro /peso.
  const weight = anamnesisColumns.weight_kg;
  if (typeof weight === 'number') {
    await recordMeasurement({ studentId: ctx.student.id, weightKg: weight });
  }
}

function formatSummaryDate(isoDate: string | null): string {
  if (!isoDate) return 'em breve';
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

function completionMessages(ctx: StudentContext): OutboundMessage[] {
  const done: OutboundMessage = {
    text: '✅ *Anamnese concluída!* Obrigado — isso muda tudo na qualidade do acompanhamento.',
    parseMode: 'markdown',
  };

  // Explica o que o Cadia vai fazer a partir daqui (cadia-refactor.md §4,
  // "Resultado do onboarding") — cadência, compromisso e data do resumo.
  const plan: OutboundMessage = {
    text: [
      `A partir de agora eu vou te acompanhar ${CADENCE_LABEL[ctx.student.checkin_cadence] ?? 'com regularidade'}, por volta das ${ctx.student.reminder_hour}h.`,
      ctx.student.first_commitment ? `\nSeu primeiro compromisso: ${ctx.student.first_commitment}` : '',
      `\nSeu primeiro resumo semanal chega em ${formatSummaryDate(ctx.student.first_weekly_summary_at)}.`,
    ].filter(Boolean).join(''),
    parseMode: 'plain',
  };

  if (ctx.student.profile === 'ai' && features.ai) {
    return [
      done,
      plan,
      {
        text: 'Quer que eu monte uma sugestão de dieta ou de treino agora?',
        parseMode: 'plain',
        buttons: [
          { label: '🥗 Sugerir dieta', data: 'ai:diet' },
          { label: '🏋️ Sugerir treino', data: 'ai:workout' },
          { label: 'Agora não', data: 'menu:main' },
        ],
      },
    ];
  }

  return [done, plan, mainMenu(ctx)];
}
