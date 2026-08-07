import { features } from '../config.js';
import { AI_DISCLAIMER_SHORT } from '../domain/guardrails.js';
import { ensureMealSlotKeys } from '../domain/meal-slots.js';
import { DomainError, ForbiddenError } from '../lib/errors.js';
import type { DietMeal } from '../lib/db.js';
import type { InboundMessage, OutboundMessage, ReplyButton } from '../messaging/types.js';
import { clearState, getState, setState } from '../repos/conversation.js';
import {
  adherencePctFromLogs,
  getMealLogForSlot,
  linkMealPhotoToLog,
  listMealLogsForDate,
  upsertMealLog,
  type MealLogStatus,
} from '../repos/meal-logs.js';
import { getActivePlan } from '../repos/plans.js';
import { getLatestAnamnesis, type StudentContext } from '../repos/students.js';
import { todayInTimezone } from '../repos/tracking.js';
import { analyzeMealPhoto } from '../ai/meal.js';
import { AiUnavailableError } from '../ai/client.js';
import { BillingProviderDeniedError } from '../billing/ai-gate.js';
import { canLogMealPhoto } from '../billing/plans.js';
import { storeProgressPhoto } from '../repos/media.js';
import { mainMenu } from './menu.js';
import { sendProcessingStatus } from './processing-status.js';

/**
 * Etapa 8 — registro de refeição ligado ao plano.
 *
 * Com plano de dieta ativo: escolhe o slot → toque (como planejado / outra
 * coisa / pulei) ou foto opcional. Sem plano: só estimativa por foto (legado).
 */

interface MealDraft {
  planId?: string | null;
  slotKey?: string;
  mealName?: string;
  /** Status preferido ao anexar foto (default as_planned). */
  pendingStatus?: MealLogStatus;
  referenceDate?: string;
}

function asDraft(raw: Record<string, unknown>): MealDraft {
  return raw as MealDraft;
}

function dietMeals(planContent: unknown): DietMeal[] {
  const content = planContent as { meals?: DietMeal[] };
  return Array.isArray(content.meals) ? content.meals : [];
}

function formatItemsPreview(meal: DietMeal, max = 3): string {
  const names = meal.items.slice(0, max).map((i) => i.food);
  const extra = meal.items.length > max ? ` +${meal.items.length - max}` : '';
  return names.length ? names.join(', ') + extra : 'sem itens listados';
}

function actionButtons(): ReplyButton[] {
  return [
    { label: '📸 Mandar foto', data: 'meal:a:f' },
    { label: '✅ Comi conforme o plano', data: 'meal:a:p' },
    { label: '🔁 Comi outra coisa', data: 'meal:a:u' },
    { label: '❌ Não comi essa', data: 'meal:a:k' },
    { label: 'Cancelar', data: '/cancelar' },
  ];
}

async function slotPickerMessage(
  ctx: StudentContext,
  msg: InboundMessage,
  planId: string,
  meals: Array<DietMeal & { slot_key: string }>,
): Promise<OutboundMessage[]> {
  const today = todayInTimezone(ctx.student.timezone);
  const logs = await listMealLogsForDate(ctx.student.id, today);
  const logged = new Set(logs.map((l) => l.meal_slot_key));

  const pending = meals.filter((m) => !logged.has(m.slot_key));
  const buttons: ReplyButton[] = pending.slice(0, 8).map((m) => ({
    label: m.name.slice(0, 40),
    data: `meal:s:${m.slot_key}`.slice(0, 64),
  }));
  buttons.push({ label: 'Fora do plano', data: 'meal:off' });
  buttons.push({ label: 'Cancelar', data: '/cancelar' });

  const doneLine = logs.length
    ? `\nJá registradas hoje: ${logs.map((l) => `${l.meal_name} (${statusLabel(l.status)})`).join('; ')}.`
    : '';

  await setState(msg.channel, msg.externalId, 'meal.pick', {
    planId,
    referenceDate: today,
  });

  return [
    {
      text:
        `🍽️ *Qual refeição você quer registrar?*\n\n` +
        (pending.length
          ? pending.map((m) => `• *${m.name}* — ${formatItemsPreview(m)}`).join('\n')
          : '_Todas as refeições do plano já têm registro hoje._ Você ainda pode marcar algo fora do plano.') +
        doneLine,
      parseMode: 'markdown',
      buttons,
    },
  ];
}

function statusLabel(status: MealLogStatus): string {
  if (status === 'as_planned') return 'conforme';
  if (status === 'substituted') return 'outra coisa';
  return 'não comi';
}

