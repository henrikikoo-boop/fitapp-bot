import type { ChannelKind } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { telegramAdapter } from '../messaging/telegram.js';
import { whatsappAdapter } from '../messaging/whatsapp.js';

/**
 * Mensagem de status imediata antes de uma chamada de IA que demora segundos:
 * o aluno vê que o bot está trabalhando em vez de esperar em silêncio.
 * Best-effort — falha aqui nunca pode derrubar o fluxo (PLANO_MELHORIAS_UX_TRACKING.md, Etapa 1).
 */
export async function sendProcessingStatus(channel: ChannelKind, externalId: string, text: string): Promise<void> {
  const adapter = channel === 'telegram' ? telegramAdapter : whatsappAdapter;
  try {
    await adapter.sendChatAction?.(externalId, 'typing');
    await adapter.send(externalId, { text, parseMode: 'plain' });
  } catch (err) {
    logger.debug({ err }, 'status intermediário não enviado (ignorado)');
  }
}
