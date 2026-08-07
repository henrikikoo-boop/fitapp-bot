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
  parseEvolutionWebhook, parseWhatsAppWebhook, verifyEvolutionWebhook, verifyWhatsAppChallenge, verifyWhatsAppSignature, whatsappAdapter,
  type WhatsAppWebhookBody,
} from './messaging/whatsapp.js';
import { constructWebhookEvent, handleStripeEvent } from './billing/stripe.js';
import { registerApiRoutes } from './api/routes.js';
import { registerAdminRoutes } from './api/admin/routes.js';
import { registerHealthRoute } from './api/health.js';
import { registerV1Routes } from './api/v1.js';
import { registerMetricsRoute } from './api/metrics.js';
import { metrics } from './observability/metrics.js';
import { claimWebhookDelivery } from './repos/phase4.js';
import { db } from './lib/db.js';
import { randomUUID } from 'node:crypto';
import { createMessageQueueInfrastructure, type MessageQueueInfrastructure } from './jobs/queue.js';
import { withConversationLock } from './repos/conversation.js';
import { buildTraceparent, enterTraceContext, getTraceContext, runWithTrace, startSpan } from './lib/trace.js';

const adapters: Record<string, ChannelAdapter> = {
  telegram: telegramAdapter,
  whatsapp: whatsappAdapter,
};

let messageQueues: MessageQueueInfrastructure | null = null;

function getMessageQueues(): MessageQueueInfrastructure {
  return messageQueues ??= createMessageQueueInfrastructure();
}

export async function closeServerMessageQueues(): Promise<void> {
  if (!messageQueues) return;
  await messageQueues.close();
  messageQueues = null;
}

/** Durable claim is mandatory; an in-memory fallback is unsafe with replicas. */
async function shouldProcessWebhook(provider: string, eventId: string | undefined, payload: unknown): Promise<boolean> {
  if (!eventId) return true;
  try {
    const firstDelivery = await claimWebhookDelivery({ provider, externalEventId: eventId, payload });
    if (!firstDelivery) metrics.increment('webhook_duplicates_total', { provider });
    return firstDelivery;
  } catch (err) {
    logger.warn({ err, provider }, 'idempotência durável de webhook indisponível');
    metrics.increment('webhook_idempotency_failures_total', { provider });
    throw new Error(`webhook deduplication unavailable for ${provider}`);
  }
}

/**
 * Processa uma mensagem e entrega as respostas.
 *
 * Roda *fora* do ciclo do webhook: Telegram e Meta reenviam o update se não
 * receberem 200 em poucos segundos, e uma chamada de IA leva bem mais que isso.
 * Responder 200 na hora e trabalhar depois é o que evita mensagem duplicada.
 */
export async function processInBackground(msg: InboundMessage): Promise<void> {
  // Span próprio (`job.inbound.process`, stack.md §19): roda tanto no
  // caminho direto (fila desabilitada) quanto dentro do worker, e nos dois
  // casos precisa reconstruir o contexto a partir do que o webhook gravou na
  // mensagem — o worker não herda o AsyncLocalStorage do processo HTTP.
  const jobSpan = startSpan({
    traceparent: msg.traceparent,
    correlationId: msg.correlationId ?? msg.externalId,
    causationId: msg.causationId ?? null,
  });
  return runWithTrace(jobSpan, () => processInboundMessage(msg));
}

