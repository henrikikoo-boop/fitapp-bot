import crypto from 'node:crypto';
import { config } from '../config.js';
import { db } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { fetchIpv4WithRetry } from '../lib/http.js';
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
  const response = await fetchIpv4WithRetry(url, {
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

/** Cloud API exige subir a mídia antes de enviar por id. Multipart montado à mão. */
async function uploadGraphMedia(document: { filename: string; content: Buffer; mimeType: string }): Promise<{ id: string }> {
  const boundary = `fitapp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const chunks: Buffer[] = [
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="messaging_product"\r\n\r\nwhatsapp\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="type"\r\n\r\n${document.mimeType}\r\n`),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${document.filename.replace(/["\\]/g, '_')}"\r\nContent-Type: ${document.mimeType}\r\n\r\n`,
    ),
    document.content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ];

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/media`;
  const response = await fetchIpv4WithRetry(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    },
    body: Buffer.concat(chunks),
  });

  const json = (await response.json()) as { error?: { message: string }; id?: string };
  if (!response.ok || json.error || !json.id) {
    throw new Error(`whatsapp upload: ${json.error?.message ?? response.status}`);
  }
  return { id: json.id };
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

const officialWhatsAppAdapter: ChannelAdapter = {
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

    if (message.document) {
      const media = await uploadGraphMedia(message.document);
      const result = await callGraph<{ messages?: { id: string }[] }>({
        to: externalId,
        type: 'document',
        document: { id: media.id, filename: message.document.filename },
      });
      return { providerMessageId: result.messages?.[0]?.id };
    }

    if (message.images?.length) {
      for (const image of message.images) {
        await callGraph<{ messages?: { id: string }[] }>({
          to: externalId,
          type: 'image',
          image: { link: image.url },
        });
      }
      if (!message.text) return {};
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

export interface EvolutionAdapterOptions {
  apiUrl?: string;
  apiKey?: string;
  instance?: string;
  fetcher?: (input: string | URL, init?: RequestInit) => Promise<Response>;
}

function evolutionSettings(options: EvolutionAdapterOptions) {
  return {
    apiUrl: options.apiUrl ?? config.EVOLUTION_API_URL,
    apiKey: options.apiKey ?? config.EVOLUTION_API_KEY,
    instance: options.instance ?? config.EVOLUTION_INSTANCE,
  };
}

/**
 * Cria o adapter isolando o transporte HTTP. A instância de produção usa
 * `fetchIpv4WithRetry`, enquanto os testes podem fornecer um mock sem tocar
 * na rede.
 */
export function createEvolutionAdapter(options: EvolutionAdapterOptions = {}): ChannelAdapter {
  const fetcher = options.fetcher ?? fetchIpv4WithRetry;

  return {
    kind: 'whatsapp',

async send(externalId, message) {
      const settings = evolutionSettings(options);
      if (!settings.apiUrl || !settings.apiKey || !settings.instance) {
        throw new Error('Evolution API não configurada.');
      }

      if (message.document) {
        const base64 = message.document.content.toString('base64');
        const url = `${settings.apiUrl.replace(/\/$/, '')}/message/sendMedia/${encodeURIComponent(settings.instance)}`;
        const response = await fetcher(url, {
          method: 'POST',
          headers: { apikey: settings.apiKey, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            number: externalId.replace(/@c\.us$/, ''),
            mediatype: 'document',
            media: base64,
            fileName: message.document.filename,
            delay: 0,
          }),
        });
        const docBody = await response.json().catch(() => ({})) as { key?: { id?: string }; message?: string };
        if (!response.ok) throw new Error(`evolution: ${docBody.message ?? response.status}`);
        return { providerMessageId: docBody.key?.id };
      }

      if (message.images?.length) {
        const url = `${settings.apiUrl.replace(/\/$/, '')}/message/sendMedia/${encodeURIComponent(settings.instance)}`;
        for (const image of message.images) {
          const response = await fetcher(url, {
            method: 'POST',
            headers: { apikey: settings.apiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              number: externalId.replace(/@c\.us$/, ''),
              mediatype: 'image',
              media: image.url,
              delay: 0,
            }),
          });
          const imgBody = await response.json().catch(() => ({})) as { key?: { id?: string }; message?: string };
          if (!response.ok) throw new Error(`evolution: ${imgBody.message ?? response.status}`);
        }
        if (!message.text) return {};
      }

      const url = `${settings.apiUrl.replace(/\/$/, '')}/message/sendText/${encodeURIComponent(settings.instance)}`;
      const text = message.buttons?.length
        ? `${message.text}\n\n${message.buttons.map((button, index) => `${index + 1}. ${button.label}`).join('\n')}`
        : message.text;
      const response = await fetcher(url, {
        method: 'POST',
        headers: { apikey: settings.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ number: externalId.replace(/@c\.us$/, ''), text, delay: 0 }),
      });
      const body = await response.json().catch(() => ({})) as { key?: { id?: string }; message?: string };
      if (!response.ok) throw new Error(`evolution: ${body.message ?? response.status}`);
      return { providerMessageId: body.key?.id };
    },

    async canSendFreeform() {
      const settings = evolutionSettings(options);
      return Boolean(settings.apiUrl && settings.apiKey && settings.instance);
    },
  };
}

const evolutionAdapter = createEvolutionAdapter();
const evolutionEnabled = () => Boolean(config.EVOLUTION_API_URL && config.EVOLUTION_API_KEY && config.EVOLUTION_INSTANCE);

/** Mantém a Cloud API oficial como primeira opção e usa Evolution apenas como
 * fallback explícito para indisponibilidade, janela expirada ou provider não configurado. */
export const whatsappAdapter: ChannelAdapter = {
  kind: 'whatsapp',

  async send(externalId, message) {
    const provider = config.WHATSAPP_PROVIDER;
    const officialConfigured = Boolean(config.WHATSAPP_PHONE_NUMBER_ID && config.WHATSAPP_ACCESS_TOKEN && config.WHATSAPP_VERIFY_TOKEN);
    if (provider === 'evolution') {
      if (!evolutionEnabled()) throw new Error('Evolution API não configurada.');
      return evolutionAdapter.send(externalId, message);
    }
    if (provider === 'official') return officialWhatsAppAdapter.send(externalId, message);

    if (!officialConfigured && evolutionEnabled()) return evolutionAdapter.send(externalId, message);
    if (officialConfigured && await officialWhatsAppAdapter.canSendFreeform(externalId)) {
      try { return await officialWhatsAppAdapter.send(externalId, message); }
      catch (err) {
        // Fallback para Evolution troca de identidade/número de origem em
        // tempo real — só acontece com WHATSAPP_FALLBACK_ALLOWED=true
        // explícito. Sem a flag, propaga o erro e deixa a fila de saída
        // retentar no mesmo provider (Fase 1, Sprint 8).
        if (!config.WHATSAPP_FALLBACK_ALLOWED || !evolutionEnabled()) throw err;
        logger.warn({ err }, 'Cloud API falhou; usando Evolution API como fallback (WHATSAPP_FALLBACK_ALLOWED=true)');
        return evolutionAdapter.send(externalId, message);
      }
    }
    if (config.WHATSAPP_FALLBACK_ALLOWED && evolutionEnabled()) return evolutionAdapter.send(externalId, message);
    return officialWhatsAppAdapter.send(externalId, message);
  },

  async canSendFreeform(externalId) {
    const provider = config.WHATSAPP_PROVIDER;
    const officialConfigured = Boolean(config.WHATSAPP_PHONE_NUMBER_ID && config.WHATSAPP_ACCESS_TOKEN && config.WHATSAPP_VERIFY_TOKEN);
    if (provider === 'evolution') return evolutionEnabled();
    if (provider === 'official') return officialWhatsAppAdapter.canSendFreeform(externalId);
    // Sem credenciais oficiais, Evolution é o canal primário (não é fallback
    // de identidade, é a única opção configurada). Com credenciais oficiais,
    // só conta a capacidade da Evolution se o fallback estiver habilitado
    // explicitamente — mesmo critério usado em `send`.
    if (!officialConfigured && evolutionEnabled()) return true;
    if (config.WHATSAPP_FALLBACK_ALLOWED && evolutionEnabled()) return true;
    return officialWhatsAppAdapter.canSendFreeform(externalId);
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
    logger.error('WHATSAPP_APP_SECRET não configurado; webhook oficial bloqueado');
    return false;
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

interface EvolutionWebhookBody {
  event?: string;
  /** Evolution includes the instance API key in the webhook JSON envelope. */
  apikey?: string;
  data?: {
    key?: { id?: string; remoteJid?: string; fromMe?: boolean };
    pushName?: string;
    message?: {
      conversation?: string;
      extendedTextMessage?: { text?: string };
      audioMessage?: { url?: string; mimetype?: string };
      imageMessage?: { url?: string; mimetype?: string; caption?: string };
      documentMessage?: { url?: string; mimetype?: string; fileName?: string; caption?: string };
    };
  };
}

export function verifyEvolutionWebhook(
  secretHeader: string | undefined,
  payloadApiKey?: string,
  credentials: { webhookSecret?: string; apiKey?: string } = {
    webhookSecret: config.EVOLUTION_WEBHOOK_SECRET,
    apiKey: config.EVOLUTION_API_KEY,
  },
): boolean {
  const compare = (received: string | undefined, expectedValue: string | undefined): boolean => {
    if (!received || !expectedValue) return false;
    const expected = Buffer.from(expectedValue, 'utf8');
    const actual = Buffer.from(received, 'utf8');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  };

  // Custom headers are configured per Evolution instance. The standard
  // Evolution envelope instead carries its instance API key as `apikey`.
  return compare(secretHeader, credentials.webhookSecret)
    || compare(payloadApiKey, credentials.apiKey);
}

export function parseEvolutionWebhook(body: EvolutionWebhookBody): InboundMessage[] {
  if (body.event && body.event.toLowerCase().replace(/[_-]/g, '.') !== 'messages.upsert') return [];
  const data = body.data;
  if (!data?.key?.remoteJid || data.key.fromMe) return [];
  const message = data.message;
  if (!message) return [];
  const text = message.conversation ?? message.extendedTextMessage?.text ?? message.imageMessage?.caption ?? message.documentMessage?.caption ?? '';
  const media = message.audioMessage?.url
    ? { kind: 'audio' as const, providerId: message.audioMessage.url, mimeType: message.audioMessage.mimetype }
    : message.imageMessage?.url
      ? { kind: 'image' as const, providerId: message.imageMessage.url, mimeType: message.imageMessage.mimetype }
      : message.documentMessage?.url
        ? { kind: 'document' as const, providerId: message.documentMessage.url, mimeType: message.documentMessage.mimetype }
        : undefined;
  if (!text && !media) return [];
  const remoteJid = data.key.remoteJid;
  if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@g.us')) return [];
  return [{
    channel: 'whatsapp', externalId: remoteJid.replace(/@s\.whatsapp\.net$/, '').replace(/@c\.us$/, ''),
    displayName: data.pushName, text, providerMessageId: data.key.id,
    media, receivedAt: new Date(), raw: body,
  }];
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
