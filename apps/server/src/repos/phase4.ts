import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { db } from '../lib/db.js';

export interface Phase4OperationResult {
  status: 'accepted' | 'rejected' | 'conflict';
  operationId: string;
  checkin?: Record<string, unknown>;
  entityId?: string;
  version?: number;
  error?: { error?: string; code?: string };
}

export function payloadHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function isMissingPhase4Function(error: unknown): boolean {
  const candidate = error as { code?: string; message?: string } | null;
  return candidate?.code === '42883' || /apply_checkin_sync_operation|does not exist/i.test(candidate?.message ?? '');
}

/** Applies a check-in and its operation/change-log record in one SQL transaction. */
export async function applyCheckinOperation(input: {
  coachId: string;
  operationId: string;
  action: 'upsert' | 'delete';
  payload: Record<string, unknown>;
  baseVersion?: number | null;
}): Promise<{ result: Phase4OperationResult; durable: boolean }> {
  const requestHash = payloadHash({ action: input.action, payload: input.payload, baseVersion: input.baseVersion ?? null });
  const rpc = await db.rpc('apply_checkin_sync_operation', {
    p_coach_id: input.coachId,
    p_operation_id: input.operationId,
    p_request_hash: requestHash,
    p_action: input.action,
    p_payload: input.payload,
    p_base_version: input.baseVersion ?? null,
  });
  if (!rpc.error) return { result: rpc.data as Phase4OperationResult, durable: true };
  if (!isMissingPhase4Function(rpc.error)) throw rpc.error;
  throw new Error(`phase4 migration unavailable: ${(rpc.error as { message?: string }).message ?? 'function missing'}`);
}

/** Claims a provider event without persisting its payload or secrets. */
export async function claimWebhookDelivery(input: {
  provider: string;
  externalEventId: string;
  payload: unknown;
}): Promise<boolean> {
  const result = await db.rpc('claim_webhook_delivery', {
    p_provider: input.provider,
    p_external_event_id: input.externalEventId,
    p_payload_hash: payloadHash(input.payload),
  });
  if (result.error) throw result.error;
  return Boolean(result.data);
}

/** Fails startup instead of silently enabling process-local deduplication. */
export async function assertWebhookDedupAvailable(): Promise<void> {
  const provider = 'startup-healthcheck';
  const externalEventId = `boot:${randomUUID()}`;
  const result = await db.rpc('claim_webhook_delivery', {
    p_provider: provider,
    p_external_event_id: externalEventId,
    p_payload_hash: payloadHash({ provider, externalEventId }),
  });
  if (result.error) {
    throw new Error(`claim_webhook_delivery RPC unavailable: ${(result.error as { message?: string }).message ?? 'unknown error'}`);
  }
}
