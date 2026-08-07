import { config, features } from '../config.js';
import { logger } from '../lib/logger.js';
import { fetchIpv4WithRetry } from '../lib/http.js';
import type { ChannelAdapter, InboundMessage, OutboundMessage, ReplyButton } from './types.js';
import { createMessageQueueInfrastructure, type MessageQueueInfrastructure } from '../jobs/queue.js';
import { clearLastMenuMessageId, getLastMenuMessageId, setLastMenuMessageId } from '../repos/conversation.js';

/**
 * Adapter do Telegram (Bot API via webhook).
 *
 * Falamos HTTP direto com api.telegram.org: o que precisamos é enviar mensagem,
 * enviar teclado inline e responder callback. Uma biblioteca de framework
 * traria um ciclo de vida próprio que brigaria com o Fastify.
 */

const API = config.TELEGRAM_API_BASE;

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; first_name?: string; last_name?: string; username?: string };
    chat: { id: number };
    text?: string;
    photo?: { file_id: string }[];
    voice?: { file_id: string; mime_type?: string; duration?: number };
    document?: { file_id: string; mime_type?: string; file_name?: string };
  };
  callback_query?: {
    id: string;
    from: { id: number; first_name?: string; last_name?: string };
    data?: string;
    message?: { message_id: number; chat: { id: number } };
  };
}

export class TelegramRateLimitError extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterSeconds: number, method: string) {
    super(`telegram ${method}: rate limited`);
    this.name = 'TelegramRateLimitError';
    this.retryAfterMs = Math.max(1_000, retryAfterSeconds * 1_000);
  }
}