async function promptAction(
  ctx: StudentContext,
  msg: InboundMessage,
  draft: MealDraft,
): Promise<OutboundMessage[]> {
  await setState(msg.channel, msg.externalId, 'meal.action', draft as Record<string, unknown>);
  return [
    {
      text:
        `🍽️ *${draft.mealName}*\n\n` +
        'Como foi? Pode marcar com um toque (sem foto) ou mandar foto pra eu estimar macros.',
      parseMode: 'markdown',
      buttons: actionButtons(),
    },
  ];
}

async function saveTap(
  ctx: StudentContext,
  msg: InboundMessage,
  draft: MealDraft,
  status: MealLogStatus,
): Promise<OutboundMessage[]> {
  if (!draft.slotKey || !draft.mealName) {
    await clearState(msg.channel, msg.externalId);
    return [{ text: 'Não sei qual refeição era. Manda /refeicao de novo.', parseMode: 'plain' }];
  }
  const referenceDate = draft.referenceDate ?? todayInTimezone(ctx.student.timezone);
  await upsertMealLog({
    studentId: ctx.student.id,
    planId: draft.planId ?? null,
    slotKey: draft.slotKey,
    mealName: draft.mealName,
    referenceDate,
    status,
  });
  await clearState(msg.channel, msg.externalId);

  const plan = draft.planId ? await getActivePlan(ctx.student.id, 'diet') : null;
  const meals = plan ? ensureMealSlotKeys(dietMeals(plan.content)) : [];
  const logs = await listMealLogsForDate(ctx.student.id, referenceDate);
  const pct = meals.length ? adherencePctFromLogs(meals, logs) : null;
  const remaining = meals.filter((m) => !logs.some((l) => l.meal_slot_key === m.slot_key));

  const lines = [
    `✅ Registrado: *${draft.mealName}* — ${statusLabel(status)}.`,
  ];
  if (pct != null) lines.push('', `Aderência estimada hoje (pelos registros): ~${pct}%.`);
  if (remaining.length) {
    lines.push('', `Ainda faltam: ${remaining.map((m) => m.name).join(', ')}.`);
  }

  return [
    { text: lines.join('\n'), parseMode: 'markdown' },
    mainMenu(ctx),
  ];
}

async function askForPhoto(
  ctx: StudentContext,
  msg: InboundMessage,
  draft: MealDraft,
  pendingStatus: MealLogStatus,
): Promise<OutboundMessage[]> {
  if (!(await canLogMealPhoto(ctx.student))) {
    throw new ForbiddenError(
      'A análise de refeição por foto faz parte dos planos pagos. Você ainda pode marcar a refeição com os botões (sem foto).',
    );
  }
  if (!features.ai) {
    throw new DomainError('A análise por IA está temporariamente indisponível.');
  }
  await setState(msg.channel, msg.externalId, 'meal.photo', {
    ...draft,
    pendingStatus,
  } as Record<string, unknown>);
  return [
    {
      text:
        `📸 Manda a foto do prato${draft.mealName ? ` (*${draft.mealName}*)` : ''}.\n\n` +
        'Estimo kcal e macros em faixas. Até 3 fotos por dia no plano Full.',
      parseMode: 'markdown',
      buttons: [{ label: 'Cancelar', data: '/cancelar' }],
    },
  ];
}

export async function startMealLog(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
  const plan = await getActivePlan(ctx.student.id, 'diet');
  if (!plan) {
    if (!(await canLogMealPhoto(ctx.student))) {
      throw new ForbiddenError(
        'Sem plano de dieta ativo. A análise por foto faz parte dos planos pagos — manda /planos.',
      );
    }
    if (!features.ai) {
      throw new DomainError('A análise por IA está temporariamente indisponível.');
    }
    await setState(msg.channel, msg.externalId, 'meal.photo', {
      planId: null,
      slotKey: 'off_plan',
      mealName: 'Fora do plano',
      pendingStatus: 'substituted',
      referenceDate: todayInTimezone(ctx.student.timezone),
    });
    return [
      {
        text:
          '🍽️ *Refeição por foto*\n\n' +
          'Você não tem plano de dieta ativo — posso só estimar macros da foto. Manda a foto do prato.',
        parseMode: 'markdown',
        buttons: [{ label: 'Cancelar', data: '/cancelar' }],
      },
    ];
  }

  const meals = ensureMealSlotKeys(dietMeals(plan.content));
  if (!meals.length) {
    await setState(msg.channel, msg.externalId, 'meal.photo', {
      planId: plan.id,
      slotKey: 'off_plan',
      mealName: 'Fora do plano',
      pendingStatus: 'substituted',
      referenceDate: todayInTimezone(ctx.student.timezone),
    });
    return [
      {
        text: 'Seu plano de dieta não tem refeições listadas. Manda a foto do prato pra eu estimar macros.',
        parseMode: 'plain',
        buttons: [{ label: 'Cancelar', data: '/cancelar' }],
      },
    ];
  }

  return slotPickerMessage(ctx, msg, plan.id, meals);
}