async function processInboundMessage(msg: InboundMessage): Promise<void> {
  const adapter = adapters[msg.channel];
  if (!adapter) return;

  metrics.increment('inbound_messages_total', { channel: msg.channel });
  metrics.addGauge('inbound_messages_in_flight', 1, { channel: msg.channel });
  const startedAt = Date.now();
  try {
    await withConversationLock(msg.channel, msg.externalId, async () => {
      const replies = await handleMessage(msg);
      if (msg.channel === 'telegram' && features.queue) {
        const queued = await getMessageQueues().enqueueOutboundTelegramBatch(
          msg.externalId,
          replies,
          // BullMQ proíbe ":" em jobId customizado — "-" no lugar. providerMessageId
          // (message_id do Telegram) é sequencial POR CHAT, não global — sem
          // externalId, o job de resposta ao aluno A e ao aluno B colidem assim que
          // ambos enviarem sua N-ésima mensagem, e o segundo é descartado em
          // silêncio (BullMQ ignora `add()` com um jobId que já existe).
          { jobId: `reply-${msg.channel}-${msg.externalId}-${msg.providerMessageId ?? randomUUID()}` },
          msg.receivedAt.toISOString(),
        );
        if (queued.length !== replies.length || queued.some((result) => !result.queued)) {
          throw new Error('telegram outbound queue unavailable');
        }
        return;
      }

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
    });
    metrics.observe('webhook_processing_duration_ms', Date.now() - startedAt, { channel: msg.channel });
    if (!(msg.channel === 'telegram' && features.queue)) {
      metrics.observe('webhook_e2e_latency_ms', Date.now() - msg.receivedAt.getTime(), { channel: msg.channel });
    }
  } catch (err) {
    metrics.increment('inbound_messages_failed_total', { channel: msg.channel, error_type: classifyMessageError(err) });
    logger.error({ err, channel: msg.channel }, 'falha ao processar mensagem');
    throw err;
  } finally {
    metrics.addGauge('inbound_messages_in_flight', -1, { channel: msg.channel });
  }
}

function classifyMessageError(error: unknown): string {
  const text = `${error instanceof Error ? error.name : ''} ${error instanceof Error ? error.message : String(error)}`.toLowerCase();
  if (text.includes('429') || text.includes('rate limit')) return 'rate_limit';
  if (text.includes('timeout') || text.includes('timed out')) return 'timeout';
  if (text.includes('telegram') || text.includes('whatsapp') || text.includes('openrouter') || text.includes('provider')) return 'provider';
  return 'unknown';
}

/** Carimba a mensagem com o span HTTP ativo para o job herdar depois (stack.md §19). */
function attachTrace(msg: InboundMessage): void {
  const ctx = getTraceContext();
  if (!ctx) return;
  msg.correlationId = ctx.correlationId;
  msg.causationId = null;
  msg.traceparent = buildTraceparent(ctx.traceId, ctx.spanId);
}

