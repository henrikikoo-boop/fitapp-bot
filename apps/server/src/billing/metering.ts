import { createHash } from 'node:crypto';

export const DEFAULT_TIME_ZONE = 'America/Sao_Paulo';
export type MeteringQuotaKey = 'whisper_minutes' | 'workouts' | 'diets' | 'interactions' | 'generations_per_active_student' | 'photo_assessments' | 'meal_photos' | 'second_opinions';
export type MeteringSource = 'monthly' | 'trial';
export type MeteringScope = 'owner' | 'active_student';

export interface MonthlyPeriod { readonly key: string; readonly timezone: string; readonly anchorDay: number; readonly start: Date; readonly end: Date; }

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): number {
  const value = parts.find((item) => item.type === type)?.value;
  if (!value) throw new Error(`Missing timezone part ${type}`);
  return Number(value);
}

function zonedParts(date: Date, timezone: string): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return { year: part(parts, 'year'), month: part(parts, 'month'), day: part(parts, 'day') };
}

function offsetMinutes(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date);
  const localAsUtc = Date.UTC(part(parts, 'year'), part(parts, 'month') - 1, part(parts, 'day'), part(parts, 'hour'), part(parts, 'minute'), part(parts, 'second'));
  return (localAsUtc - date.getTime()) / 60000;
}

function localMidnightUtc(year: number, month: number, day: number, timezone: string): Date {
  const guess = new Date(Date.UTC(year, month - 1, day));
  return new Date(guess.getTime() - offsetMinutes(guess, timezone) * 60000);
}
function previousMonth(year: number, month: number): { year: number; month: number } { return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }; }
function nextMonth(year: number, month: number): { year: number; month: number } { return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 }; }
function pad(value: number): string { return String(value).padStart(2, '0'); }

export function getMonthlyPeriod(at: Date | string, timezone = DEFAULT_TIME_ZONE, anchorDay = 1): MonthlyPeriod {
  const date = typeof at === 'string' ? new Date(at) : at;
  if (Number.isNaN(date.getTime())) throw new RangeError('Invalid period date');
  if (!Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 28) throw new RangeError('anchorDay must be between 1 and 28');
  const local = zonedParts(date, timezone);
  let year = local.year; let month = local.month;
  if (local.day < anchorDay) ({ year, month } = previousMonth(year, month));
  const following = nextMonth(year, month);
  const start = localMidnightUtc(year, month, anchorDay, timezone);
  const end = localMidnightUtc(following.year, following.month, anchorDay, timezone);
  return { key: `${year}-${pad(month)}-${pad(anchorDay)}`, timezone, anchorDay, start, end };
}

export function calculateUnitCostCents(units: number, unitRateCents: number): number {
  if (!Number.isSafeInteger(units) || units < 0) throw new RangeError('units must be a nonnegative safe integer');
  if (!Number.isSafeInteger(unitRateCents) || unitRateCents < 0) throw new RangeError('unitRateCents must be a nonnegative safe integer');
  const cost = units * unitRateCents;
  if (!Number.isSafeInteger(cost)) throw new RangeError('unit cost exceeds safe integer range');
  return cost;
}

export type QuotaStatus = 'ok' | 'soft_limit' | 'at_limit' | 'exceeded';
export interface QuotaEvaluation {
  readonly used: number; readonly reserved: number; readonly total: number; readonly limit: number; readonly requested: number;
  readonly projected: number; readonly softThreshold: number; readonly remaining: number; readonly softReached: boolean;
  readonly hardReached: boolean; readonly allowed: boolean; readonly status: QuotaStatus;
}

export function evaluateQuota(used: number, reserved: number, limit: number, requested = 1, softLimitPercent = 80): QuotaEvaluation {
  for (const value of [used, reserved, limit, requested]) if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('quota values must be nonnegative safe integers');
  if (!Number.isInteger(softLimitPercent) || softLimitPercent < 1 || softLimitPercent > 99) throw new RangeError('softLimitPercent must be between 1 and 99');
  const total = used + reserved;
  const projected = total + requested;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(projected)) throw new RangeError('quota total exceeds safe integer range');
  const softThreshold = Math.ceil(limit * softLimitPercent / 100);
  const hardReached = total >= limit;
  const allowed = projected <= limit;
  const status: QuotaStatus = total > limit ? 'exceeded' : hardReached ? 'at_limit' : projected > limit ? 'exceeded' : total >= softThreshold ? 'soft_limit' : 'ok';
  return { used, reserved, total, limit, requested, projected, softThreshold, remaining: Math.max(0, limit - total), softReached: total >= softThreshold, hardReached, allowed, status };
}

export function lowestLimit(...limits: readonly (number | null | undefined)[]): number | null {
  const available = limits.filter((limit): limit is number => limit !== null && limit !== undefined);
  if (available.length === 0) return null;
  for (const limit of available) if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('limits must be nonnegative safe integers');
  return Math.min(...available);
}
export function lowestGlobalAndStudentLimit(globalLimit: number | null | undefined, studentLimit: number | null | undefined): number | null { return lowestLimit(globalLimit, studentLimit); }

export interface IdempotencyInput { readonly ownerId: string; readonly periodKey: string; readonly quotaKey: MeteringQuotaKey; readonly operationId: string; }
export function createIdempotencyKey(input: IdempotencyInput): string {
  if ([input.ownerId, input.periodKey, input.quotaKey, input.operationId].some((value) => value.length === 0)) throw new RangeError('idempotency components cannot be empty');
  return `metering:${createHash('sha256').update([input.ownerId, input.periodKey, input.quotaKey, input.operationId].join('|')).digest('hex')}`;
}

export interface UsageMeteringRepository {
  getOrCreatePeriod(input: { ownerId: string; planId: string; period: MonthlyPeriod; source: MeteringSource; trialId?: string }): Promise<{ id: string; period: MonthlyPeriod }>;
  reserve(input: { periodId: string; source: MeteringSource; scope: MeteringScope; quotaKey: MeteringQuotaKey; units: number; idempotencyKey: string; studentId?: string }): Promise<{ id: string; status: 'reserved' | 'confirmed' | 'released' | 'expired'; unitsReserved: number }>;
  confirm(input: { reservationId: string; units: number; idempotencyKey: string }): Promise<{ id: string; units: number }>;
  release(input: { reservationId: string }): Promise<void>;
}

export const METERING_CONTRACT = 'Repository implementations must use billing_reserve_usage_v2/billing_confirm_usage_with_result in one database transaction with period row locks, idempotency, source, scope and state transitions. Per-student quotas reject missing studentId.';
