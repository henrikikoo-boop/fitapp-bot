import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';

/**
 * Propagação de correlationId/traceId (stack.md §19) sem depender ainda de um
 * SDK OpenTelemetry — não há coletor/backend de traces escolhido (Jaeger,
 * Tempo, Honeycomb…), então instalar o SDK agora produziria spans que vão
 * para um NoopTracerProvider e não aparecem em lugar nenhum. O formato do id
 * já segue o `traceparent` do W3C Trace Context, então plugar um SDK de
 * verdade depois é só registrar um exportador — nenhum call site muda.
 */
export interface TraceContext {
  correlationId: string;
  causationId: string | null;
  traceId: string;
  spanId: string;
}

const storage = new AsyncLocalStorage<TraceContext>();

export function newTraceId(): string {
  return randomBytes(16).toString('hex');
}

export function newSpanId(): string {
  return randomBytes(8).toString('hex');
}

export function buildTraceparent(traceId: string, spanId: string): string {
  return `00-${traceId}-${spanId}-01`;
}

const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i;

export function parseTraceparent(header: string | undefined): { traceId: string; spanId: string } | null {
  if (!header) return null;
  const match = TRACEPARENT_RE.exec(header.trim());
  if (!match?.[1] || !match[2]) return null;
  return { traceId: match[1].toLowerCase(), spanId: match[2].toLowerCase() };
}

/** Contexto ativo no ponto de chamada — `undefined` fora de um request/job rastreado. */
export function getTraceContext(): TraceContext | undefined {
  return storage.getStore();
}

/**
 * Marca o contexto para o resto da continuação assíncrona atual. Para pontos
 * de entrada (hook `onRequest`, handler de job) — cada um já começa uma
 * continuação própria, então não há "de volta" para restaurar.
 */
export function enterTraceContext(ctx: TraceContext): void {
  storage.enterWith(ctx);
}

/** Roda `fn` escopado a `ctx`, restaurando o contexto anterior ao terminar. */
export function runWithTrace<T>(ctx: TraceContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/**
 * Novo span a partir de um `traceparent` recebido (header HTTP ou campo de
 * job). Mesmo traceId (se o traceparent for válido) e correlationId; span
 * novo; causationId aponta para o span que originou este.
 */
export function startSpan(input: { traceparent?: string; correlationId: string; causationId?: string | null }): TraceContext {
  const parsed = parseTraceparent(input.traceparent);
  return {
    correlationId: input.correlationId,
    causationId: parsed?.spanId ?? input.causationId ?? null,
    traceId: parsed?.traceId ?? newTraceId(),
    spanId: newSpanId(),
  };
}
