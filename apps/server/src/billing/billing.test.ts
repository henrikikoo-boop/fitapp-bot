import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBillingReservation, assertProviderQuotaMapping, BillingProviderDeniedError, BillingProviderNotConfiguredError, reserveWhisperUsage } from './ai-gate.js';
import { calculateUnitCostCents, createIdempotencyKey, evaluateQuota, getMonthlyPeriod, lowestGlobalAndStudentLimit, METERING_CONTRACT } from './metering.js';
import { applyCoupon, validateCoupon } from './coupons.js';

function coupon(over: Partial<Parameters<typeof validateCoupon>[0]> = {}) {
  return { code: 'SAVE10', percentage: 10, active: true, maxRedemptions: 10, usedRedemptions: 0, stackingAllowed: false, ...over };
}

describe('metering', () => {
  test('uses Sao Paulo monthly boundary and anchored cycle', () => {
    assert.equal(getMonthlyPeriod('2026-07-01T02:59:59.000Z').key, '2026-06-01');
    const period = getMonthlyPeriod('2026-07-01T03:00:00.000Z'); assert.equal(period.key, '2026-07-01'); assert.equal(period.start.toISOString(), '2026-07-01T03:00:00.000Z');
    assert.equal(getMonthlyPeriod('2026-07-10T12:00:00.000Z', 'America/Sao_Paulo', 15).key, '2026-06-15');
  });
  test('calculates integer cost and global versus student minimum', () => { assert.equal(calculateUnitCostCents(3, 17), 51); assert.equal(lowestGlobalAndStudentLimit(300, 120), 120); assert.equal(lowestGlobalAndStudentLimit(null, 10), 10); });
  test('requested units reject operations at hard limit while preserving at_limit status', () => {
    const soft = evaluateQuota(75, 10, 100, 1); assert.equal(soft.total, 85); assert.equal(soft.softReached, true); assert.equal(soft.allowed, true);
    const atLimit = evaluateQuota(100, 0, 100, 1); assert.equal(atLimit.hardReached, true); assert.equal(atLimit.status, 'at_limit'); assert.equal(atLimit.allowed, false);
    assert.equal(evaluateQuota(99, 0, 100, 2).allowed, false); assert.equal(evaluateQuota(101, 0, 100, 1).status, 'exceeded');
  });
  test('creates deterministic idempotency keys and documents transactional scope', () => {
    const input = { ownerId: 'owner-1', periodKey: '2026-07-01', quotaKey: 'workouts' as const, operationId: 'request-1' };
    assert.equal(createIdempotencyKey(input), createIdempotencyKey(input)); assert.notEqual(createIdempotencyKey(input), createIdempotencyKey({ ...input, operationId: 'request-2' }));
    assert.match(METERING_CONTRACT, /transaction|lock|idempotency/i);
  });
});

describe('coupons', () => {
  test('accepts only 5, 10 and 15 percent', () => { for (const percentage of [5, 10, 15]) assert.equal(validateCoupon(coupon({ percentage })).valid, true); assert.equal(validateCoupon(coupon({ percentage: 20 })).valid, false); });
  test('rejects cross-role assignment, stacking and campaign windows', () => {
    const studentCoupon = validateCoupon(coupon({ assignedTo: { role: 'student', id: 'same-id' } }), { owner: { role: 'professional', id: 'same-id' } });
    assert.equal(studentCoupon.valid, false); if (!studentCoupon.valid) assert.equal(studentCoupon.reason, 'wrong_assignee');
    const coachCoupon = validateCoupon(coupon({ assignedTo: { role: 'professional', id: 'same-id' } }), { owner: { role: 'student', id: 'same-id' } });
    assert.equal(coachCoupon.valid, false); if (!coachCoupon.valid) assert.equal(coachCoupon.reason, 'wrong_assignee');
    assert.equal(validateCoupon(coupon({ campaignStartsAt: '2026-08-02T00:00:00.000Z' }), { now: new Date('2026-08-01T00:00:00.000Z') }).valid, false);
    assert.equal(validateCoupon(coupon({ campaignEndsAt: '2026-08-01T00:00:00.000Z' }), { now: new Date('2026-08-01T00:00:00.000Z') }).valid, false);
    assert.equal(validateCoupon(coupon(), { alreadyAppliedCount: 1 }).valid, false);
  });
  test('rounds discount in cents and rejects exhausted counters', () => {
    assert.deepEqual(applyCoupon(101, 5), { grossAmountCents: 101, discountCents: 5, netAmountCents: 96, commissionBaseCents: 96, percentage: 5 });
    assert.equal(applyCoupon(99, 15).discountCents, 15); assert.equal(validateCoupon(coupon({ maxRedemptions: 1, usedRedemptions: 1 })).valid, false);
    assert.equal(validateCoupon(coupon({ campaignMaxRedemptions: 1, campaignUsedRedemptions: 1 })).valid, false);
  });
});

describe('billing contract regressions', function () {
  test('rejects incoherent capability and quota mappings', function () {
    assert.throws(function () { assertProviderQuotaMapping('whisper', 'diets'); }, BillingProviderDeniedError);
    assert.throws(function () { assertProviderQuotaMapping('ai_generation', 'whisper_minutes'); }, BillingProviderDeniedError);
  });
  test('fails Whisper before quota reservation when no adapter exists', async function () {
    await assert.rejects(reserveWhisperUsage({ studentId: 'student-1', minutes: 1, operationId: 'whisper-1' }), BillingProviderNotConfiguredError);
  });
  test('allows the first non-stacking coupon and rejects only the second', function () {
    assert.equal(validateCoupon(coupon(), { alreadyAppliedCount: 0 }).valid, true);
    assert.equal(validateCoupon(coupon(), { alreadyAppliedCount: 1 }).valid, false);
  });
});


describe('billing catalog and RPC shape', function () {
  test('rejects RPC rows with missing contract fields', function () {
    const valid = { reservation_id: 'reservation-1', period_id: 'period-1', plan_code: 'student_full', is_pro: false, status: 'reserved', is_new: true, provider_result: null, reconciliation_state: 'none', units_reserved: 1 };
    assert.doesNotThrow(function () { parseBillingReservation(valid); });
    assert.throws(function () { parseBillingReservation({ ...valid, status: undefined }); }, BillingProviderDeniedError);
    assert.throws(function () { parseBillingReservation({ ...valid, provider_result: undefined }); }, BillingProviderDeniedError);
    assert.throws(function () { parseBillingReservation({ ...valid, is_new: 'true' }); }, BillingProviderDeniedError);
  });
});


describe('billing photo quotas (sprint 2)', () => {
  test('provider gate maps the new quota keys under ai_generation', () => {
    assert.doesNotThrow(() => assertProviderQuotaMapping('ai_generation', 'photo_assessments'));
    assert.doesNotThrow(() => assertProviderQuotaMapping('ai_generation', 'meal_photos'));
    assert.doesNotThrow(() => assertProviderQuotaMapping('ai_generation', 'second_opinions'));
    assert.throws(() => assertProviderQuotaMapping('whisper', 'photo_assessments'), BillingProviderDeniedError);
  });
});
