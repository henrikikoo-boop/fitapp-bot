import type { InboundMessage, OutboundMessage, ReplyButton } from '../messaging/types.js';
import { DomainError } from '../lib/errors.js';
import { clearState, getState, setState } from '../repos/conversation.js';
import { getActivePlan } from '../repos/plans.js';
import { todayInTimezone } from '../repos/tracking.js';
import type { StudentContext } from '../repos/students.js';
import {
  completeWorkoutSession,
  getWorkoutSessionState,
  lastLoadForExercise,
  logWorkoutSet,
  resolvePlanDaySession,
  startWorkoutSession,
  type PlanDayExercise,
  type PlanDaySession,
  type WorkoutSessionRow,
} from '../repos/workout-sessions.js';
import { mainMenu } from './menu.js';

/**
 * Etapa 7 — registro de treino por série no bot.
 *
 * `/treino` continua só mostrando o plano. Entrada de sessão:
 * `/treinando` / `menu:workout_session`. Sem plano ativo → bloqueia (decisão
 * de produto). Gravação direta em `workout_sessions`/`workout_sets` (alunos
 * do bot não têm `auth_user_id` pra RPC do mobile).
 */

interface SessionDraft {
  planId: string;
  sessionId: string;
  sessionDate: string;
  sessionKey: string;
  focus: string;
  exercises: PlanDayExercise[];
  exerciseIndex?: number;
  mode?: 'batch' | 'perset';
  setIndex?: number;
  weightKg?: number;
}

function asDraft(raw: Record<string, unknown>): SessionDraft {
  return raw as unknown as SessionDraft;
}

function parseWeightKg(input: string): number | null {
  const cleaned = input.trim().toLowerCase().replace(/\s*kg\s*$/i, '').replace(',', '.');
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 1000) return null;
  return Math.round(n * 100) / 100;
}

