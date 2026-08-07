import dns from 'node:dns';
import Redis from 'ioredis';
import { Job, Queue, Worker } from 'bullmq';
import { config, features, loadVaultSecrets, refreshFeatures } from './config.js';
import { logger } from './lib/logger.js';
import { metrics } from './observability/metrics.js';
import {
  deserializeInboundMessage,
  deserializeOutboundMessage,
  INBOUND_QUEUE_NAME,
  OUTBOUND_TELEGRAM_QUEUE_NAME,
  type OutboundTelegramJob,
  type QueuedInboundMessage,
} from './jobs/queue.js';
import { processInBackground } from './server.js';
import { sendTelegramDirect, TelegramRateLimitError } from './messaging/telegram.js';
import { logMessage } from './repos/conversation.js';
import { closeDrizzleConnection, getDrizzleConnection } from './db/drizzle/client.js';
import { enterTraceContext, startSpan } from './lib/trace.js';

dns.setDefaultResultOrder('ipv4first');

// BullMQ proíbe ":" em nome de fila (usa como delimitador interno de chave
// Redis) — precisa bater exatamente com jobs/queue.ts, que usa "-".
function queueName(name: string): string {
  return `${config.REDIS_QUEUE_NAME}-${name}`;
}

async function main(): Promise<void> {
  await loadVaultSecrets();
  refreshFeatures();
  if (!features.queue || !config.REDIS_URL) {
    throw new Error('worker requires BULLMQ_ENABLED=true and REDIS_URL');
  }
  if (config.DATABASE_URL) getDrizzleConnection();

  const inboundName = queueName(INBOUND_QUEUE_NAME);
  const outboundName = queueName(OUTBOUND_TELEGRAM_QUEUE_NAME);
  const inboundWorker = new Worker(
    inboundName,
    async (job: Job<QueuedInboundMessage>) => {
      await processInBackground(deserializeInboundMessage(job.data));
    },
    { connection: { url: config.REDIS_URL }, concurrency: config.QUEUE_INBOUND_CONCURRENCY },
  );
  const chatThrottle = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
  const outboundWorker = new Worker(
    outboundName,
    async (job: Job<OutboundTelegramJob>) => {
      enterTraceContext(startSpan({
        traceparent: job.data.traceparent,
        correlationId: job.data.correlationId ?? job.data.externalId,
      }));
      const message = deserializeOutboundMessage(job.data.message);
      await waitForChatSlot(chatThrottle, job.data.externalId);
      let sent;
      try {
        sent = await sendTelegramDirect(job.data.externalId, message);
      } catch (error) {
        if (error instanceof TelegramRateLimitError) {
          metrics.increment('telegram_rate_limit_total');
          await delay(error.retryAfterMs);
          sent = await sendTelegramDirect(job.data.externalId, message);
        } else {
          throw error;
        }
      }
      await logMessage({
        kind: 'telegram',
        externalId: job.data.log.externalId,
        direction: 'out',
        body: job.data.log.body,
        providerMessageId: sent.providerMessageId ?? null,
      });
      if (job.data.receivedAt) {
        metrics.observe('webhook_e2e_latency_ms', Date.now() - new Date(job.data.receivedAt).getTime(), { channel: 'telegram' });
      }
    },
    {
      connection: { url: config.REDIS_URL },
      concurrency: config.QUEUE_OUTBOUND_CONCURRENCY,
      // Telegram Bot API global limit: 30 messages/second. Per-chat is
      // enforced by the Redis key in waitForChatSlot below.
      limiter: { max: 30, duration: 1_000 },
    },
  );

  const inboundQueue = new Queue(inboundName, { connection: { url: config.REDIS_URL } });
  const outboundQueue = new Queue(outboundName, { connection: { url: config.REDIS_URL } });
  // Falhas permanentes (tentativas esgotadas) nunca devem só desaparecer da
  // fila principal — ficam inspecionáveis aqui, separadas por origem.
  const inboundDlq = new Queue(`${inboundName}-dlq`, { connection: { url: config.REDIS_URL } });
  const outboundDlq = new Queue(`${outboundName}-dlq`, { connection: { url: config.REDIS_URL } });
  const depthTimer = setInterval(() => void observeDepth(inboundQueue, outboundQueue), 5_000);
  depthTimer.unref();

  inboundWorker.on('completed', (job) => metrics.increment('jobs_completed_total', { queue: inboundName, job_type: job.name }));
  inboundWorker.on('failed', (job, error) => {
    const errorType = classify(error);
    metrics.increment('jobs_failed_total', { queue: inboundName, job_type: job?.name ?? 'unknown', error_type: errorType });
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      void deadLetter(inboundDlq, job, errorType, error);
    }
  });
  outboundWorker.on('completed', (job) => metrics.increment('jobs_completed_total', { queue: outboundName, job_type: job.name }));
  outboundWorker.on('failed', (job, error) => {
    const errorType = classify(error);
    metrics.increment('jobs_failed_total', { queue: outboundName, job_type: job?.name ?? 'unknown', error_type: errorType });
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      void deadLetter(outboundDlq, job, errorType, error);
    }
  });

  logger.info({ inbound: inboundName, outbound: outboundName }, 'worker de mensagens no ar');

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'encerrando worker');
    clearInterval(depthTimer);
    await Promise.all([
      inboundWorker.close(),
      outboundWorker.close(),
      inboundQueue.close(),
      outboundQueue.close(),
      inboundDlq.close(),
      outboundDlq.close(),
      chatThrottle.quit(),
      closeDrizzleConnection(),
    ]);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

