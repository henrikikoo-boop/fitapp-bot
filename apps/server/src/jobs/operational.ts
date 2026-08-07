import type { JobsOptions } from 'bullmq';
import { Queue, Worker, type Job } from 'bullmq';
import { config } from '../config.js';
import { metrics } from '../observability/metrics.js';
import { createQueueInfrastructure, minimalJobPayload, OPERATIONAL_JOB_NAMES, type JobQueue, type QueueResult } from './queue.js';

export interface OperationalJobInput {
  operationId: string;
  studentId?: string;
  coachId?: string;
  planId?: string;
  generationId?: string;
  kind?: 'diet' | 'workout' | 'progress_summary';
  notificationKind?: 'message' | 'urgent' | 'ai_ready' | 'risk_digest' | 'agenda' | 'daily_summary' | 'publication';
  dedupeKey?: string;
  reason?: string;
}

/**
 * One opt-in adapter for all non-request work. It intentionally transports
 * references only; prompts, plans, clinical data and device tokens never enter
 * Redis. The database remains the source of truth and is safe when Redis is off.
 */
export function createOperationalJobAdapter(queue: JobQueue = createQueueInfrastructure()) {
  const enqueue = (name: string, input: OperationalJobInput, options?: JobsOptions): Promise<QueueResult> =>
    queue.enqueue(name, input, {
      ...options,
      // BullMQ proíbe ":" em jobId customizado — "-" no lugar.
      jobId: options?.jobId ?? `${name}-${input.dedupeKey ?? input.operationId}`,
    });

  return {
    enabled: queue.enabled,
    enqueueAi: (input: OperationalJobInput, options?: JobsOptions) => enqueue(OPERATIONAL_JOB_NAMES.ai, input, options),
    enqueuePublication: (input: OperationalJobInput, options?: JobsOptions) => enqueue(OPERATIONAL_JOB_NAMES.publication, input, options),
    enqueueNotification: (input: OperationalJobInput, options?: JobsOptions) => enqueue(OPERATIONAL_JOB_NAMES.notification, input, options),
    enqueueDigest: (input: OperationalJobInput, options?: JobsOptions) => enqueue(OPERATIONAL_JOB_NAMES.digest, input, options),
    deadLetter: (name: string, input: OperationalJobInput, reason: string) => queue.deadLetter(name, input, reason),
  };
}

export type OperationalJobHandler = (input: Record<string, unknown>) => Promise<void>;

/**
 * Worker factory for deployments that explicitly opt into Redis. Handlers are
 * injected by the process that owns the provider; this module never invents
 * credentials or sends a job to a provider by itself.
 */
export function createOperationalWorker(handlers: Partial<Record<keyof typeof OPERATIONAL_JOB_NAMES, OperationalJobHandler>>) {
  if (!featuresQueueEnabled()) return null;
  // BullMQ proíbe ":" em nome de fila — "-" no lugar (mesma regra de jobs/queue.ts e worker.ts).
  const deadLetterQueue = new Queue(`${config.REDIS_QUEUE_NAME}-dlq`, {
    connection: { url: config.REDIS_URL! },
    defaultJobOptions: { attempts: 1, removeOnFail: false },
  });
  const worker = new Worker(config.REDIS_QUEUE_NAME, async (job: Job) => {
    const key = (Object.keys(OPERATIONAL_JOB_NAMES) as Array<keyof typeof OPERATIONAL_JOB_NAMES>)
      .find((candidate) => OPERATIONAL_JOB_NAMES[candidate] === job.name);
    const handler = key ? handlers[key] : undefined;
    if (!handler) throw new Error(`handler_missing:${job.name}`);
    await handler(job.data as Record<string, unknown>);
  }, {
    connection: { url: config.REDIS_URL! },
    concurrency: 5,
  });
  worker.on('completed', (job) => metrics.increment('jobs_completed_total', { job_type: job.name }));
  worker.on('failed', (job, error) => {
    if (job && job.attemptsMade >= (job.opts.attempts ?? 5)) {
      // BullMQ proíbe ":" em jobId customizado — "-" no lugar.
      void deadLetterQueue.add(job.name, { ...minimalJobPayload(job.data), reason: error.name.slice(0, 80) }, { jobId: job.id ? `dlq-${job.id}` : undefined })
        .then(() => metrics.increment('jobs_dead_lettered_total', { job_type: job.name }))
        .catch(() => metrics.increment('jobs_dead_letter_failures_total', { job_type: job.name }));
    } else {
      metrics.increment('jobs_retries_total', { job_type: job?.name ?? 'unknown' });
    }
  });
  return worker;
}

function featuresQueueEnabled(): boolean {
  return config.BULLMQ_ENABLED && Boolean(config.REDIS_URL);
}