async function callApi<T>(method: string, body: unknown): Promise<T> {
  const response = await fetchIpv4WithRetry(`${API}/bot${config.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const json = (await response.json()) as { ok: boolean; result?: T; description?: string };
  if (!json.ok) {
    if (response.status === 429) {
      const retryAfter = (json as { parameters?: { retry_after?: number } }).parameters?.retry_after;
      const headerRetryAfter = Number(response.headers.get('retry-after') ?? 0);
      throw new TelegramRateLimitError(retryAfter ?? (headerRetryAfter > 0 ? headerRetryAfter : 1), method);
    }
    throw new Error(`telegram ${method}: ${json.description ?? response.status}`);
  }
  return json.result as T;
}

/**
 * Bot API exige multipart/form-data para subir arquivo. Montamos o corpo à
 * mão para não trazer uma dependência de multipart só para isto.
 */
async function callUpload<T>(method: string, fields: Record<string, string>, file: { filename: string; content: Buffer; mimeType: string }): Promise<T> {
  const boundary = `fitapp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const chunks: Buffer[] = [];

  for (const [key, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  }

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="${file.filename.replace(/["\\]/g, '_')}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
    ),
    file.content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );

  const response = await fetchIpv4WithRetry(`${API}/bot${config.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: Buffer.concat(chunks),
  });

  const json = (await response.json()) as { ok: boolean; result?: T; description?: string };
  if (!json.ok) {
    if (response.status === 429) {
      const retryAfter = (json as { parameters?: { retry_after?: number } }).parameters?.retry_after;
      const headerRetryAfter = Number(response.headers.get('retry-after') ?? 0);
      throw new TelegramRateLimitError(retryAfter ?? (headerRetryAfter > 0 ? headerRetryAfter : 1), method);
    }
    throw new Error(`telegram ${method}: ${json.description ?? response.status}`);
  }
  return json.result as T;
}

/** Telegram aceita no máximo 8 botões por linha; 2 por linha lê melhor no celular. */
function toInlineKeyboard(buttons: ReplyButton[]) {
  const rows: { text: string; callback_data: string }[][] = [];
  const perRow = buttons.length <= 3 ? 1 : 2;

  for (let i = 0; i < buttons.length; i += perRow) {
    rows.push(
      buttons.slice(i, i + perRow).map((b) => ({
        text: b.label,
        // callback_data tem teto de 64 bytes na Bot API.
        callback_data: b.data.slice(0, 64),
      })),
    );
  }
  return { inline_keyboard: rows };
}

/**
 * Converte nosso markdown leve para o dialeto do Telegram.
 *
 * Usamos o Markdown *legado* de propósito: MarkdownV2 exige escapar 18
 * caracteres, e um traço num nome de alimento ("pão low-carb") derruba a
 * mensagem inteira. O legado aceita *negrito* e _itálico_, que é tudo que
 * a gente usa.
 */
function toTelegramText(msg: OutboundMessage): { text: string; parse_mode?: string } {
  if (msg.parseMode === 'markdown') {
    return { text: msg.text, parse_mode: 'Markdown' };
  }
  return { text: msg.text };
}

let messageQueues: MessageQueueInfrastructure | null = null;

function getMessageQueues(): MessageQueueInfrastructure {
  return messageQueues ??= createMessageQueueInfrastructure();
}

export async function closeTelegramMessageQueues(): Promise<void> {
  if (!messageQueues) return;
  await messageQueues.close();
  messageQueues = null;
}

/**
 * Mensagens com botões ficam clicáveis indefinidamente. Ao mandar qualquer
 * mensagem nova para o chat, remove o teclado inline da última mensagem com
 * botões (o menu antigo): o toque nela deixa de fazer qualquer coisa.
 * No-op quando não há o que limpar, e qualquer falha aqui não pode quebrar o
 * envio em andamento.
 */
async function dismissStaleMenu(externalId: string): Promise<void> {
  try {
    const messageId = await getLastMenuMessageId('telegram', externalId);
    if (!messageId) return;
    await callApi('editMessageReplyMarkup', {
      chat_id: externalId,
      message_id: Number(messageId),
      reply_markup: { inline_keyboard: [] },
    });
    await clearLastMenuMessageId('telegram', externalId);
  } catch (err) {
    logger.debug({ err }, 'não consegui remover botões do menu antigo (ignorado)');
  }
}

/** Guarda o message_id da última mensagem com botões, para limpar depois. */
async function rememberMenuMessage(externalId: string, messageId: string | undefined): Promise<void> {
  if (!messageId) return;
  try {
    await setLastMenuMessageId('telegram', externalId, messageId);
  } catch (err) {
    logger.debug({ err }, 'não consegui gravar id do menu (ignorado)');
  }
}

/** Direct provider call used exclusively by the outbound worker. */
export async function sendTelegramDirect(externalId: string, message: OutboundMessage): Promise<{ providerMessageId?: string }> {
    await dismissStaleMenu(externalId);

    if (message.document) {
      const result = await callUpload<{ message_id: number }>('sendDocument', {
        chat_id: externalId,
      }, message.document);
      return { providerMessageId: String(result.message_id) };
    }

    if (message.images?.length) {
      // sendPhoto aceita URL no campo `photo`; cada imagem vira uma mensagem.
      for (const image of message.images) {
        await callApi('sendPhoto', { chat_id: externalId, photo: image.url });
      }
      if (!message.text) return {};
    }

    const { text, parse_mode } = toTelegramText(message);
    const payload: Record<string, unknown> = {
      chat_id: externalId,
      text,
      ...(parse_mode ? { parse_mode } : {}),
      ...(message.buttons?.length ? { reply_markup: toInlineKeyboard(message.buttons) } : {}),
    };

    try {
      const result = await callApi<{ message_id: number }>('sendMessage', payload);
      await rememberMenuMessage(externalId, message.buttons?.length ? String(result.message_id) : undefined);
      return { providerMessageId: String(result.message_id) };
    } catch (err) {
      // Markdown malformado é a causa mais comum de 400 aqui. Reenviar como
      // texto puro entrega a informação, mesmo que sem formatação.
      if (parse_mode && String(err).includes("can't parse entities")) {
        logger.warn({ err }, 'markdown inválido; reenviando como texto puro');
        const result = await callApi<{ message_id: number }>('sendMessage', {
          ...payload,
          text: message.text,
          parse_mode: undefined,
        });
        await rememberMenuMessage(externalId, message.buttons?.length ? String(result.message_id) : undefined);
        return { providerMessageId: String(result.message_id) };
      }
      throw err;
    }
}

export const telegramAdapter: ChannelAdapter = {
  kind: 'telegram',

  async send(externalId, message) {
    if (features.queue) {
      const result = await getMessageQueues().enqueueOutboundTelegram(externalId, message);
      if (!result.queued) throw new Error('telegram outbound queue unavailable');
      // The provider id is assigned by the worker, which also persists the
      // outbound message after a successful delivery.
      return {};
    }
    return sendTelegramDirect(externalId, message);
  },

  /** Telegram não tem janela de atendimento; sempre podemos escrever. */
  async canSendFreeform() {
    return true;
  },

  /** Indicador "digitando…" antes de uma operação lenta. Best-effort. */
  async sendChatAction(externalId, action) {
    try {
      await callApi('sendChatAction', { chat_id: externalId, action });
    } catch (err) {
      logger.debug({ err }, 'sendChatAction falhou (ignorado)');
    }
  },

  /** Substitui o texto de uma mensagem já enviada. Best-effort. */
  async editMessageText(externalId, messageId, text, parseMode) {
    try {
      await callApi('editMessageText', {
        chat_id: externalId,
        message_id: Number(messageId),
        text,
        ...(parseMode === 'markdown' ? { parse_mode: 'Markdown' } : {}),
      });
    } catch (err) {
      logger.debug({ err }, 'editMessageText falhou (ignorado)');
    }
  },

  /** Remove (ou troca) o teclado inline de uma mensagem já enviada. Best-effort. */
  async editMessageReplyMarkup(externalId, messageId, buttons) {
    try {
      await callApi('editMessageReplyMarkup', {
        chat_id: externalId,
        message_id: Number(messageId),
        reply_markup: buttons ? toInlineKeyboard(buttons) : { inline_keyboard: [] },
      });
    } catch (err) {
      logger.debug({ err }, 'editMessageReplyMarkup falhou (ignorado)');
    }
  },
};

/** Traduz um update do Telegram para o formato interno. `null` = ignorar. */
export function parseTelegramUpdate(update: TelegramUpdate): InboundMessage | null {
  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = cb.message?.chat.id ?? cb.from.id;
    return {
      channel: 'telegram',
      externalId: String(chatId),
      displayName: [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ') || undefined,
      text: '',
      callbackData: cb.data,
      providerMessageId: cb.message ? String(cb.message.message_id) : undefined,
      receivedAt: new Date(),
      raw: update,
    };
  }

  const message = update.message;
  if (!message) return null;

  const displayName =
    [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ') || undefined;

  const media = message.photo?.length
    ? { kind: 'image' as const, providerId: message.photo[message.photo.length - 1]!.file_id }
    : message.voice
      ? {
          kind: 'audio' as const,
          providerId: message.voice.file_id,
          mimeType: message.voice.mime_type,
          durationSeconds: message.voice.duration,
        }
      : message.document
        ? {
            kind: 'document' as const,
            providerId: message.document.file_id,
            mimeType: message.document.mime_type,
          }
        : undefined;

  if (!message.text && !media) return null;

  return {
    channel: 'telegram',
    externalId: String(message.chat.id),
    displayName,
    text: message.text ?? '',
    media,
    providerMessageId: String(message.message_id),
    receivedAt: new Date(),
    raw: update,
  };
}

/** Tira o "relógio girando" do botão. Falha aqui não pode derrubar o fluxo. */
export async function answerCallbackQuery(callbackQueryId: string): Promise<void> {
  try {
    await callApi('answerCallbackQuery', { callback_query_id: callbackQueryId });
  } catch (err) {
    logger.debug({ err }, 'answerCallbackQuery falhou (ignorado)');
  }
}

export function extractCallbackQueryId(update: TelegramUpdate): string | undefined {
  return update.callback_query?.id;
}

/** Registra o webhook na Telegram. Idempotente — roda a cada boot. */
export async function registerTelegramWebhook(): Promise<void> {
  const url = `${config.PUBLIC_URL.replace(/\/$/, '')}/webhooks/telegram`;
  await callApi('setWebhook', {
    url,
    secret_token: config.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: false,
  });
  logger.info({ url }, 'webhook do Telegram registrado');
}

/** Lista curta no menu `/` do app Telegram (máx. prático ~12). */
const TELEGRAM_BOT_COMMANDS: { command: string; description: string }[] = [
  { command: 'menu', description: 'Menu por categorias' },
  { command: 'checkin', description: 'Check-in do dia' },
  { command: 'peso', description: 'Registrar peso' },
  { command: 'agua', description: 'Registrar água' },
  { command: 'treinando', description: 'Registrar séries do treino' },
  { command: 'refeicao', description: 'Registrar refeição' },
  { command: 'dieta', description: 'Ver dieta' },
  { command: 'treino', description: 'Ver treino' },
  { command: 'progresso', description: 'Resumo de progresso' },
  { command: 'coach', description: 'Coach: revisar ou ajustar plano' },
  { command: 'perfil', description: 'Seus dados' },
  { command: 'ajuda', description: 'Lista de comandos' },
];

/** Atualiza o menu de comandos `/` no Telegram. Idempotente. */
export async function registerTelegramCommands(): Promise<void> {
  await callApi('setMyCommands', { commands: TELEGRAM_BOT_COMMANDS });
  logger.info({ count: TELEGRAM_BOT_COMMANDS.length }, 'comandos do Telegram registrados');
}

export type { TelegramUpdate };
