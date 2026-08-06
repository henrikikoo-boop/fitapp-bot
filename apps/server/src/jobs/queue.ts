import { Queue, type JobsOptions } from 'bullmq';
import { config, features } from '../config.js';
import { metrics } from '../observability/metrics.js';

export interface QueueResult {
  queued: boolean;
  id: string | null;
}

export interface JobQueue {
  readonly enabled: boolean;
  enqueue<T>(
    name: string,
    data: T,
    options?: JobsOptions,
  ): Promise<QueueResult>;
  deadLetter<T>(name: string, data: T, reason: string, options?: JobsOptions): Promise<QueueResult>;
  close(): Promise<void>;
}

export interface QueueInfrastructureOptions {
  enabled?: boolean;
  redisUrl?: string;
  queueName?: string;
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

  const queue = new Queue(options.queueName ?? config.REDIS_QUEUE_NAME, {
    connection: { url: redisUrl },
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: 'exponential', delay: 1_000 },
      removeOnComplete: 100,
      // Failed jobs remain inspectable and are copied to the explicit DLQ by
      // the worker adapter. They are never silently discarded.
      removeOnFail: false,
    },
  });
  const deadLetterQueue = new Queue(`${options.queueName ?? config.REDIS_QUEUE_NAME}:dlq`, {
    connection: { url: redisUrl },
    defaultJobOptions: { attempts: 1, removeOnComplete: 100, removeOnFail: false },
  });

  return {
    enabled: true,
    async enqueue(name, data, jobOptions) {
      try {
        const payload = minimalJobPayload(data);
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
    async close() {
      await queue.close();
      await deadLetterQueue.close();
    },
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
