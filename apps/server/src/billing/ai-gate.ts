import { db } from '../lib/db.js';
import { metrics } from '../observability/metrics.js';
import { isWhisperConfigured, transcribeWhisper, type WhisperInput, type WhisperResult } from '../whisper/adapter.js';
import { estimateWhisperCostUsdMicros, logGeneration } from '../ai/client.js';
import { logger } from '../lib/logger.js';

export type ProviderCapability = 'ai_generation' | 'whisper';
export type ProviderQuotaKey = 'diets' | 'workouts' | 'interactions' | 'whisper_minutes' | 'generations_per_active_student' | 'photo_assessments' | 'meal_photos' | 'second_opinions' | 'ai_chat';
const PROVIDER_QUOTA_MAPPING: Record<ProviderCapability, readonly ProviderQuotaKey[]> = { ai_generation: ['diets', 'workouts', 'generations_per_active_student', 'photo_assessments', 'meal_photos', 'second_opinions', 'ai_chat'], whisper: ['whisper_minutes'] };
export function assertProviderQuotaMapping(capability: ProviderCapability, quotaKey: ProviderQuotaKey): void { if (!PROVIDER_QUOTA_MAPPING[capability].includes(quotaKey)) throw new BillingProviderDeniedError('Capability and quota mapping is incoherent.'); }
export type BillingJsonValue = null | boolean | number | string | readonly BillingJsonValue[] | { readonly [key: string]: BillingJsonValue }; export interface BillingReservation { readonly reservationId: string; readonly periodId: string; readonly planCode: string; readonly isPro: boolean; readonly status: string; readonly isNew: boolean; readonly providerResult: BillingJsonValue; readonly reconciliationState: string; readonly unitsReserved: number; }
export class BillingProviderDeniedError extends Error { constructor(message = 'Billing did not authorize this provider.') { super(message); this.name = 'BillingProviderDeniedError'; } }
function isBillingJsonValue(value: unknown): value is BillingJsonValue { if (value === null) return true; if (typeof value === 'string' || typeof value === 'boolean') return true; if (typeof value === 'number') return Number.isFinite(value); if (Array.isArray(value)) return value.every(isBillingJsonValue); if (typeof value !== 'object') return false; return Object.values(value).every(isBillingJsonValue); } function invalidReservationShape(): never { throw new BillingProviderDeniedError('Billing RPC returned an invalid reservation shape.'); }
export function parseBillingReservation(value: unknown): BillingReservation {
  const row = Array.isArray(value) ? value.length === 1 ? value[0] : null : value;
  if (!row) return invalidReservationShape();
  if (typeof row !== 'object') return invalidReservationShape();
  const candidate = row as { [key: string]: unknown };
  const required = ['reservation_id', 'period_id', 'plan_code', 'is_pro', 'status', 'is_new', 'provider_result', 'reconciliation_state', 'units_reserved'];
  for (const key of required) if (!Object.prototype.hasOwnProperty.call(candidate, key)) return invalidReservationShape(); if (Object.keys(candidate).length !== required.length) return invalidReservationShape();
  if (typeof candidate.reservation_id !== 'string') return invalidReservationShape();
  if (candidate.reservation_id.length === 0) return invalidReservationShape();
  if (typeof candidate.period_id !== 'string') return invalidReservationShape();
  if (candidate.period_id.length === 0) return invalidReservationShape();
  if (typeof candidate.plan_code !== 'string') return invalidReservationShape();
  if (candidate.plan_code.length === 0) return invalidReservationShape();
  if (typeof candidate.is_pro !== 'boolean') return invalidReservationShape();
  if (typeof candidate.status !== 'string') return invalidReservationShape();
  if (candidate.status.length === 0) return invalidReservationShape();
  if (typeof candidate.is_new !== 'boolean') return invalidReservationShape();
  if (typeof candidate.reconciliation_state !== 'string') return invalidReservationShape();
  if (typeof candidate.units_reserved !== 'number' || !Number.isSafeInteger(candidate.units_reserved) || candidate.units_reserved <= 0) return invalidReservationShape(); if (!isBillingJsonValue(candidate.provider_result)) return invalidReservationShape();
  return { reservationId: candidate.reservation_id, periodId: candidate.period_id, planCode: candidate.plan_code, isPro: candidate.is_pro, status: candidate.status, isNew: candidate.is_new, providerResult: candidate.provider_result, reconciliationState: candidate.reconciliation_state, unitsReserved: candidate.units_reserved };
}
function describeProviderError(error: unknown): string { if (error instanceof Error) return error.message; return 'unknown provider RPC error'; } function throwProviderError(error: unknown): never { throw new BillingProviderDeniedError('Billing provider RPC failed: ' + describeProviderError(error)); }

