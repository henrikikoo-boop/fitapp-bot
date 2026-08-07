import pino from 'pino';
import { config, isProd } from '../config.js';
import { getTraceContext } from './trace.js';

/**
 * Campos que nunca podem chegar ao log. Tokens de bot e chaves de API vazam
 * com facilidade em objetos de erro do axios/fetch, e log costuma ir para
 * disco ou para um agregador de terceiros.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-telegram-bot-api-secret-token"]',
  'req.headers["stripe-signature"]',
  'req.headers.apikey',
  'req.headers["x-evolution-secret"]',
  'req.body',
  '*.rawBody',
  '*.access_token',
  '*.api_key',
  '*.apiKey',
  '*.password',
  '*.token',
  '*.secret',
  '*.webhookSecret',
  '*.botToken',
  '*.body',
  '*.prompt',
  '*.system_prompt',
  '*.user_prompt',
  '*.raw_response',
  '*.response',
  '*.messages',
  '*.payload',
  '*.data',
  '*.email',
  '*.phone',
  '*.full_name',
  '*.address',
];

/** Error messages can contain provider payloads; keep operational logs bounded. */
export function serializeOperationalError(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return { name: 'UnknownError' };
  const candidate = value as { name?: unknown; code?: unknown };
  return {
    name: typeof candidate.name === 'string' ? candidate.name.slice(0, 80) : 'Error',
    ...(typeof candidate.code === 'string' ? { code: candidate.code.slice(0, 80) } : {}),
  };
}

export const logger = pino({
  level: config.LOG_LEVEL,
  redact: { paths: REDACT_PATHS, censor: '[redigido]' },
  serializers: { err: serializeOperationalError, error: serializeOperationalError },
  // Anexa correlationId/traceId/spanId a toda linha de log emitida dentro de
  // um contexto rastreado (lib/trace.ts) — sem precisar passar esses campos
  // em cada chamada de `logger.*` espalhada pelo código (stack.md §19).
  mixin() {
    const ctx = getTraceContext();
    return ctx
      ? { correlationId: ctx.correlationId, causationId: ctx.causationId, traceId: ctx.traceId, spanId: ctx.spanId }
      : {};
  },
  transport: isProd ? undefined : { target: 'pino-pretty', options: { colorize: true } },
});

export type Logger = typeof logger;
