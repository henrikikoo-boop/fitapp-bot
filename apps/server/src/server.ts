import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { config, features } from './config.js';
import { logger } from './lib/logger.js';
import { handleMessage } from './flows/router.js';
import { logMessage } from './repos/conversation.js';
import type { ChannelAdapter, InboundMessage } from './messaging/types.js';
import {
  answerCallbackQuery, extractCallbackQueryId, parseTelegramUpdate, telegramAdapter,
  type TelegramUpdate,
} from './messaging/telegram.js';
import {
  parseWhatsAppWebhook, verifyWhatsAppChallenge, verifyWhatsAppSignature, whatsappAdapter,
  type WhatsAppWebhookBody,
} from './messaging/whatsapp.js';
import { constructWebhookEvent, handleStripeEvent } from './billing/stripe.js';
import { registerApiRoutes } from './api/routes.js';

const adapters: Record<string, ChannelAdapter> = {
  telegram: telegramAdapter,
  whatsapp: whatsappAdapter,
};

/**
 * Processa uma mensagem e entrega as respostas.
 *
 * Roda *fora* do ciclo do webhook: Telegram e Meta reenviam o update se não
 * receberem 200 em poucos segundos, e uma chamada de IA leva bem mais que isso.
 * Responder 200 na hora e trabalhar depois é o que evita mensagem duplicada.
 */
async function processInBackground(msg: InboundMessage): Promise<void> {
  const adapter = adapters[msg.channel];
  if (!adapter) return;

  try {
    const replies = await handleMessage(msg);
    for (const reply of replies) {
      const sent = await adapter.send(msg.externalId, reply);
      await logMessage({
        kind: msg.channel,
        externalId: msg.externalId,
        direction: 'out',
        body: reply.text.slice(0, 2000),
        providerMessageId: sent.providerMessageId ?? null,
      });
    }
  } catch (err) {
    logger.error({ err, channel: msg.channel }, 'falha ao processar mensagem');
    try {
      await adapter.send(msg.externalId, {
        text: 'Tive um problema aqui. Tenta de novo em instantes, por favor.',
        parseMode: 'plain',
      });
    } catch {
      // Se nem o aviso de erro sai, o canal está fora. Já logamos acima.
    }
  }
}

/** Origens do painel permitidas a chamar a API (CORS). */
function isAllowedOrigin(origin: string | undefined): origin is string {
  if (!origin) return false;
  if (config.WEB_APP_URL && origin === config.WEB_APP_URL) return true;
  try {
    const host = new URL(origin).hostname;
    // Túneis temporários enquanto não há domínio próprio.
    return (
      host.endsWith('.trycloudflare.com') ||
      host.endsWith('.ngrok-free.app') ||
      host.endsWith('.ngrok.io')
    );
  } catch {
    return false;
  }
}

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    // O cast mantém a instância no tipo padrão do Fastify; sem ele o pino
    // concreto vaza para a assinatura e contamina todo consumidor de `app`.
    logger: logger as FastifyBaseLogger,
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  });

  // O painel (Next.js) e a API rodam em hosts diferentes no modo túnel.
  // Sem CORS o browser bloqueia o fetch e a tela fica "Failed to fetch".
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (isAllowedOrigin(origin)) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Vary', 'Origin');
      reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      reply.header('Access-Control-Allow-Methods', 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS');
    }
    if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });

  // Stripe e Meta assinam o corpo *cru*. Se o Fastify fizer o parse antes, a
  // assinatura não fecha — daí o parser dedicado que guarda o Buffer.
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (req, body, done) => {
      (req as { rawBody?: Buffer }).rawBody = body as Buffer;
      try {
        done(null, JSON.parse((body as Buffer).toString('utf8')));
      } catch {
        done(null, {});
      }
    },
  );

  app.get('/health', async () => ({
    status: 'ok',
    features,
    version: process.env.npm_package_version ?? '0.1.0',
  }));

  // --- Telegram -------------------------------------------------------------

  if (features.telegram) {
    app.post('/webhooks/telegram', async (request, reply) => {
      const secret = request.headers['x-telegram-bot-api-secret-token'];
      if (secret !== config.TELEGRAM_WEBHOOK_SECRET) {
        logger.warn({ ip: request.ip }, 'webhook do Telegram com segredo inválido');
        return reply.code(401).send({ ok: false });
      }

      const update = request.body as TelegramUpdate;

      const callbackId = extractCallbackQueryId(update);
      if (callbackId) void answerCallbackQuery(callbackId);

      const msg = parseTelegramUpdate(update);
      if (msg) void processInBackground(msg);

      return reply.code(200).send({ ok: true });
    });
  }

  // --- WhatsApp -------------------------------------------------------------

  if (features.whatsapp) {
    app.get('/webhooks/whatsapp', async (request, reply) => {
      const challenge = verifyWhatsAppChallenge(request.query as Record<string, unknown>);
      if (challenge === null) return reply.code(403).send('forbidden');
      return reply.code(200).send(challenge);
    });

    app.post('/webhooks/whatsapp', async (request, reply) => {
      const rawBody = (request as { rawBody?: Buffer }).rawBody;
      const signature = request.headers['x-hub-signature-256'] as string | undefined;

      if (!rawBody || !verifyWhatsAppSignature(rawBody, signature)) {
        logger.warn({ ip: request.ip }, 'webhook do WhatsApp com assinatura inválida');
        return reply.code(401).send({ ok: false });
      }

      for (const msg of parseWhatsAppWebhook(request.body as WhatsAppWebhookBody)) {
        void processInBackground(msg);
      }

      return reply.code(200).send({ ok: true });
    });
  }

  // --- Stripe ---------------------------------------------------------------

  if (features.stripe) {
    app.post('/webhooks/stripe', async (request, reply) => {
      const rawBody = (request as { rawBody?: Buffer }).rawBody;
      const signature = request.headers['stripe-signature'] as string | undefined;

      if (!rawBody || !signature) return reply.code(400).send({ error: 'assinatura ausente' });

      let event;
      try {
        event = constructWebhookEvent(rawBody, signature);
      } catch (err) {
        logger.warn({ err }, 'assinatura do Stripe inválida');
        return reply.code(400).send({ error: 'assinatura inválida' });
      }

      try {
        await handleStripeEvent(event);
      } catch (err) {
        // 500 faz a Stripe reenviar — que é o que queremos numa falha
        // transitória de banco. A idempotência cobre o reenvio.
        logger.error({ err, eventId: event.id }, 'falha ao processar evento do Stripe');
        return reply.code(500).send({ error: 'falha ao processar' });
      }

      return reply.code(200).send({ received: true });
    });
  }

  await registerApiRoutes(app);

  return app;
}
