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
import { recordWeightOnDay, todayInTimezone } from '../repos/tracking.js';
import { scheduleFirstWeeklySummary, scheduleMealRemindersForStudent, scheduleNextCheckinReminder } from '../jobs/scheduler.js';
import { ANAMNESIS_STEPS, ANAMNESIS_SECTIONS, nextStep, nextStepInSection, splitAnswers, stepById, progressLabel, type AnswerValue } from './anamnesis.js';
import { hasCompletedAnamnesis, mainMenu, welcome } from './menu.js';
import type { Anamnesis } from '../lib/db.js';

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
  if (studentPatch.wants_meal_reminder === true) {
    void scheduleMealRemindersForStudent(ctx.student.id).catch((err) =>
      logger.warn({ err, studentId: ctx.student.id }, 'não consegui agendar lembretes de refeição'),
    );
  }

  // O peso da anamnese vira o primeiro ponto da série histórica — senão o
  // gráfico de progresso começaria vazio até o primeiro /peso. Único ponto
  // de escrita (onboarding e refazer passam por aqui) com dedupe por dia:
  // refazer a anamnese no mesmo dia não grava uma segunda medição.
  const weight = anamnesisColumns.weight_kg;
  if (typeof weight === 'number') {
    await recordWeightOnDay(ctx.student.id, weight, todayInTimezone(ctx.student.timezone));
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

const GOAL_LABEL: Record<string, string> = {
  fat_loss: 'emagrecer', muscle_gain: 'ganhar massa', maintenance: 'manter',
  health: 'saúde geral', performance: 'performance',
};
const ACTIVITY_LABEL: Record<string, string> = {
  sedentary: 'sedentário', light: 'leve', moderate: 'moderada',
  high: 'intensa', athlete: 'atleta',
};

function yesNoLabel(value: boolean | null | undefined): string {
  return value === true ? 'sim' : value === false ? 'não' : '—';
}

function listLabel(value: string[] | null | undefined): string {
  return value && value.length > 0 ? value.join(', ') : 'não';
}

function anamnesisBrief(anamnesis: Anamnesis): string {
  const lines = [
    `Objetivo: ${GOAL_LABEL[anamnesis.goal ?? ''] ?? '—'}`,
  ];
  if (anamnesis.activity_level) {
    lines.push(
      `Rotina: ${ACTIVITY_LABEL[anamnesis.activity_level] ?? '—'} · ` +
      `${anamnesis.training_days_per_week ?? '—'} dias/semana`,
    );
  }
  const chronic = anamnesis.chronic_conditions.length > 0
    ? ` (${anamnesis.chronic_conditions.join(', ')})`
    : '';
  const meds = anamnesis.medications.length > 0
    ? ` (${anamnesis.medications.join(', ')})`
    : '';
  lines.push(
    `Saúde: condições ${yesNoLabel(anamnesis.has_chronic_condition)}${chronic} · ` +
    `medicação ${yesNoLabel(anamnesis.takes_medication)}${meds} · ` +
    `lesões ${listLabel(anamnesis.injuries)} · ` +
    `transtorno alimentar ${yesNoLabel(anamnesis.has_eating_disorder_history)}`,
  );
  lines.push(
    `Alimentação: alergias ${listLabel(anamnesis.food_allergies)} · ` +
    `restrições ${listLabel(anamnesis.dietary_restrictions)}`,
  );
  if (anamnesis.success_definition) lines.push(`Compromisso: ${anamnesis.success_definition}`);
  if (anamnesis.weight_kg !== null && anamnesis.weight_kg !== undefined) {
    lines.push(`Peso: ${anamnesis.weight_kg} kg — atualiza com /peso`);
  }
  return lines.join('\n');
}

/**
 * Entrada do modo edição (Etapa 9): `/anamnese` para quem já completou o
 * wizard. Em vez de reabrir as 20 perguntas do zero (o que re-perguntaria
 * identidade), mostra um resumo da anamnese vigente + o menu de seções.
 */
export async function startAnamnesisEdit(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  const latest = await getLatestAnamnesis(ctx.student.id);
  if (!latest?.completed_at) return startAnamnesis(ctx, msg);
  return anamnesisEditMenu(ctx);
}

export async function anamnesisEditMenu(ctx: StudentContext): Promise<OutboundMessage[]> {
  const latest = await getLatestAnamnesis(ctx.student.id);
  if (!latest?.completed_at) {
    return [{
      text: 'Você ainda não completou a anamnese. Manda /anamnese para começar.',
      parseMode: 'plain',
    }];
  }
  return [{
    text: [
      `*Sua anamnese* (versão ${latest.version})`,
      '',
      anamnesisBrief(latest),
      '',
      'Qual seção você quer ajustar?',
      '_Para nome, nascimento, sexo ou altura, use /perfil._',
    ].join('\n'),
    parseMode: 'markdown',
    buttons: [
      ...ANAMNESIS_SECTIONS.map((section) => ({
        label: section.label,
        data: `anamnesis-edit.${section.id}`,
      })),
      { label: '✅ Pronto', data: 'menu:main' },
    ],
  }];
}

/**
 * Inicia a edição de uma seção: responde só os passos daquela seção (com o
 * mesmo prompt/parse/buttons do wizard completo) e volta ao menu de seções.
 * A base da anamnese vigente alimenta os `skipIf` dos detalhamentos.
 */
export async function startAnamnesisEditSection(
  ctx: StudentContext,
  msg: InboundMessage,
  sectionId: string,
): Promise<OutboundMessage[]> {
  const section = ANAMNESIS_SECTIONS.find((s) => s.id === sectionId);
  const latest = await getLatestAnamnesis(ctx.student.id);
  if (!section || !latest?.completed_at) {
    return anamnesisEditMenu(ctx);
  }
  const base = (latest.answers ?? {}) as Record<string, AnswerValue>;
  const first = nextStepInSection(section, base, new Set());
  if (!first) return anamnesisEditMenu(ctx);

  await setState(msg.channel, msg.externalId, `anamnesis-edit.${section.id}`, {
    answers: {},
    base,
  });
  return [askStep(first.id)];
}

export async function continueAnamnesisEdit(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  sectionId: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const section = ANAMNESIS_SECTIONS.find((s) => s.id === sectionId);
  if (!section) {
    await clearState(msg.channel, msg.externalId);
    return anamnesisEditMenu(ctx);
  }
  const base = (draft.base ?? {}) as Record<string, AnswerValue>;
  const edited = (draft.answers ?? {}) as Record<string, AnswerValue>;

  const step = nextStepInSection(section, { ...base, ...edited }, new Set(Object.keys(edited)));
  if (!step) return anamnesisEditMenu(ctx);

  const parsed = step.parse(input);
  if ('error' in parsed) {
    return [
      { text: `${parsed.error}${step.hint ? `\n_${step.hint}_` : ''}`, parseMode: 'markdown', buttons: step.buttons },
    ];
  }

  edited[step.id] = parsed.value;
  const next = nextStepInSection(section, { ...base, ...edited }, new Set(Object.keys(edited)));

  if (!next) {
    await finishAnamnesisEdit(ctx, edited);
    await clearState(msg.channel, msg.externalId);
    return [
      { text: '✅ Seção atualizada.', parseMode: 'plain' },
      ...(await anamnesisEditMenu(ctx)),
    ];
  }

  await setState(msg.channel, msg.externalId, `anamnesis-edit.${section.id}`, {
    answers: edited,
    base,
  });
  return [askStep(next.id)];
}

/**
 * Grava uma nova versão da anamnese com apenas a seção editada: copia todos
 * os campos da versão anterior (via `getLatestAnamnesis`), sobrescreve só os
 * passos respondidos e não toca em `students` — identidade/preferências não
 * entram no modo edição. Espelha o mecanismo de `finishAnamnesis`
 * (insert direto em `anamneses` via supabase `db.from`), mas é uma função
 * separada e NÃO grava medição de peso (`recordWeightOnDay` é só do
 * onboarding/refazer completo — peso tem o caminho próprio `/peso`).
 */
async function finishAnamnesisEdit(
  ctx: StudentContext,
  edited: Record<string, AnswerValue>,
): Promise<void> {
  const prev = await getLatestAnamnesis(ctx.student.id);
  const prevColumns: Record<string, unknown> = prev
    ? {
        weight_kg: prev.weight_kg,
        activity_level: prev.activity_level,
        goal: prev.goal,
        training_days_per_week: prev.training_days_per_week,
        has_chronic_condition: prev.has_chronic_condition,
        chronic_conditions: prev.chronic_conditions,
        takes_medication: prev.takes_medication,
        medications: prev.medications,
        food_allergies: prev.food_allergies,
        dietary_restrictions: prev.dietary_restrictions,
        injuries: prev.injuries,
        is_pregnant_or_breastfeeding: prev.is_pregnant_or_breastfeeding,
        has_eating_disorder_history: prev.has_eating_disorder_history,
        success_definition: prev.success_definition,
        has_existing_plan: prev.has_existing_plan,
        existing_plan_source: prev.existing_plan_source,
        diet_attempt_duration: prev.diet_attempt_duration,
        meal_prep_minutes: prev.meal_prep_minutes,
        primary_barrier: prev.primary_barrier,
      }
    : {};

  const { anamnesisColumns } = splitAnswers(edited);
  const columns: Record<string, unknown> = { ...prevColumns, ...anamnesisColumns };
  const raw = { ...(prev?.answers ?? {}), ...edited };

  unwrap(
    await db
      .from('anamneses')
      .insert({
        student_id: ctx.student.id,
        version: (prev?.version ?? 0) + 1,
        answers: raw,
        ...columns,
        completed_at: new Date().toISOString(),
      })
      .select('id')
      .single(),
  );

  logger.info({ studentId: ctx.student.id, version: (prev?.version ?? 0) + 1 }, 'anamnese editada por seção');
}
