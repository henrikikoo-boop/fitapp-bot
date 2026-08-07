import { features } from '../config.js';
import { AI_DISCLAIMER, AI_DISCLAIMER_SHORT, evaluateAiEligibility } from '../domain/guardrails.js';
import { formatDietPlan, formatWorkoutPlan } from '../domain/format.js';
import { DomainError, ForbiddenError } from '../lib/errors.js';
import { db, unwrap } from '../lib/db.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, setState } from '../repos/conversation.js';
import { activatePlan, getActivePlan } from '../repos/plans.js';
import { getLatestAnamnesis, type StudentContext } from '../repos/students.js';
import { listCheckins, listMeasurements } from '../repos/tracking.js';
import { generateDietPlan, generateWorkoutPlan } from '../ai/generate.js';
import { generateSecondOpinion } from '../ai/opinion.js';
import { buildAdaptationContext } from '../ai/adaptation.js';
import { AiUnavailableError } from '../ai/client.js';
import { BillingProviderDeniedError } from '../billing/ai-gate.js';
import { canUseAi } from '../billing/plans.js';
import { mainMenu } from './menu.js';
import { sendProcessingStatus } from './processing-status.js';

// -----------------------------------------------------------------------------
// Coach unificado: Revisar (ex–segunda opinião) | Propor ajuste (ex–Coach IA)
// -----------------------------------------------------------------------------

export type CoachMode = 'review' | 'adapt';

function coachGateMessage(kind: 'review' | 'adapt' | 'hub'): string {
  if (kind === 'review') {
    return 'A revisão de plano faz parte do plano Assistente com IA. Manda /planos para ver como ativar.';
  }
  if (kind === 'adapt') {
    return 'O Coach faz parte do plano Assistente com IA. Manda /planos para ver como ativar.';
  }
  return 'O Coach faz parte do plano Assistente com IA. Manda /planos para ver como ativar.';
}

function kindPromptForMode(mode: CoachMode): OutboundMessage {
  if (mode === 'review') {
    return {
      text:
        '🔍 *Revisar plano*\n\n' +
        'Uma leitura crítica do plano atual (anamnese + check-ins). *Não altera* seu plano. Até 2 revisões/mês no Full.\n\nQual plano?',
      parseMode: 'markdown',
      buttons: [
        { label: '🥗 Dieta', data: 'coach:kind:diet' },
        { label: '🏋️ Treino', data: 'coach:kind:workout' },
        { label: '⬅️ Voltar', data: 'menu:coach' },
      ],
    };
  }
  return {
    text:
      '🔄 *Propor ajuste*\n\n' +
      'Gero uma *nova proposta* com base nos seus registros. Nada muda até você aprovar.\n\nQual plano?',
    parseMode: 'markdown',
    buttons: [
      { label: '🥗 Dieta', data: 'coach:kind:diet' },
      { label: '🏋️ Treino', data: 'coach:kind:workout' },
      { label: '⬅️ Voltar', data: 'menu:coach' },
    ],
  };
}

/** Entrada única do Coach. `preferredMode` pula a escolha (aliases /segundaopiniao e /ajustar). */
export async function startCoach(
  ctx: StudentContext,
  msg: InboundMessage,
  preferredMode?: CoachMode,
): Promise<OutboundMessage[]> {
  if (!(await canUseAi(ctx.student))) {
    throw new ForbiddenError(coachGateMessage(preferredMode ?? 'hub'));
  }
  if (!features.ai) {
    throw new DomainError('O Coach está temporariamente indisponível.');
  }

  if (preferredMode) {
    await setState(msg.channel, msg.externalId, 'coach.kind', { mode: preferredMode });
    return [kindPromptForMode(preferredMode)];
  }

  await setState(msg.channel, msg.externalId, 'coach.mode', {});
  return [
    {
      text:
        '🧠 *Coach*\n\n' +
        '• *Revisar* — opinião sobre o plano atual (não muda nada)\n' +
        '• *Propor ajuste* — gera nova dieta/treino para você aprovar',
      parseMode: 'markdown',
      buttons: [
        { label: '🔍 Revisar plano', data: 'coach:mode:review' },
        { label: '🔄 Propor ajuste', data: 'coach:mode:adapt' },
        { label: '⬅️ Voltar', data: 'menu:cat:plan' },
      ],
    },
  ];
}

