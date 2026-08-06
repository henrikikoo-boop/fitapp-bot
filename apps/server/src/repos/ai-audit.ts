import { createHash } from 'node:crypto';
import { db, unwrap } from '../lib/db.js';

export type AiAuditEvent = 'requested' | 'generated' | 'edited' | 'approved' | 'rejected' | 'published' | 'fallback';

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
  });
}

export function contentHash(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex');
}

export function buildReviewDiff(before: unknown, after: unknown) {
  const beforeObject = before && typeof before === 'object' ? before as Record<string, unknown> : {};
  const afterObject = after && typeof after === 'object' ? after as Record<string, unknown> : {};
  const changedFields = [...new Set([
    ...Object.keys(beforeObject),
    ...Object.keys(afterObject),
  ].filter((key) => stableJson(beforeObject[key]) !== stableJson(afterObject[key])))].slice(0, 50);
  return {
    changed: changedFields.length > 0,
    changed_fields: changedFields,
    before_hash: contentHash(before),
    after_hash: contentHash(after),
    summary: changedFields.length ? `${changedFields.length} campo(s) alterado(s) pelo profissional` : 'Sem alterações',
  };
}

export async function recordAiEvent(input: {
  generationId?: string | null;
  planId?: string | null;
  actorKind: 'coach' | 'student' | 'system';
  actorId?: string | null;
  eventType: AiAuditEvent;
  operationId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  unwrap(await db.from('ai_generation_events').insert({
    generation_id: input.generationId ?? null,
    plan_id: input.planId ?? null,
    actor_kind: input.actorKind,
    actor_id: input.actorId ?? null,
    event_type: input.eventType,
    operation_id: input.operationId ?? null,
    metadata: input.metadata ?? {},
  }).select('id').single());
}

