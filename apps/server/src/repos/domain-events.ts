import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';
import { getTraceContext } from '../lib/trace.js';

/**
 * Catálogo de eventos de domínio (stack.md §9). Cresce conforme cada fase do
 * produto emite os seus — não é preciso esgotar a lista antes de usar.
 */
export type DomainEventType =
  | 'onboarding.completed'
  | 'strategy.activated'
  | 'strategy.revised'
  | 'checkin.completed'
  | 'checkin.skipped'
  | 'barrier.reported'
  | 'weight.recorded'
  | 'weekly_review.completed';

export async function recordDomainEvent(input: {
  eventType: DomainEventType;
  aggregateType: string;
  aggregateId: string;
  studentId?: string | null;
  correlationId?: string | null;
  causationId?: string | null;
  data?: Record<string, unknown>;
}): Promise<void> {
  // Sem correlationId/causationId explícitos, cai para o span ativo
  // (lib/trace.ts) — é o que faz esses dois campos deixarem de ser sempre
  // nulos (stack.md §19), sem precisar tocar em cada call site existente.
  const ctx = getTraceContext();
  const correlationId = input.correlationId !== undefined ? input.correlationId : ctx?.correlationId ?? null;
  const causationId = input.causationId !== undefined ? input.causationId : ctx?.spanId ?? null;
  await getDrizzleConnection().db.execute(sql`
    insert into domain_events (event_type, aggregate_type, aggregate_id, student_id, correlation_id, causation_id, data)
    values (
      ${input.eventType}, ${input.aggregateType}, ${input.aggregateId}, ${input.studentId ?? null},
      ${correlationId}, ${causationId}, ${JSON.stringify(input.data ?? {})}::jsonb
    )
  `);
}