export async function continueCoach(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  if (stepKey === 'mode') {
    const mode: CoachMode | null =
      input === 'coach:mode:review' ? 'review' : input === 'coach:mode:adapt' ? 'adapt' : null;
    if (!mode) {
      await clearState(msg.channel, msg.externalId);
      return startCoach(ctx, msg);
    }
    await setState(msg.channel, msg.externalId, 'coach.kind', { mode });
    return [kindPromptForMode(mode)];
  }

  if (stepKey === 'kind') {
    const mode: CoachMode = draft.mode === 'adapt' ? 'adapt' : 'review';
    const kind =
      input === 'coach:kind:workout' || input === 'opinion:workout' || input === 'adapt:workout'
        ? 'workout'
        : input === 'coach:kind:diet' || input === 'opinion:diet' || input === 'adapt:diet'
          ? 'diet'
          : null;
    if (!kind) return [kindPromptForMode(mode)];

    if (mode === 'review') {
      return continueSecondOpinion(
        ctx,
        msg,
        kind === 'diet' ? 'opinion:diet' : 'opinion:workout',
        'kind',
        {},
      );
    }
    return continueAdjustment(
      ctx,
      msg,
      kind === 'diet' ? 'adapt:diet' : 'adapt:workout',
      'kind',
      {},
    );
  }

  await clearState(msg.channel, msg.externalId);
  return [mainMenu(ctx)];
}

/** Alias: abre Coach já em modo revisar. */
export async function startSecondOpinion(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  return startCoach(ctx, msg, 'review');
}

// -----------------------------------------------------------------------------
// Segunda opinião de IA (implementação — chamada pelo Coach modo revisar)
// -----------------------------------------------------------------------------

function overallLabel(overall: 'on_track' | 'needs_tweaks' | 'concerning'): string {
  return {
    on_track: '🟢 Plano alinhado com o seu contexto atual.',
    needs_tweaks: '🟡 Plano ok, mas merece pequenos ajustes.',
    concerning: '🔴 Plano merece revisão de um profissional antes de você seguir.',
  }[overall];
}

