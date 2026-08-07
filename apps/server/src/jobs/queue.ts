import { Queue, type JobsOptions, type QueueOptions } from 'bullmq';
import { config, features } from '../config.js';
import { metrics } from '../observability/metrics.js';
import type { InboundMessage, OutboundMessage } from '../messaging/types.js';
import { buildTraceparent, getTraceContext } from '../lib/trace.js';

export interface QueueResult {
  queued: boolean;
  id: string | null;
}

export interface JobQueue {
  readonly enabled: boolean;
  depth?(): Promise<number>;
  enqueue<T>(
    name: string,
    data: T,
    options?: JobsOptions,
  ): Promise<QueueResult>;
  enqueueBulk?<T>(
    name: string,
    entries: Array<{ data: T; options?: JobsOptions }>,
  ): Promise<QueueResult[]>;
  deadLetter<T>(name: string, data: T, reason: string, options?: JobsOptions): Promise<QueueResult>;
  close(): Promise<void>;
}

export interface QueueInfrastructureOptions {
  enabled?: boolean;
  redisUrl?: string;
  queueName?: string;
  limiter?: { max: number; duration: number };
  payloadMode?: 'minimal' | 'full';
}

export const INBOUND_QUEUE_NAME = 'inbound-messages';
export const INBOUND_TELEGRAM_JOB = 'inbound-telegram';
export const INBOUND_WHATSAPP_JOB = 'inbound-whatsapp';
export const OUTBOUND_TELEGRAM_QUEUE_NAME = 'outbound-telegram';
export const OUTBOUND_TELEGRAM_JOB = 'telegram-send';

export interface QueuedInboundMessage {
  channel: InboundMessage['channel'];
  externalId: string;
  displayName?: string;
  text: string;
  callbackData?: string;
  media?: InboundMessage['media'];
  providerMessageId?: string;
  receivedAt: string;
  correlationId?: string;
  causationId?: string | null;
  traceparent?: string;
}

export interface OutboundTelegramJob {
  externalId: string;
  message: SerializedOutboundMessage;
  log: {
    kind: 'telegram';
    externalId: string;
    body: string;
  };
  receivedAt?: string;
  correlationId?: string;
  traceparent?: string;
}

interface SerializedOutboundMessage {
  text: string;
  buttons?: OutboundMessage['buttons'];
  parseMode?: OutboundMessage['parseMode'];
  images?: OutboundMessage['images'];
  document?: { filename: string; contentBase64: string; mimeType: string };
}

export const OPERATIONAL_JOB_NAMES = {
  ai: 'ai_generation',
  publication: 'plan_publication',
  notification: 'push_notification',
  digest: 'notification_digest',
} as const;

/** Only identifiers and routing metadata are allowed in an operational job. */
const SAFE_JOB_KEYS = new Set([
  'operationId', 'dedupeKey', 'studentId', 'coachId', 'planId', 'generationId',
  'kind', 'notificationKind', 'runAt', 'reason', 'reportKind',
]);

export function minimalJobPayload(value: unknown): Record<string, string | number | boolean | null> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string | number | boolean | null> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!SAFE_JOB_KEYS.has(key)) continue;
    if (item === null || typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
      result[key] = item;
    }
  }
  return result;
}

/**
 * Creates BullMQ only when explicitly enabled and configured.
 *
 * The disabled implementation is a real no-op adapter, not a fake Redis
 * connection. Nothing in API startup calls this factory, so an unavailable
 * Redis cannot prevent the server from listening.
 */