async function dispatchInboundMessage(msg: InboundMessage): Promise<boolean> {
  if (!features.queue) {
    // Local/test environments may intentionally run without Redis. Production
    // fails configuration validation before reaching this compatibility path.
    void processInBackground(msg);
    return true;
  }
  // BullMQ proíbe ":" em jobId customizado — "-" no lugar. providerMessageId
  // (message_id do Telegram) é sequencial POR CHAT, não global — sem externalId
  // no jobId, a mensagem #2 do aluno A e a #2 do aluno B colidiriam no mesmo
  // job, e a segunda seria descartada em silêncio (BullMQ ignora `add()` com um
  // jobId que já existe, sem erro nem retry).
  const result = await getMessageQueues().enqueueInbound(msg, {
    jobId: `inbound-${msg.channel}-${msg.externalId}-${msg.providerMessageId ?? msg.receivedAt.getTime()}`,
  });
  return result.queued;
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
    // Fastify 5 separa `logger` (opções para criar um pino novo) de
    // `loggerInstance` (uma instância pino já pronta, o nosso caso). O cast
    // mantém a instância no tipo padrão do Fastify; sem ele o pino concreto
    // vaza para a assinatura e contamina todo consumidor de `app`.
    loggerInstance: logger as FastifyBaseLogger,
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
    genReqId: () => randomUUID(),
  });

  // O painel (Next.js) e a API rodam em hosts diferentes no modo túnel.
  // Sem CORS o browser bloqueia o fetch e a tela fica "Failed to fetch".
  app.addHook('onRequest', async (request, reply) => {
    (request as FastifyRequestWithStart).phase4StartedAt = Date.now();
    const suppliedCorrelation = request.headers['x-correlation-id'];
    const correlationId = typeof suppliedCorrelation === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(suppliedCorrelation)
      ? suppliedCorrelation
      : request.id;
    (request as FastifyRequestWithStart).correlationId = correlationId;
    const httpSpan = startSpan({ traceparent: request.headers.traceparent as string | undefined, correlationId });
    enterTraceContext(httpSpan);
    reply.header('X-Request-Id', request.id);
    reply.header('X-Correlation-Id', correlationId);
    reply.header('traceparent', buildTraceparent(httpSpan.traceId, httpSpan.spanId));
    reply.header('X-Release-Id', config.RELEASE_ID);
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

  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unknown';
    const startedAt = Number((request as FastifyRequestWithStart).phase4StartedAt ?? Date.now());
    metrics.increment('http_requests_total', {
      method: request.method,
      route,
      status: reply.statusCode,
    });
    metrics.observe('http_request_duration_ms', Date.now() - startedAt, { route });
    const memory = process.memoryUsage();
    metrics.setGauge('process_resident_memory_bytes', memory.rss, { process: 'server' });
    metrics.setGauge('process_heap_used_bytes', memory.heapUsed, { process: 'server' });
    request.log.info({ requestId: request.id, correlationId: (request as FastifyRequestWithStart).correlationId, route, statusCode: reply.statusCode }, 'request complete');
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

  registerHealthRoute(app, '', {
    checkDatabase: async () => {
      const { error } = await db.from('students').select('id').limit(1);
      return !error;
    },
  });
  registerMetricsRoute(app);

  // --- Telegram -------------------------------------------------------------

  if (features.telegram) {
    app.post('/webhooks/telegram', async (request, reply) => {
      const secret = request.headers['x-telegram-bot-api-secret-token'];
      if (secret !== config.TELEGRAM_WEBHOOK_SECRET) {
        logger.warn({ ip: request.ip }, 'webhook do Telegram com segredo inválido');
        return reply.code(401).send({ ok: false });
      }

      const update = request.body as TelegramUpdate;

      if (!(await shouldProcessWebhook('telegram', Number.isInteger(update.update_id) ? String(update.update_id) : undefined, update))) {
        return reply.code(200).send({ ok: true, duplicate: true });
      }

      const callbackId = extractCallbackQueryId(update);
      if (callbackId) void answerCallbackQuery(callbackId);

      const msg = parseTelegramUpdate(update);
      if (msg) {
        attachTrace(msg);
        metrics.increment('webhook_received_total', { channel: 'telegram' });
        if (!(await dispatchInboundMessage(msg))) {
          return reply.code(503).send({ ok: false, error: 'queue_unavailable' });
        }
      }

      return reply.code(200).send({ ok: true });
    });
  }

  // --- WhatsApp -------------------------------------------------------------

  if (features.whatsappOfficial) {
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
        if (await shouldProcessWebhook('whatsapp', msg.providerMessageId, msg.raw)) {
          attachTrace(msg);
          metrics.increment('webhook_received_total', { channel: 'whatsapp' });
          if (!(await dispatchInboundMessage(msg))) {
            return reply.code(503).send({ ok: false, error: 'queue_unavailable' });
          }
        }
      }

      return reply.code(200).send({ ok: true });
    });
  }

  if (features.evolution) {
    app.post('/webhooks/evolution', async (request, reply) => {
      const body = (request.body ?? {}) as Parameters<typeof parseEvolutionWebhook>[0];
      const customSecret = request.headers['x-evolution-secret'] as string | undefined;
      const apiKeyHeader = request.headers.apikey as string | undefined;
      if (!verifyEvolutionWebhook(customSecret, body.apikey ?? apiKeyHeader)) {
        logger.warn({ ip: request.ip }, 'webhook da Evolution API com segredo inválido');
        return reply.code(401).send({ ok: false });
      }
      for (const msg of parseEvolutionWebhook(body)) {
        if (await shouldProcessWebhook('evolution', msg.providerMessageId, msg.raw)) {
          attachTrace(msg);
          metrics.increment('webhook_received_total', { channel: 'whatsapp', provider: 'evolution' });
          if (!(await dispatchInboundMessage(msg))) {
            return reply.code(503).send({ ok: false, error: 'queue_unavailable' });
          }
        }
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
        metrics.increment('billing_webhook_processed_total', { event: event.type });
      } catch (err) {
        // 500 faz a Stripe reenviar — que é o que queremos numa falha
        // transitória de banco. A idempotência cobre o reenvio.
        logger.error({ err, eventId: event.id }, 'falha ao processar evento do Stripe');
        metrics.increment('billing_webhook_failures_total', { event: event.type });
        return reply.code(500).send({ error: 'falha ao processar' });
      }

      return reply.code(200).send({ received: true });
    });
  }

  await registerApiRoutes(app);
  await registerV1Routes(app);
  await registerAdminRoutes(app);

  return app;
}

interface FastifyRequestWithStart {
  phase4StartedAt?: number;
  correlationId?: string;
}