async function waitForChatSlot(redis: Redis, chatId: string): Promise<void> {
  // `enableOfflineQueue: false` rejeita comando emitido antes do handshake
  // terminar (não é "Redis fora do ar", é a corrida do cold start) — só
  // custa alguma coisa na primeira chamada, depois `status` já é 'ready'.
  await ensureRedisReady(redis);
  const key = `fitapp:telegram-chat-throttle:${chatId}`;
  while (true) {
    const acquired = await redis.set(key, '1', 'PX', 1_000, 'NX');
    if (acquired === 'OK') return;
    await delay(100);
  }
}

async function ensureRedisReady(redis: Redis): Promise<void> {
  if (redis.status === 'ready') return;
  await new Promise<void>((resolve, reject) => {
    const onReady = () => { cleanup(); resolve(); };
    const onError = (err: Error) => { cleanup(); reject(err); };
    const cleanup = () => { redis.off('ready', onReady); redis.off('error', onError); };
    redis.once('ready', onReady);
    redis.once('error', onError);
  });
}

async function observeDepth(inbound: Queue, outbound: Queue): Promise<void> {
  try {
    const [inboundCounts, outboundCounts] = await Promise.all([
      inbound.getJobCounts('waiting', 'active', 'delayed', 'prioritized'),
      outbound.getJobCounts('waiting', 'active', 'delayed', 'prioritized'),
    ]);
    metrics.setGauge('queue_depth', Object.values(inboundCounts).reduce((sum, value) => sum + value, 0), { queue: INBOUND_QUEUE_NAME });
    metrics.setGauge('queue_depth', Object.values(outboundCounts).reduce((sum, value) => sum + value, 0), { queue: OUTBOUND_TELEGRAM_QUEUE_NAME });
  } catch (error) {
    logger.warn({ error }, 'não consegui medir profundidade das filas');
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Copia um job com tentativas esgotadas para a fila `:dlq` correspondente.
 * Nunca lança — uma falha ao gravar a DLQ não pode derrubar o worker nem
 * mascarar o erro original que já foi contabilizado em `jobs_failed_total`.
 */
async function deadLetter(dlq: Queue, job: Job, errorType: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  try {
    await dlq.add(
      job.name,
      { ...(job.data as Record<string, unknown>), reason: `${errorType}: ${message}`.slice(0, 200) },
      { attempts: 1, removeOnComplete: 100, removeOnFail: false },
    );
    metrics.increment('jobs_dead_lettered_total', { job: job.name });
  } catch (dlqError) {
    metrics.increment('jobs_dead_letter_failures_total', { job: job.name });
    logger.error({ dlqError, jobId: job.id, jobName: job.name }, 'falha ao gravar job na dead-letter queue');
  }
}

function classify(error: unknown): string {
  const text = `${error instanceof Error ? error.name : ''} ${error instanceof Error ? error.message : String(error)}`.toLowerCase();
  if (text.includes('429') || text.includes('rate limit')) return 'rate_limit';
  if (text.includes('timeout')) return 'timeout';
  if (text.includes('telegram') || text.includes('provider')) return 'provider';
  return 'unknown';
}

main().catch((error) => {
  logger.fatal({ error }, 'falha fatal na inicialização do worker');
  process.exit(1);
});
