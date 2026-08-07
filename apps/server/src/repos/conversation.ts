import { type ChannelKind, type ConversationState } from '../lib/db.js';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';

/** Fluxo abandonado no meio expira; o aluno recomeça em vez de ficar preso. */
const STATE_TTL_MS = 2 * 60 * 60 * 1000;

let lockRedis: Redis | null = null;

export class ConversationBusyError extends Error {
  constructor() {
    super('conversation_lock_busy');
    this.name = 'ConversationBusyError';
  }
}

/**
 * Serializes the complete get-state -> handle -> set-state transaction for a
 * channel identity. The token check on release prevents a slow operation from
 * deleting a lock that a later operation already acquired after TTL expiry.
 */
export async function withConversationLock<T>(
  kind: ChannelKind,
  externalId: string,
  operation: () => Promise<T>,
): Promise<T> {
  if (!config.REDIS_URL) return operation();

  const redis = getLockRedis();
  // `enableOfflineQueue: false` é fail-fast de propósito (não queremos um
  // lock de conversa esperando indefinidamente com o Redis fora do ar), mas
  // isso também rejeita o primeiro comando de um processo recém-iniciado, se
  // ele chegar antes do handshake terminar — não é "Redis indisponível", é
  // só a corrida do cold start. Sincroniza com o estado real da conexão.
  await ensureRedisReady(redis);
  const token = randomUUID();
  const key = `fitapp:conversation-lock:${kind}:${externalId}`;
  const acquired = await redis.set(key, token, 'PX', config.CONVERSATION_LOCK_TTL_MS, 'NX');
  if (acquired !== 'OK') throw new ConversationBusyError();

  try {
    return await operation();
  } finally {
    await redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      key,
      token,
    );
  }
}

export async function closeConversationLock(): Promise<void> {
  if (!lockRedis) return;
  await lockRedis.quit();
  lockRedis = null;
}

function getLockRedis(): Redis {
  if (!lockRedis) {
    lockRedis = new Redis(config.REDIS_URL!, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
  }
  return lockRedis;
}

/** Sem custo depois da primeira chamada: `status` já fica 'ready' e resolve na hora. */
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

export async function getState(
  kind: ChannelKind,
  externalId: string,
): Promise<ConversationState | null> {
  const result = await getDrizzleConnection().db.execute(sql`
    select id, kind, external_id, step, draft, expires_at
    from conversation_states
    where kind = ${kind} and external_id = ${externalId}
    limit 1
  `);
  const state = result.rows[0] as unknown as ConversationState | undefined;
  if (!state) return null;
  if (state.expires_at && new Date(state.expires_at) < new Date()) {
    await clearState(kind, externalId);
    return null;
  }
  return state;
}

export async function setState(
  kind: ChannelKind,
  externalId: string,
  step: string,
  draft: Record<string, unknown>,
): Promise<void> {
  const expiresAt = new Date(Date.now() + STATE_TTL_MS).toISOString();
  await getDrizzleConnection().db.execute(sql`
    insert into conversation_states (kind, external_id, step, draft, expires_at, updated_at)
    values (${kind}, ${externalId}, ${step}, ${JSON.stringify(draft)}::jsonb, ${expiresAt}, now())
    on conflict (kind, external_id) do update set
      step = excluded.step, draft = excluded.draft,
      expires_at = excluded.expires_at, updated_at = excluded.updated_at
  `);
}

export async function clearState(kind: ChannelKind, externalId: string): Promise<void> {
  await getDrizzleConnection().db.execute(sql`delete from conversation_states where kind = ${kind} and external_id = ${externalId}`);
}

export async function logMessage(input: {
  kind: ChannelKind;
  externalId: string;
  studentId?: string | null;
  direction: 'in' | 'out';
  body?: string | null;
  providerMessageId?: string | null;
  payload?: unknown;
}): Promise<void> {
  await getDrizzleConnection().db.execute(sql`
    insert into messages (kind, external_id, student_id, direction, body, provider_message_id, payload)
    values (${input.kind}, ${input.externalId}, ${input.studentId ?? null},
            ${input.direction}, ${input.body ?? null}, ${input.providerMessageId ?? null},
            ${input.payload === undefined ? null : JSON.stringify(input.payload)}::jsonb)
  `);
}