export async function reserveProviderUsage(input: { studentId?: string; coachId?: string; capability: ProviderCapability; quotaKey: ProviderQuotaKey; units: number; operationId: string }): Promise<BillingReservation> {
  assertProviderQuotaMapping(input.capability, input.quotaKey);
  const result = await db.rpc('billing_authorize_usage_v2', { p_student_id: input.studentId ?? null, p_coach_id: input.coachId ?? null, p_capability: input.capability, p_quota_key: input.quotaKey, p_units: input.units, p_operation_id: input.operationId });
  if (result.error) {
    metrics.increment('billing_quota_denied_total', { capability: input.capability, quota: input.quotaKey });
    throwProviderError(result.error);
  }
  metrics.increment('billing_quota_reserved_total', { capability: input.capability, quota: input.quotaKey });
  return parseBillingReservation(result.data);
}
export async function storeProviderResult(reservation: BillingReservation, operationId: string, operationResult: unknown): Promise<void> {
  if (!isBillingJsonValue(operationResult)) throw new BillingProviderDeniedError('Provider did not return a JSON result.'); if (operationResult === null) throw new BillingProviderDeniedError('Provider did not return a JSON result.');
  const result = await db.rpc('billing_store_provider_result', { p_reservation_id: reservation.reservationId, p_operation_id: operationId, p_provider_result: operationResult });
  if (result.error) throwProviderError(result.error);
}
export async function confirmProviderUsage(reservation: BillingReservation, units: number, operationId: string, operationResult: unknown): Promise<void> {
  if (!isBillingJsonValue(operationResult)) throw new BillingProviderDeniedError('Provider did not return a JSON result.'); if (operationResult === null) throw new BillingProviderDeniedError('Provider did not return a JSON result.'); const result = await db.rpc('billing_confirm_usage_with_result', { p_reservation_id: reservation.reservationId, p_units: units, p_idempotency_key: 'billing:' + operationId + ':confirm', p_provider_result: operationResult });
  if (result.error) throwProviderError(result.error);
}
export async function releaseProviderUsage(reservation: BillingReservation): Promise<void> { const result = await db.rpc('billing_release_usage', { p_reservation_id: reservation.reservationId }); if (result.error) throwProviderError(result.error); }
function hasResult(value: unknown): boolean { return value !== null && value !== undefined; }
export async function withProviderReservation<T>(input: Parameters<typeof reserveProviderUsage>[0], operation: (reservation: BillingReservation) => Promise<T>): Promise<T> {
  const reservation = await reserveProviderUsage(input);
  if (reservation.status === 'confirmed') { if (!hasResult(reservation.providerResult)) throw new BillingProviderDeniedError('Persisted provider result is unavailable.'); return reservation.providerResult as T; }
  if (reservation.status === 'provider_succeeded' || (!reservation.isNew && hasResult(reservation.providerResult))) { if (!hasResult(reservation.providerResult)) throw new BillingProviderDeniedError('Persisted provider result is unavailable.'); await confirmProviderUsage(reservation, input.units, input.operationId, reservation.providerResult); return reservation.providerResult as T; }
  if (reservation.status !== 'reserved' || !reservation.isNew) throw new BillingProviderDeniedError();
  let providerCompleted = false;
  try { const value = await operation(reservation); providerCompleted = true; await storeProviderResult(reservation, input.operationId, value); await confirmProviderUsage(reservation, input.units, input.operationId, value); return value; }
  catch (error) { if (!providerCompleted) { try { await releaseProviderUsage(reservation); } catch { /* reconciliation must inspect the reservation */ } } throw error; }
}
export class BillingProviderNotConfiguredError extends Error { readonly code = 'provider_not_configured'; constructor() { super('Whisper provider is not configured.'); this.name = 'BillingProviderNotConfiguredError'; } }
export async function withWhisperReservation(input: { studentId?: string; coachId?: string; minutes: number; operationId: string; audio: WhisperInput }): Promise<WhisperResult> {
  if (!isWhisperConfigured()) throw new BillingProviderNotConfiguredError();
  const startedAt = Date.now();
  const result = await withProviderReservation(
    { studentId: input.studentId, coachId: input.coachId, capability: 'whisper', quotaKey: 'whisper_minutes', units: input.minutes, operationId: input.operationId },
    () => transcribeWhisper(input.audio),
  );
  // Toda chamada de IA (inclusive Whisper) precisa aparecer em ai_generations
  // com custo — falha aqui não pode derrubar uma transcrição que já terminou.
  void logGeneration({
    studentId: input.studentId ?? null,
    purpose: 'voice_transcription',
    systemPrompt: '',
    userPrompt: '',
    audioSeconds: Math.round(input.audio.durationSeconds),
    operationId: input.operationId,
    reviewStatus: 'auto_released',
    decision: 'allow',
    result: {
      text: result.text,
      model: result.model,
      promptTokens: 0,
      completionTokens: 0,
      costUsdMicros: estimateWhisperCostUsdMicros(input.audio.durationSeconds),
      latencyMs: Date.now() - startedAt,
      raw: null,
    },
  }).catch((err) => logger.warn({ err, operationId: input.operationId }, 'não consegui registrar transcrição em ai_generations'));
  return result;
}
export const BILLING_PROVIDER_GATE_CONTRACT = 'Every AI/Whisper provider call reserves, stores the provider result, and confirms usage through billing_authorize_usage_v2; failures release only before a provider result exists. Starter and PRO are rejected server-side.';

export function reserveWhisperUsage(input: { studentId?: string; coachId?: string; minutes: number; operationId: string }): Promise<BillingReservation> {
  if (!isWhisperConfigured()) return Promise.reject(new BillingProviderNotConfiguredError());
  return reserveProviderUsage({ studentId: input.studentId, coachId: input.coachId, capability: 'whisper', quotaKey: 'whisper_minutes', units: input.minutes, operationId: input.operationId });
}
