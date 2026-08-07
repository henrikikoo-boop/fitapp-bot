import { features } from '../config.js';
import { AI_DISCLAIMER_SHORT } from '../domain/guardrails.js';
import { DomainError, ForbiddenError } from '../lib/errors.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { clearState, setState } from '../repos/conversation.js';
import { getLatestAnamnesis, type StudentContext } from '../repos/students.js';
import { analyzeMealPhoto } from '../ai/meal.js';
import { AiUnavailableError } from '../ai/client.js';
import { BillingProviderDeniedError } from '../billing/ai-gate.js';
import { canLogMealPhoto } from '../billing/plans.js';
import { storeProgressPhoto } from '../repos/media.js';
import { mainMenu } from './menu.js';
import { sendProcessingStatus } from './processing-status.js';

export async function startMealPhoto(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
  if (!(await canLogMealPhoto(ctx.student))) {
    throw new ForbiddenError(
      'A análise de refeição por foto faz parte dos planos pagos. Manda /planos para ver como ativar.',
    );
  }
  if (!features.ai) {
    throw new DomainError('A análise por IA está temporariamente indisponível.');
  }

  await setState(msg.channel, msg.externalId, 'meal.photo', {});
  return [
    {
      text: '🍽️ *Refeição por foto*\n\nManda a foto do seu prato que eu estimo kcal e macros (em faixas). Até 3 fotos por dia no plano Full.',
      parseMode: 'markdown',
      buttons: [{ label: 'Cancelar', data: '/cancelar' }],
    },
  ];
}

export async function continueMealPhoto(ctx: StudentContext, msg: InboundMessage): Promise<OutboundMessage[]> {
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
          text: 'Você já usou suas 3 análises de refeição de hoje. O limite renova amanhã.',
          parseMode: 'plain',
        },
      ];
    }
    if (err instanceof AiUnavailableError) {
      return [{ text: err.message, parseMode: 'plain' }];
    }
    throw err;
  }

  const a = result.analysis;
  const lines = ['🍽️ *Estimativa da refeição*', ''];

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