/** Compat: exports antigos usados pelo router. */
export const startMealPhoto = startMealLog;

export async function continueMealFlow(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
): Promise<OutboundMessage[]> {
  const state = await getState(msg.channel, msg.externalId);
  const step = state?.step ?? 'meal.pick';
  const draft = asDraft(state?.draft ?? {});

  // Atalhos de lembrete (sem estado prévio): meal:q:<code>:<slotKey>
  if (input.startsWith('meal:q:')) {
    return handleQuickReminder(ctx, msg, input);
  }

  if (input.startsWith('meal:s:') || input === 'meal:off') {
    return handleSlotPick(ctx, msg, draft, input);
  }

  if (input.startsWith('meal:a:')) {
    return handleAction(ctx, msg, draft, input);
  }

  if (step === 'meal.photo' && msg.media?.kind === 'image') {
    return finishMealPhoto(ctx, msg, draft);
  }

  if (step === 'meal.photo') {
    return [
      {
        text: 'Manda a *foto* do prato, ou /cancelar.',
        parseMode: 'markdown',
        buttons: [{ label: 'Cancelar', data: '/cancelar' }],
      },
    ];
  }

  if (step === 'meal.action') {
    return [
      {
        text: 'Escolhe uma das opções abaixo, ou /cancelar.',
        parseMode: 'plain',
        buttons: actionButtons(),
      },
    ];
  }

  // meal.pick ou início
  return startMealLog(ctx, msg);
}

export const continueMealPhoto = continueMealFlow;

async function handleSlotPick(
  ctx: StudentContext,
  msg: InboundMessage,
  draft: MealDraft,
  input: string,
): Promise<OutboundMessage[]> {
  const plan = await getActivePlan(ctx.student.id, 'diet');
  const planId = draft.planId ?? plan?.id ?? null;
  const referenceDate = draft.referenceDate ?? todayInTimezone(ctx.student.timezone);

  if (input === 'meal:off') {
    return promptAction(ctx, msg, {
      planId,
      slotKey: 'off_plan',
      mealName: 'Fora do plano',
      pendingStatus: 'substituted',
      referenceDate,
    });
  }

  const slotKey = input.slice('meal:s:'.length);
  const meals = plan ? ensureMealSlotKeys(dietMeals(plan.content)) : [];
  const meal = meals.find((m) => m.slot_key === slotKey);
  const mealName = meal?.name ?? slotKey;

  const existing = await getMealLogForSlot({
    studentId: ctx.student.id,
    slotKey,
    referenceDate,
  });
  const prefix = existing
    ? `Essa refeição já estava como "${statusLabel(existing.status)}". Pode atualizar.\n\n`
    : '';

  const msgs = await promptAction(ctx, msg, {
    planId,
    slotKey,
    mealName,
    referenceDate,
  });
  if (prefix && msgs[0]) {
    msgs[0] = { ...msgs[0], text: prefix + (msgs[0].text ?? '') };
  }
  return msgs;
}

async function handleAction(
  ctx: StudentContext,
  msg: InboundMessage,
  draft: MealDraft,
  input: string,
): Promise<OutboundMessage[]> {
  const code = input.slice('meal:a:'.length);
  if (code === 'f') return askForPhoto(ctx, msg, draft, draft.pendingStatus ?? 'as_planned');
  if (code === 'p') return saveTap(ctx, msg, draft, 'as_planned');
  if (code === 'u') {
    // Substituição: pergunta se quer foto ou só marcar.
    await setState(msg.channel, msg.externalId, 'meal.action', {
      ...draft,
      pendingStatus: 'substituted',
    } as Record<string, unknown>);
    return [
      {
        text: 'Marquei como “comi outra coisa”. Quer anexar uma foto pra estimar macros, ou só registrar assim?',
        parseMode: 'plain',
        buttons: [
          { label: '📸 Mandar foto', data: 'meal:a:f' },
          { label: 'Só registrar', data: 'meal:a:u2' },
          { label: 'Cancelar', data: '/cancelar' },
        ],
      },
    ];
  }
  if (code === 'u2') return saveTap(ctx, msg, { ...draft, pendingStatus: 'substituted' }, 'substituted');
  if (code === 'k') return saveTap(ctx, msg, draft, 'skipped');
  return [
    {
      text: 'Não entendi essa opção. Escolhe um botão.',
      parseMode: 'plain',
      buttons: actionButtons(),
    },
  ];
}

