import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import type { StudentContext } from '../repos/students.js';
import { getLatestAnamnesis } from '../repos/students.js';
import { canUseAi } from '../billing/plans.js';
import { answerMacroQuestion } from '../ai/macro-advisor.js';
import { AiUnavailableError } from '../ai/client.js';
import { DomainError, toUserMessage } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { sendProcessingStatus } from './processing-status.js';

/** Mensagem curta demais não vale uma chamada de IA — filtra ruído (toque acidental, "oi", etc). */
const MIN_QUESTION_LENGTH = 10;

/**
 * Só tenta o consultor de macros quando faz sentido gastar uma chamada de IA:
 * plano Plus e mensagem longa o suficiente para ser uma pergunta de verdade.
 * Barato de checar antes de qualquer coisa cara (repos/students, IA).
 */
export async function isLikelyMacroQuestion(ctx: StudentContext, input: string): Promise<boolean> {
  if (input.length < MIN_QUESTION_LENGTH || input.startsWith('/')) return false;
  return canUseAi(ctx.student);
}

export async function handleMacroQuestion(
  ctx: StudentContext,
  msg: InboundMessage,
  question: string,
  operationId?: string,
): Promise<OutboundMessage[]> {
  try {
    const anamnesis = await getLatestAnamnesis(ctx.student.id);
    await sendProcessingStatus(msg.channel, msg.externalId, '🤔 Pensando na resposta...');
    const { answer } = await answerMacroQuestion({ student: ctx.student, anamnesis, question, operationId });
    return [{ text: answer, parseMode: 'plain' }];
  } catch (err) {
    if (err instanceof DomainError || err instanceof AiUnavailableError) {
      return [{ text: toUserMessage(err), parseMode: 'plain' }];
    }
    logger.error({ err, studentId: ctx.student.id }, 'falha no consultor de macros');
    return [{
      text: 'Não entendi. Toca num dos botões ou manda /menu para ver o que dá para fazer.',
      parseMode: 'plain',
    }];
  }
}