function parseReps(input: string): number | null {
  const n = Number(input.trim().replace(/\D/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 1000) return null;
  return Math.trunc(n);
}

function countedSets(session: WorkoutSessionRow, exerciseIndex: number): number {
  return session.sets.filter((s) => Number(s.exercise_index) === exerciseIndex).length;
}

function exerciseDone(session: WorkoutSessionRow, exercise: PlanDayExercise): boolean {
  return countedSets(session, exercise.index) >= exercise.sets;
}

function formatSetLine(weightKg: number, reps: number): string {
  return `${weightKg} kg × ${reps}`;
}

async function pickerMessage(
  ctx: StudentContext,
  msg: InboundMessage,
  draft: SessionDraft,
): Promise<OutboundMessage[]> {
  const session = await getWorkoutSessionState(ctx.student.id, draft.planId, draft.sessionDate);
  if (!session) throw new DomainError('Sessão de treino não encontrada.');

  if (session.status === 'completed') {
    await clearState(msg.channel, msg.externalId);
    return [
      {
        text: sessionSummary(draft, session),
        parseMode: 'markdown',
      },
      mainMenu(ctx),
    ];
  }

  const buttons: ReplyButton[] = draft.exercises.map((ex) => {
    const done = exerciseDone(session, ex);
    const logged = countedSets(session, ex.index);
    const mark = done ? '✅' : logged > 0 ? '🟨' : '⬜';
    return {
      label: `${mark} ${ex.name}`.slice(0, 64),
      data: `workout:ex:${ex.index}`,
    };
  });
  buttons.push({ label: '🏁 Concluir treino', data: 'workout:complete' });

  await setState(msg.channel, msg.externalId, 'workout.picker', draft as unknown as Record<string, unknown>);

  return [
    {
      text: [
        `🏋️ *${draft.focus}*`,
        `Sessão: ${draft.sessionKey}`,
        '',
        'Escolhe o exercício pra registrar (ou conclui o treino):',
      ].join('\n'),
      parseMode: 'markdown',
      buttons,
    },
  ];
}

function sessionSummary(draft: SessionDraft, session: WorkoutSessionRow): string {
  const lines = [`✅ *Treino concluído* — ${draft.focus}`, ''];
  for (const ex of draft.exercises) {
    const sets = session.sets
      .filter((s) => Number(s.exercise_index) === ex.index)
      .sort((a, b) => Number(a.set_index) - Number(b.set_index));
    if (!sets.length) {
      lines.push(`• ${ex.name}: sem séries registradas`);
      continue;
    }
    const detail = sets
      .map((s) => formatSetLine(Number(s.weight_kg), Number(s.reps)))
      .join(', ');
    lines.push(`• ${ex.name}: ${detail}`);
  }
  const planned = draft.exercises.reduce((n, ex) => n + ex.sets, 0);
  const logged = session.sets.length;
  if (logged < planned) {
    lines.push('', `⚠️ ${planned - logged} série(s) planejada(s) ficaram sem registro — tudo bem, só um aviso.`);
  }
  return lines.join('\n');
}

export async function startWorkoutLogging(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  const state = await getState(msg.channel, msg.externalId);
  if (state?.step.startsWith('workout.')) {
    return continueWorkoutSession(ctx, msg, 'workout:back', state.step.slice('workout.'.length), state.draft);
  }

  const plan = await getActivePlan(ctx.student.id, 'workout');
  if (!plan) {
    return [
      {
        text:
          'Você ainda não tem um treino ativo. Gera um com o Coach IA (/ajustar) ou aceita uma proposta pendente — sem plano ativo não consigo registrar séries.',
        parseMode: 'plain',
        buttons: [
          { label: '🏋️ Ver treino', data: 'menu:workout' },
          { label: '🔄 Coach', data: 'menu:coach' },
          { label: '📋 Menu', data: 'menu:main' },
        ],
      },
    ];
  }

  const today = todayInTimezone(ctx.student.timezone);
  const day = resolvePlanDaySession(plan, today);
  if (!day || !day.exercises.length) {
    return [
      {
        text: 'Seu plano de treino ativo não tem exercícios cadastrados pra hoje. Confere com /treino.',
        parseMode: 'plain',
        buttons: [{ label: '🏋️ Ver treino', data: 'menu:workout' }],
      },
    ];
  }

  const existing = await getWorkoutSessionState(ctx.student.id, plan.id, today);
  if (existing?.status === 'completed') {
    await clearState(msg.channel, msg.externalId);
    const draft: SessionDraft = {
      planId: plan.id,
      sessionId: existing.id,
      sessionDate: today,
      sessionKey: day.key,
      focus: day.focus,
      exercises: day.exercises,
    };
    return [
      {
        text: `${sessionSummary(draft, existing)}\n\nSessão de hoje já está fechada. Consulta o plano com /treino.`,
        parseMode: 'markdown',
        buttons: [
          { label: '🏋️ Ver plano', data: 'menu:workout' },
          { label: '📋 Menu', data: 'menu:main' },
        ],
      },
    ];
  }

  const session = existing ?? (await startWorkoutSession({
    studentId: ctx.student.id,
    planId: plan.id,
    sessionKey: day.key,
    sessionDate: today,
  }));

  const draft: SessionDraft = {
    planId: plan.id,
    sessionId: session.id,
    sessionDate: today,
    sessionKey: day.key,
    focus: day.focus,
    exercises: day.exercises,
  };

  const prefix = existing ? 'Retomando seu treino de hoje:' : 'Bora treinar. Sessão de hoje aberta:';
  const picker = await pickerMessage(ctx, msg, draft);
  return [{ text: prefix, parseMode: 'plain' }, ...picker];
}

async function askMode(
  ctx: StudentContext,
  msg: InboundMessage,
  draft: SessionDraft,
  exercise: PlanDayExercise,
): Promise<OutboundMessage[]> {
  let lastHint = '';
  if (exercise.exerciseId) {
    const last = await lastLoadForExercise(ctx.student.id, exercise.exerciseId);
    if (last) {
      lastHint = `\nÚltima vez: ${formatSetLine(last.weightKg, last.reps)}.`;
    }
  }

  draft.exerciseIndex = exercise.index;
  draft.mode = undefined;
  draft.setIndex = undefined;
  draft.weightKg = undefined;
  await setState(msg.channel, msg.externalId, 'workout.mode', draft as unknown as Record<string, unknown>);

  return [
    {
      text: [
        `*${exercise.name}* — ${exercise.sets}×${exercise.reps}`,
        lastHint.trim(),
        '',
        'Como quer registrar?',
      ].filter(Boolean).join('\n'),
      parseMode: 'markdown',
      buttons: [
        { label: 'Mesma carga/rep em todas', data: 'workout:mode:batch' },
        { label: 'Série por série', data: 'workout:mode:perset' },
        { label: '↩️ Voltar', data: 'workout:back' },
      ],
    },
  ];
}

async function askWeight(
  msg: InboundMessage,
  draft: SessionDraft,
  exercise: PlanDayExercise,
  setLabel: string,
): Promise<OutboundMessage[]> {
  await setState(msg.channel, msg.externalId, 'workout.weight', draft as unknown as Record<string, unknown>);
  return [
    {
      text: `${exercise.name} — ${setLabel}\nQual a carga em kg? (ex.: 60 ou 60,5)`,
      parseMode: 'plain',
      buttons: [{ label: '↩️ Voltar', data: 'workout:back' }],
    },
  ];
}

async function askReps(
  msg: InboundMessage,
  draft: SessionDraft,
  exercise: PlanDayExercise,
  setLabel: string,
): Promise<OutboundMessage[]> {
  await setState(msg.channel, msg.externalId, 'workout.reps', draft as unknown as Record<string, unknown>);
  return [
    {
      text: `${exercise.name} — ${setLabel}\nCarga: ${draft.weightKg} kg. Quantas reps?`,
      parseMode: 'plain',
      buttons: [{ label: '↩️ Voltar', data: 'workout:back' }],
    },
  ];
}

function requireExercise(draft: SessionDraft): PlanDayExercise {
  const exercise = draft.exercises.find((e) => e.index === draft.exerciseIndex);
  if (!exercise) throw new DomainError('Exercício não encontrado nessa sessão.');
  return exercise;
}

export async function continueWorkoutSession(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  rawDraft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  const draft = asDraft(rawDraft);

  if (input === 'workout:back' || input === 'menu:workout_session') {
    draft.exerciseIndex = undefined;
    draft.mode = undefined;
    draft.setIndex = undefined;
    draft.weightKg = undefined;
    return pickerMessage(ctx, msg, draft);
  }

  if (input === 'workout:complete') {
    const session = await completeWorkoutSession(draft.sessionId);
    await clearState(msg.channel, msg.externalId);
    return [
      { text: sessionSummary(draft, session), parseMode: 'markdown' },
      mainMenu(ctx),
    ];
  }

  if (input.startsWith('workout:ex:')) {
    const index = Number(input.slice('workout:ex:'.length));
    const exercise = draft.exercises.find((e) => e.index === index);
    if (!exercise) {
      return [{ text: 'Esse exercício não está no treino de hoje.', parseMode: 'plain' }];
    }
    return askMode(ctx, msg, draft, exercise);
  }

  if (stepKey === 'mode' || input.startsWith('workout:mode:')) {
    const mode = input === 'workout:mode:batch' ? 'batch'
      : input === 'workout:mode:perset' ? 'perset'
        : null;
    if (!mode) {
      return [{ text: 'Escolhe uma das opções de registro.', parseMode: 'plain' }];
    }
    const exercise = requireExercise(draft);
    draft.mode = mode;
    draft.setIndex = 0;
    draft.weightKg = undefined;
    const setLabel = mode === 'batch'
      ? `todas as ${exercise.sets} séries`
      : `série 1/${exercise.sets}`;
    return askWeight(msg, draft, exercise, setLabel);
  }

  if (stepKey === 'weight') {
    if (input.startsWith('workout:')) {
      return [{ text: 'Manda a carga em kg (número), por favor.', parseMode: 'plain' }];
    }
    const weight = parseWeightKg(input);
    if (weight === null) {
      return [{ text: 'Não entendi a carga. Manda tipo 60 ou 60,5.', parseMode: 'plain' }];
    }
    const exercise = requireExercise(draft);
    draft.weightKg = weight;
    const setLabel = draft.mode === 'batch'
      ? `todas as ${exercise.sets} séries`
      : `série ${(draft.setIndex ?? 0) + 1}/${exercise.sets}`;
    return askReps(msg, draft, exercise, setLabel);
  }

  if (stepKey === 'reps') {
    if (input.startsWith('workout:')) {
      return [{ text: 'Manda o número de reps, por favor.', parseMode: 'plain' }];
    }
    const reps = parseReps(input);
    if (reps === null) {
      return [{ text: 'Não entendi as reps. Manda um número inteiro (ex.: 10).', parseMode: 'plain' }];
    }
    const exercise = requireExercise(draft);
    const weightKg = draft.weightKg;
    if (weightKg === undefined) {
      return askWeight(msg, draft, exercise, 'série');
    }

    if (draft.mode === 'batch') {
      for (let setIndex = 0; setIndex < exercise.sets; setIndex += 1) {
        await logWorkoutSet({
          sessionId: draft.sessionId,
          exerciseIndex: exercise.index,
          setIndex,
          weightKg,
          reps,
          exerciseId: exercise.exerciseId,
          operationId: `bot:set:${draft.sessionId}:${exercise.index}:${setIndex}:batch`,
        });
      }
      draft.exerciseIndex = undefined;
      draft.mode = undefined;
      draft.setIndex = undefined;
      draft.weightKg = undefined;
      const picker = await pickerMessage(ctx, msg, draft);
      return [
        {
          text: `✅ ${exercise.name}: ${exercise.sets}× ${formatSetLine(weightKg, reps)}`,
          parseMode: 'plain',
        },
        ...picker,
      ];
    }

    // série por série
    const setIndex = draft.setIndex ?? 0;
    await logWorkoutSet({
      sessionId: draft.sessionId,
      exerciseIndex: exercise.index,
      setIndex,
      weightKg,
      reps,
      exerciseId: exercise.exerciseId,
      operationId: `bot:set:${draft.sessionId}:${exercise.index}:${setIndex}:one`,
    });

    const next = setIndex + 1;
    if (next >= exercise.sets) {
      draft.exerciseIndex = undefined;
      draft.mode = undefined;
      draft.setIndex = undefined;
      draft.weightKg = undefined;
      const picker = await pickerMessage(ctx, msg, draft);
      return [
        {
          text: `✅ ${exercise.name} série ${setIndex + 1}: ${formatSetLine(weightKg, reps)} — exercício completo.`,
          parseMode: 'plain',
        },
        ...picker,
      ];
    }

    draft.setIndex = next;
    draft.weightKg = undefined;
    return [
      {
        text: `✅ Série ${setIndex + 1}: ${formatSetLine(weightKg, reps)} — próxima:`,
        parseMode: 'plain',
      },
      ...(await askWeight(msg, draft, exercise, `série ${next + 1}/${exercise.sets}`)),
    ];
  }

  if (stepKey === 'picker') {
    return pickerMessage(ctx, msg, draft);
  }

  return [
    {
      text: 'Não entendi nesse passo do treino. Toca num botão ou manda /cancelar.',
      parseMode: 'plain',
    },
  ];
}

/** Espelha o status da Etapa 7 no plano: gravação direta (sem RPC auth). */

export type { PlanDaySession };