async function handleQuickReminder(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
): Promise<OutboundMessage[]> {
  // meal:q:<p|k|u|f>:<slotKey>
  const rest = input.slice('meal:q:'.length);
  const sep = rest.indexOf(':');
  if (sep < 0) return startMealLog(ctx, msg);
  const code = rest.slice(0, sep);
  const slotKey = rest.slice(sep + 1);
  const plan = await getActivePlan(ctx.student.id, 'diet');
  const meals = plan ? ensureMealSlotKeys(dietMeals(plan.content)) : [];
  const meal = meals.find((m) => m.slot_key === slotKey);
  const draft: MealDraft = {
    planId: plan?.id ?? null,
    slotKey,
    mealName: meal?.name ?? slotKey,
    referenceDate: todayInTimezone(ctx.student.timezone),
  };
  if (code === 'p') return saveTap(ctx, msg, draft, 'as_planned');
  if (code === 'k') return saveTap(ctx, msg, draft, 'skipped');
  if (code === 'u') return handleAction(ctx, msg, draft, 'meal:a:u');
  if (code === 'f') return askForPhoto(ctx, msg, draft, 'as_planned');
  return promptAction(ctx, msg, draft);
}

async function finishMealPhoto(
  ctx: StudentContext,
  msg: InboundMessage,
  draft: MealDraft,
): Promise<OutboundMessage[]> {
  const media = msg.media!;
  await clearState(msg.channel, msg.externalId);

  const { path, hash } = await storeProgressPhoto(ctx.student.id, msg.channel, media.providerId);
  await sendProcessingStatus(msg.channel, msg.externalId, '🔎 Analisando sua refeição...');

  let result;
  try {
    result = await analyzeMealPhoto({
      student: ctx.student,
      anamnesis: await getLatestAnamnesis(ctx.student.id),
      storagePath: path,
      mediaHash: hash,
      operationId: `${msg.channel}:${msg.externalId}:${msg.providerMessageId ?? 'meal'}`,
    });
  } catch (err) {
    if (err instanceof BillingProviderDeniedError) {
      return [
        {
          text: 'Você já usou suas 3 análises de refeição de hoje. O limite renova amanhã. Ainda pode marcar a refeição sem foto em /refeicao.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{ text: err.message, parseMode: 'plain' }];
    }
    throw err;
  }

  const referenceDate = draft.referenceDate ?? todayInTimezone(ctx.student.timezone);
  const status: MealLogStatus = draft.pendingStatus ?? 'as_planned';
  if (draft.slotKey && draft.mealName) {
    const log = await upsertMealLog({
      studentId: ctx.student.id,
      planId: draft.planId ?? null,
      slotKey: draft.slotKey,
      mealName: draft.mealName,
      referenceDate,
      status,
      mealPhotoId: result.mealPhotoId ?? null,
    });
    if (result.mealPhotoId) {
      await linkMealPhotoToLog(log.id, result.mealPhotoId);
    }
  }

  const a = result.analysis;
  const lines = ['🍽️ *Estimativa da refeição*', ''];
  if (draft.mealName) lines.push(`Registro: *${draft.mealName}* (${statusLabel(status)})`, '');

  if (a.detectedItems.length) {
    lines.push(...a.detectedItems.map((item) => `• ${item.name} — ${item.estimatedPortion}`));
    lines.push('');
  }

  lines.push(`Calorias: ${a.estimatedCalories.lo}–${a.estimatedCalories.hi} kcal`);
  lines.push(
    `Proteína: ${a.estimatedProteinG.lo}–${a.estimatedProteinG.hi} g | ` +
    `Carbo: ${a.estimatedCarbsG.lo}–${a.estimatedCarbsG.hi} g | ` +
    `Gordura: ${a.estimatedFatG.lo}–${a.estimatedFatG.hi} g`,
  );

  if (a.summary) lines.push('', a.summary);

  if (a.needsClarification) {
    lines.push(
      '',
      '⚠️ Não consegui estimar bem esta refeição. Manda uma foto mais clara, ou descreve os alimentos em texto.',
    );
  }
  if (a.uncertaintyReasons.length) {
    lines.push('', 'Margem mais larga porque: ' + a.uncertaintyReasons.join('; ') + '.');
  }
  if (result.warnings.length) {
    lines.push('', '⚠️ ' + result.warnings.join('; ') + '.');
  }

  lines.push('', AI_DISCLAIMER_SHORT);

  return [{ text: lines.join('\n'), parseMode: 'markdown' }, mainMenu(ctx)];
}