export function createQueueInfrastructure(options: QueueInfrastructureOptions = {}): JobQueue {
  const enabled = options.enabled ?? features.queue;
  const redisUrl = options.redisUrl ?? config.REDIS_URL;
  if (!enabled || !redisUrl) return disabledQueue();

  const queueOptions = {
    connection: { url: redisUrl },
    ...(options.limiter ? { limiter: options.limiter } : {}),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 1_000 },
      removeOnComplete: 100,
      // Failed jobs remain inspectable and are copied to the explicit DLQ by
      // the worker adapter. They are never silently discarded.
      removeOnFail: false,
    },
  } as QueueOptions;
  const queue = new Queue(options.queueName ?? config.REDIS_QUEUE_NAME, queueOptions);
  // BullMQ proíbe ":" em nome de fila (usa como delimitador interno de chave
  // Redis) — "-" no lugar, tanto aqui quanto em worker.ts, que precisa
  // construir o mesmo nome para consumir a fila certa.
  const deadLetterQueue = new Queue(`${options.queueName ?? config.REDIS_QUEUE_NAME}-dlq`, {
    connection: { url: redisUrl },
    defaultJobOptions: { attempts: 1, removeOnComplete: 100, removeOnFail: false },
  });

  return {
    enabled: true,
    async enqueue(name, data, jobOptions) {
      try {
        const payload = options.payloadMode === 'full'
          ? data as Record<string, unknown>
          : minimalJobPayload(data);
        const job = await queue.add(name, payload, jobOptions);
        metrics.increment('jobs_queued_total', { queue: options.queueName ?? config.REDIS_QUEUE_NAME, job: name });
        return { queued: true, id: job.id ?? null };
      } catch {
        // Queue transport is optional. A provider outage must not make an API
        // mutation fail after its durable database state was committed.
        metrics.increment('jobs_enqueue_failures_total', { job: name, reason: 'transport_unavailable' });
        return { queued: false, id: null };
      }
    },
    async enqueueBulk(name, entries) {
      try {
        const jobs = await queue.addBulk(entries.map((entry) => ({
          name,
          data: options.payloadMode === 'full' ? entry.data as Record<string, unknown> : minimalJobPayload(entry.data),
          opts: entry.options,
        })));
        metrics.increment('jobs_queued_total', { queue: options.queueName ?? config.REDIS_QUEUE_NAME, job: name }, jobs.length);
        return jobs.map((job) => ({ queued: true, id: job.id ?? null }));
      } catch {
        metrics.increment('jobs_enqueue_failures_total', { job: name, reason: 'transport_unavailable' });
        return entries.map(() => ({ queued: false, id: null }));
      }
    },
    async deadLetter(name, data, reason, jobOptions) {
      try {
        const job = await deadLetterQueue.add(name, { ...minimalJobPayload(data), reason: reason.slice(0, 200) }, jobOptions);
        metrics.increment('jobs_dead_lettered_total', { job: name });
        return { queued: true, id: job.id ?? null };
      } catch {
        metrics.increment('jobs_dead_letter_failures_total', { job: name });
        return { queued: false, id: null };
      }
    },
    async depth() {
      const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
      return Object.values(counts).reduce((sum, value) => sum + value, 0);
    },
    async close() {
      await queue.close();
      await deadLetterQueue.close();
    },
  };
}

/**
 * Message queues are intentionally separate from the operational queue. A
 * provider outage must therefore not block AI/publication jobs, and the
 * Telegram limiter cannot throttle unrelated work.
 */
export interface MessageQueueInfrastructure {
  readonly enabled: boolean;
  readonly inbound: JobQueue;
  readonly outboundTelegram: JobQueue;
  enqueueInbound(message: InboundMessage, options?: JobsOptions): Promise<QueueResult>;
  enqueueOutboundTelegram(
    externalId: string,
    message: OutboundMessage,
    options?: JobsOptions,
    receivedAt?: string,
  ): Promise<QueueResult>;
  enqueueOutboundTelegramBatch(
    externalId: string,
    messages: OutboundMessage[],
    options?: JobsOptions,
    receivedAt?: string,
  ): Promise<QueueResult[]>;
  queueDepth(): Promise<Record<string, number>>;
  close(): Promise<void>;
}

/** Creates the inbound and provider-specific outbound queues. */
export function createMessageQueueInfrastructure(options: {
  enabled?: boolean;
  redisUrl?: string;
  queuePrefix?: string;
} = {}): MessageQueueInfrastructure {
  const enabled = options.enabled ?? features.queue;
  const redisUrl = options.redisUrl ?? config.REDIS_URL;
  if (!enabled || !redisUrl) return disabledMessageQueues();

  const prefix = options.queuePrefix ?? config.REDIS_QUEUE_NAME;
  const inbound = createQueueInfrastructure({
    enabled: true,
    redisUrl,
    queueName: `${prefix}-${INBOUND_QUEUE_NAME}`,
    payloadMode: 'full',
  });
  const outboundTelegram = createQueueInfrastructure({
    enabled: true,
    redisUrl,
    queueName: `${prefix}-${OUTBOUND_TELEGRAM_QUEUE_NAME}`,
    limiter: { max: 30, duration: 1_000 },
    payloadMode: 'full',
  });

  // Keep the underlying Queue objects private while exposing the stable
  // adapter contract used by the HTTP process and the worker.
  return {
    enabled: true,
    inbound,
    outboundTelegram,
    async enqueueInbound(message, jobOptions) {
      const payload: QueuedInboundMessage = {
        channel: message.channel,
        externalId: message.externalId,
        ...(message.displayName ? { displayName: message.displayName } : {}),
        text: message.text,
        ...(message.callbackData ? { callbackData: message.callbackData } : {}),
        ...(message.media ? { media: message.media } : {}),
        ...(message.providerMessageId ? { providerMessageId: message.providerMessageId } : {}),
        receivedAt: message.receivedAt.toISOString(),
        ...(message.correlationId ? { correlationId: message.correlationId } : {}),
        ...(message.causationId !== undefined ? { causationId: message.causationId } : {}),
        ...(message.traceparent ? { traceparent: message.traceparent } : {}),
      };
      return inbound.enqueue(
        message.channel === 'telegram' ? INBOUND_TELEGRAM_JOB : INBOUND_WHATSAPP_JOB,
        payload,
        jobOptions,
      );
    },
    async enqueueOutboundTelegram(externalId, message, jobOptions, receivedAt) {
      return outboundTelegram.enqueue(
        OUTBOUND_TELEGRAM_JOB,
        outboundPayload(externalId, message, receivedAt),
        jobOptions,
      );
    },
    async enqueueOutboundTelegramBatch(externalId, messages, jobOptions, receivedAt) {
      // Queue.addBulk is the atomic Redis operation that prevents a process
      // crash between replies from dropping the tail of a multi-message reply.
      // The public adapter remains intentionally small, while this path gets
      // the stronger batch guarantee required by inbound processing.
      const entries = messages.map((message, index) => ({
        data: outboundPayload(externalId, message, receivedAt),
        // BullMQ proíbe ":" em jobId customizado — "-" no lugar.
        options: { ...jobOptions, jobId: jobOptions?.jobId ? `${jobOptions.jobId}-${index}` : undefined },
      }));
      if (outboundTelegram.enqueueBulk) {
        return outboundTelegram.enqueueBulk(OUTBOUND_TELEGRAM_JOB, entries);
      }
      const results: QueueResult[] = [];
      for (const entry of entries) results.push(await outboundTelegram.enqueue(OUTBOUND_TELEGRAM_JOB, entry.data, entry.options));
      return results;
    },
    async queueDepth() {
      return {
        inbound: await queueDepth(inbound),
        outboundTelegram: await queueDepth(outboundTelegram),
      };
    },
    async close() {
      await Promise.all([inbound.close(), outboundTelegram.close()]);
    },
  };
}