export async function continueSecondOpinion(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  _draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  if (stepKey !== 'kind') {
    await clearState(msg.channel, msg.externalId);
    return [mainMenu(ctx)];
  }

  const kind = input === 'opinion:workout' ? 'workout' : input === 'opinion:diet' ? 'diet' : null;
  if (!kind) {
    return [kindPromptForMode('review')];
  }
  await clearState(msg.channel, msg.externalId);

  const plan = await getActivePlan(ctx.student.id, kind);
  if (!plan) {
    return [
      {
        text:
          kind === 'diet'
            ? 'Você ainda não tem uma dieta ativa para revisar. Gera uma com /dieta primeiro.'
            : 'Você ainda não tem um treino ativo para revisar. Gera um com /treino primeiro.',
        parseMode: 'plain',
      },
    ];
  }

  await sendProcessingStatus(msg.channel, msg.externalId, '🧠 Revisando seu plano...');

  let result;
  try {
    result = await generateSecondOpinion({
      student: ctx.student,
      anamnesis: await getLatestAnamnesis(ctx.student.id),
      plan,
      kind,
      recentCheckins: await listCheckins(ctx.student.id, 14),
      operationId: `${msg.channel}:${msg.externalId}:${msg.providerMessageId ?? 'opinion'}`,
    });
  } catch (err) {
    if (err instanceof BillingProviderDeniedError) {
      return [
        {
          text: 'Sua cota de revisões deste mês acabou (2 por mês no plano Full). Ela renova no próximo ciclo.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{ text: err.message, parseMode: 'plain' }];
    }
    throw err;
  }

  const o = result.opinion;
  const lines = [
    `🔍 *Revisão — ${kind === 'diet' ? 'dieta' : 'treino'}*`,
    '',
    overallLabel(o.overall),
  ];
  if (o.strengths.length) {
    lines.push('', '✅ *O que está sólido:*', ...o.strengths.map((s) => `• ${s}`));
  }
  if (o.concerns.length) {
    lines.push('', '⚠️ *Pontos de atenção:*', ...o.concerns.map((s) => `• ${s}`));
  }
  if (o.suggestedAdjustments.length) {
    lines.push('', '💡 *Ajustes para conversar com um profissional:*', ...o.suggestedAdjustments.map((s) => `• ${s}`));
  }
  lines.push('', o.summary);
  if (result.warnings.length) {
    lines.push('', '⚠️ ' + result.warnings.join(' '));
  }
  lines.push('', AI_DISCLAIMER_SHORT);

  return [{ text: lines.join('\n'), parseMode: 'markdown' }, mainMenu(ctx)];
}

// -----------------------------------------------------------------------------
// Coach: ajuste adaptativo do plano (implementação — modo propor ajuste)
// -----------------------------------------------------------------------------

/** Alias: abre Coach já em modo propor ajuste. */
export async function startAdjustment(
  ctx: StudentContext,
  msg: InboundMessage,
): Promise<OutboundMessage[]> {
  return startCoach(ctx, msg, 'adapt');
}

export async function continueAdjustment(
  ctx: StudentContext,
  msg: InboundMessage,
  input: string,
  stepKey: string,
  _draft: Record<string, unknown>,
): Promise<OutboundMessage[]> {
  if (stepKey !== 'kind') {
    await clearState(msg.channel, msg.externalId);
    return [mainMenu(ctx)];
  }

  const kind = input === 'adapt:workout' ? 'workout' : input === 'adapt:diet' ? 'diet' : null;
  if (!kind) {
    return [
      {
        text: 'Escolhe uma das opções: dieta ou treino.',
        parseMode: 'plain',
        buttons: [
          { label: '🥗 Ajustar dieta', data: 'adapt:diet' },
          { label: '🏋️ Ajustar treino', data: 'adapt:workout' },
        ],
      },
    ];
  }
  await clearState(msg.channel, msg.externalId);

  const operationId = `${msg.channel}:${msg.externalId}:${msg.providerMessageId ?? 'adjust'}`;
  const anamnesis = await getLatestAnamnesis(ctx.student.id);
  const currentPlan = await getActivePlan(ctx.student.id, kind);
  const adaptationContext = buildAdaptationContext({
    student: ctx.student,
    anamnesis,
    kind,
    currentPlan,
    checkins: await listCheckins(ctx.student.id, 14),
    measurements: await listMeasurements(ctx.student.id, 2),
  });

  await sendProcessingStatus(msg.channel, msg.externalId, '🧠 Montando sua proposta...');

  let result;
  try {
    result =
      kind === 'diet'
        ? await generateDietPlan(ctx.student, anamnesis, { operationId, adaptationContext })
        : await generateWorkoutPlan(ctx.student, anamnesis, { operationId, adaptationContext });
  } catch (err) {
    if (err instanceof BillingProviderDeniedError) {
      return [
        {
          text: 'A cota de geração de planos do seu plano acabou neste ciclo. Ela renova no próximo — ou manda /planos para ver as opções.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{ text: err.message, parseMode: 'plain' }];
    }
    throw err;
  }

  const body = kind === 'diet' ? formatDietPlan(result.plan) : formatWorkoutPlan(result.plan);
  const header = currentPlan
    ? 'Ajustei a proposta com base no seu plano atual e nos últimos registros:'
    : 'Você não tinha plano ativo — montei um do zero com o seu contexto:';

  const messages: OutboundMessage[] = [
    {
      text: `🧠 *Coach* — ${header}\n\n${body}`,
      parseMode: 'markdown',
    },
  ];

  if (result.warnings.length) {
    messages.push({
      text:
        '⚠️ Revisei a proposta e encontrei pontos fora do esperado:\n' +
        result.warnings.map((w) => `• ${w}`).join('\n') +
        '\n\nRecomendo validar com um profissional antes de seguir.',
      parseMode: 'plain',
    });
  }

  messages.push({
    text: `${AI_DISCLAIMER}\n\nQuer adotar esta proposta como seu plano atual?`,
    parseMode: 'markdown',
    buttons: [
      { label: 'Li e aceito', data: `plan:accept:${result.plan.id}` },
      { label: 'Descartar', data: 'menu:main' },
    ],
  });

  return messages;
}

// -----------------------------------------------------------------------------
// Planos
// -----------------------------------------------------------------------------

export async function showPlan(
  ctx: StudentContext,
  kind: 'diet' | 'workout',
): Promise<OutboundMessage[]> {
  const plan = await getActivePlan(ctx.student.id, kind);
  const label = kind === 'diet' ? 'dieta' : 'treino';

  if (plan) {
    const body = kind === 'diet' ? formatDietPlan(plan) : formatWorkoutPlan(plan);
    const footer = plan.created_by === 'ai' ? `\n\n${AI_DISCLAIMER_SHORT}` : '';
    return [{ text: body + footer, parseMode: 'markdown' }];
  }

  if (ctx.student.profile === 'ai' && features.ai) {
    return [
      {
        text: `Você ainda não tem ${label} cadastrada. Quer que eu monte uma sugestão?`,
        parseMode: 'plain',
        buttons: [
          { label: `Sugerir ${label}`, data: kind === 'diet' ? 'ai:diet' : 'ai:workout' },
          { label: 'Agora não', data: 'menu:main' },
        ],
      },
    ];
  }

  return [
    {
      text: `Você ainda não tem ${label} cadastrada. Ative o assistente com IA para gerar uma, em /planos.`,
      parseMode: 'plain',
    },
  ];
}

export async function generateAiPlan(
  ctx: StudentContext,
  kind: 'diet' | 'workout',
  operationId?: string,
): Promise<OutboundMessage[]> {
  // Confere perfil *e* assinatura. Só o perfil deixaria uma janela entre o
  // cancelamento no Stripe e a chegada do webhook em que a IA seguiria ativa.
  if (!(await canUseAi(ctx.student))) {
    throw new ForbiddenError(
      'A geração com IA faz parte do plano Assistente com IA. Manda /planos para ver como ativar.',
    );
  }
  if (!features.ai) {
    throw new DomainError('A geração com IA está temporariamente indisponível.');
  }

  const anamnesis = await getLatestAnamnesis(ctx.student.id);
  const verdict = evaluateAiEligibility(ctx.student, anamnesis);
  if (!verdict.allowed) {
    return [{ text: verdict.message!, parseMode: 'plain' }];
  }

  await sendProcessingStatus(ctx.channel.kind, ctx.channel.external_id, '🧠 Montando sua proposta...');

  const result =
    kind === 'diet'
      ? await generateDietPlan(ctx.student, anamnesis, { operationId })
      : await generateWorkoutPlan(ctx.student, anamnesis, { operationId });

  const body =
    kind === 'diet' ? formatDietPlan(result.plan) : formatWorkoutPlan(result.plan);

  const messages: OutboundMessage[] = [{ text: body, parseMode: 'markdown' }];

  if (result.warnings.length) {
    messages.push({
      text:
        '⚠️ Revisei a sugestão e encontrei pontos fora do esperado:\n' +
        result.warnings.map((w) => `• ${w}`).join('\n') +
        '\n\nRecomendo fortemente validar com um profissional antes de seguir.',
      parseMode: 'plain',
    });
  }

  messages.push({
    text: `${AI_DISCLAIMER}\n\nQuer adotar esta sugestão como seu plano atual?`,
    parseMode: 'markdown',
    buttons: [
      { label: 'Li e aceito', data: `plan:accept:${result.plan.id}` },
      { label: 'Descartar', data: 'menu:main' },
    ],
  });

  return messages;
}

/**
 * Aceite explícito do aluno avulso.
 *
 * É este aceite que move o plano de 'pending_review' para 'active' e marca a
 * geração como 'auto_released' — o registro de que o disclaimer foi mostrado
 * e aceito antes de virar prescrição vigente.
 */
export async function acceptAiPlan(ctx: StudentContext, planId: string): Promise<OutboundMessage[]> {
  const plan = unwrap<{ id: string; student_id: string; ai_generation_id: string | null }>(
    await db.from('plans').select('id, student_id, ai_generation_id').eq('id', planId).single(),
  );
  if (plan.student_id !== ctx.student.id) {
    throw new ForbiddenError('Esse plano não é seu.');
  }

  await activatePlan(planId);
  if (plan.ai_generation_id) {
    // `reviewed_at`/`reviewed_by_coach_id` não existem mais no schema (Fase
    // 1/Sprint 2) — a liberação automática do aluno avulso só grava o status.
    await db
      .from('ai_generations')
      .update({ review_status: 'auto_released' })
      .eq('id', plan.ai_generation_id);
  }

  return [
    {
      text: '✅ Pronto, esse é seu plano atual. Consulta quando quiser com /dieta ou /treino.',
      parseMode: 'plain',
    },
    mainMenu(ctx),
  ];
}
