import crypto from 'node:crypto';
import { config } from '../config.js';
import { db } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import type { ChannelAdapter, InboundMessage, OutboundMessage, ReplyButton } from './types.js';

/**
 * Adapter do WhatsApp — Cloud API oficial da Meta.
 *
 * Diferenças que moldam este arquivo:
 *   - Janela de 24h: fora dela só template aprovado. Free-form é bloqueado.
 *   - Botões: no máximo 3 (reply buttons) ou 10 (lista). Acima disso, o
 *     fallback é uma lista numerada em texto.
 *   - Formatação: *negrito* e _itálico_, sem cabeçalho de parse mode.
 */

const GRAPH_VERSION = 'v21.0';
const WINDOW_MS = 24 * 60 * 60 * 1000;

interface WhatsAppWebhookBody {
  object?: string;
  entry?: {
    id: string;
    changes?: {
      field: string;
      value?: {
        messaging_product?: string;
        metadata?: { phone_number_id: string };
        contacts?: { profile?: { name?: string }; wa_id: string }[];
        messages?: {
          from: string;
          id: string;
          timestamp: string;
          type: string;
          text?: { body: string };
          image?: { id: string; mime_type?: string };
          audio?: { id: string; mime_type?: string };
          document?: { id: string; mime_type?: string };
          interactive?: {
            type: string;
            button_reply?: { id: string; title: string };
            list_reply?: { id: string; title: string };
          };
        }[];
        statuses?: { id: string; status: string }[];
      };
    }[];
  }[];
}

async function callGraph<T>(body: unknown): Promise<T> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...(body as object) }),
  });

  const json = (await response.json()) as { error?: { message: string }; messages?: { id: string }[] };
  if (!response.ok || json.error) {
    throw new Error(`whatsapp: ${json.error?.message ?? response.status}`);
  }
  return json as T;
}

/**
 * Converte nossos botões para o formato da Meta.
 *
 * Até 3 → reply buttons. Até 10 → lista. Acima disso não existe formato
 * nativo, então numeramos no corpo do texto e aceitamos o número como
 * resposta — o roteador já trata entrada digitada.
 */
function buildInteractive(text: string, buttons: ReplyButton[]) {
  if (buttons.length <= 3) {
    return {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: text.slice(0, 1024) },
        action: {
          buttons: buttons.map((b) => ({
            type: 'reply',
            // A Meta trunca em 20 caracteres e rejeita id acima de 256.
            reply: { id: b.data.slice(0, 256), title: b.label.slice(0, 20) },
          })),
        },
      },
    };
  }

  if (buttons.length <= 10) {
    return {
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: text.slice(0, 1024) },
        action: {
          button: 'Ver opções',
          sections: [
            {
              title: 'Opções',
              rows: buttons.map((b) => ({
                id: b.data.slice(0, 200),
                title: b.label.slice(0, 24),
              })),
            },
          ],
        },
      },
    };
  }

  return null;
}

export const whatsappAdapter: ChannelAdapter = {
  kind: 'whatsapp',

  async send(externalId, message) {
    const canFreeform = await this.canSendFreeform(externalId);
    if (!canFreeform) {
      // Fora da janela de 24h a Meta rejeita free-form. Registramos e
      // desistimos em vez de queimar a tentativa: reengajar é trabalho de
      // template aprovado, disparado pelo agendador.
      logger.warn({ externalId }, 'fora da janela de 24h; mensagem não enviada');
      return {};
    }

    const interactive = message.buttons?.length
      ? buildInteractive(message.text, message.buttons)
      : null;

    const payload = interactive
      ? { to: externalId, ...interactive }
      : {
          to: externalId,
          type: 'text',
          text: {
            body: message.buttons?.length
              ? `${message.text}\n\n${message.buttons
                  .map((b, i) => `${i + 1}. ${b.label}`)
                  .join('\n')}`
              : message.text,
            preview_url: false,
          },
        };

    const result = await callGraph<{ messages?: { id: string }[] }>(payload);
    return { providerMessageId: result.messages?.[0]?.id };
  },

  async canSendFreeform(externalId) {
    const { data } = await db
      .from('student_channels')
      .select('last_inbound_at')
      .eq('kind', 'whatsapp')
      .eq('external_id', externalId)
      .maybeSingle();

    const last = (data as { last_inbound_at: string | null } | null)?.last_inbound_at;
    if (!last) return false;
    return Date.now() - new Date(last).getTime() < WINDOW_MS;
  },
};

/**
 * Valida X-Hub-Signature-256.
 *
 * Sem isto, qualquer um que descubra a URL injeta mensagens em nome de
 * qualquer telefone. `timingSafeEqual` porque comparação de string vaza o
 * prefixo correto por tempo de resposta.
 */
export function verifyWhatsAppSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  if (!config.WHATSAPP_APP_SECRET) {
    logger.warn('WHATSAPP_APP_SECRET não configurado; assinatura não verificada');
    return true;
  }
  if (!signatureHeader?.startsWith('sha256=')) return false;

  const expected = crypto
    .createHmac('sha256', config.WHATSAPP_APP_SECRET)
    .update(rawBody)
    .digest('hex');
  const received = signatureHeader.slice('sha256='.length);

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Um webhook da Meta pode carregar várias mensagens de contatos diferentes. */
export function parseWhatsAppWebhook(body: WhatsAppWebhookBody): InboundMessage[] {
  const out: InboundMessage[] = [];

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value?.messages) continue;

      const nameByWaId = new Map(
        (value.contacts ?? []).map((c) => [c.wa_id, c.profile?.name]),
      );

      for (const m of value.messages) {
        const interactiveId =
          m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id;

        const media =
          m.image
            ? { kind: 'image' as const, providerId: m.image.id, mimeType: m.image.mime_type }
            : m.audio
              ? { kind: 'audio' as const, providerId: m.audio.id, mimeType: m.audio.mime_type }
              : m.document
                ? { kind: 'document' as const, providerId: m.document.id, mimeType: m.document.mime_type }
                : undefined;

        if (!m.text?.body && !interactiveId && !media) continue;

        out.push({
          channel: 'whatsapp',
          externalId: m.from,
          displayName: nameByWaId.get(m.from) ?? undefined,
          text: m.text?.body ?? '',
          callbackData: interactiveId,
          media,
          providerMessageId: m.id,
          receivedAt: new Date(Number(m.timestamp) * 1000),
          raw: m,
        });
      }
    }
  }

  return out;
}

/** Handshake de verificação do webhook (GET com hub.challenge). */
export function verifyWhatsAppChallenge(query: Record<string, unknown>): string | null {
  const mode = query['hub.mode'];
  const token = query['hub.verify_token'];
  const challenge = query['hub.challenge'];

  if (mode === 'subscribe' && token === config.WHATSAPP_VERIFY_TOKEN) {
    return String(challenge);
  }
  return null;
}

export type { WhatsAppWebhookBody };