function outboundPayload(externalId: string, message: OutboundMessage, receivedAt?: string): OutboundTelegramJob {
  // Chamado de dentro do span `job.inbound.process` (server.ts) — o job de
  // saída herda o mesmo traceId/correlationId, com este span como causa.
  const ctx = getTraceContext();
  return {
    externalId,
    message: serializeOutboundMessage(message),
    log: { kind: 'telegram', externalId, body: message.text.slice(0, 2_000) },
    ...(receivedAt ? { receivedAt } : {}),
    ...(ctx ? { correlationId: ctx.correlationId, traceparent: buildTraceparent(ctx.traceId, ctx.spanId) } : {}),
  };
}

export function serializeOutboundMessage(message: OutboundMessage): SerializedOutboundMessage {
  return {
    text: message.text,
    ...(message.buttons ? { buttons: message.buttons } : {}),
    ...(message.parseMode ? { parseMode: message.parseMode } : {}),
    ...(message.images ? { images: message.images } : {}),
    ...(message.document ? {
      document: {
        filename: message.document.filename,
        contentBase64: message.document.content.toString('base64'),
        mimeType: message.document.mimeType,
      },
    } : {}),
  };
}

export function deserializeOutboundMessage(message: SerializedOutboundMessage): OutboundMessage {
  return {
    text: message.text,
    ...(message.buttons ? { buttons: message.buttons } : {}),
    ...(message.parseMode ? { parseMode: message.parseMode } : {}),
    ...(message.images ? { images: message.images } : {}),
    ...(message.document ? {
      document: {
        filename: message.document.filename,
        content: Buffer.from(message.document.contentBase64, 'base64'),
        mimeType: message.document.mimeType,
      },
    } : {}),
  };
}

export function deserializeInboundMessage(message: QueuedInboundMessage): InboundMessage {
  return {
    ...message,
    receivedAt: new Date(message.receivedAt),
    raw: {},
  };
}

async function queueDepth(queue: JobQueue): Promise<number> {
  return queue.depth ? queue.depth() : 0;
}

function disabledMessageQueues(): MessageQueueInfrastructure {
  const inbound = disabledQueue();
  const outboundTelegram = disabledQueue();
  return {
    enabled: false,
    inbound,
    outboundTelegram,
    async enqueueInbound() {
      return inbound.enqueue('disabled', {});
    },
    async enqueueOutboundTelegram() {
      return outboundTelegram.enqueue('disabled', {});
    },
    async enqueueOutboundTelegramBatch() {
      return [await outboundTelegram.enqueue('disabled', {})];
    },
    async queueDepth() { return { inbound: 0, outboundTelegram: 0 }; },
    async close() {},
  };
}

function disabledQueue(): JobQueue {
  return {
    enabled: false,
    async enqueue() {
      metrics.increment('jobs_skipped_total', { reason: 'queue_disabled' });
      return { queued: false, id: null };
    },
    async deadLetter() {
      metrics.increment('jobs_skipped_total', { reason: 'dead_letter_queue_disabled' });
      return { queued: false, id: null };
    },
    async close() {},
  };
}
