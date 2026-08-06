import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_CATALOG, TRIAL_BUDGETS } from './catalog.js';
import { resolveEntitlements } from './entitlements.js';
import { assertProviderEntitlement, parseBillingReservation, assertProviderQuotaMapping, BillingProviderDeniedError, BillingProviderNotConfiguredError, reserveWhisperUsage } from './ai-gate.js';
import { calculateUnitCostCents, createIdempotencyKey, evaluateQuota, getMonthlyPeriod, lowestGlobalAndStudentLimit, METERING_CONTRACT } from './metering.js';
import { applyCoupon, validateCoupon } from './coupons.js';

const activeFull = { role: 'student' as const, status: 'active' as const, planCode: 'student_full' as const };
function coupon(over: Partial<Parameters<typeof validateCoupon>[0]> = {}) {
  return { code: 'SAVE10', percentage: 10, active: true, maxRedemptions: 10, usedRedemptions: 0, stackingAllowed: false, ...over };
}

describe('catalog and entitlements', () => {
  test('exposes required catalog prices and Full monthly budget', () => {
    assert.equal(PLAN_CATALOG.student_starter.priceCents, 1990); assert.equal(PLAN_CATALOG.student_full.priceCents, 2990);
    assert.equal(PLAN_CATALOG.student_pro.priceCents, 0); assert.equal(PLAN_CATALOG.professional_starter.priceCents, 4990);
    assert.equal(PLAN_CATALOG.professional_growth.priceCents, 11990); assert.equal(PLAN_CATALOG.professional_top.priceCents, 18990);
    assert.equal(PLAN_CATALOG.student_full.monthlyQuotas.whisper_minutes, 30);
  });
  test('keeps trial budget separate and requires seven-day eligible plan', () => {
    const result = resolveEntitlements({ ...activeFull, trial: { active: true, planCode: 'student_full', startsAt: '2026-08-01T00:00:00.000Z', endsAt: '2026-08-08T00:00:00.000Z' }, now: new Date('2026-08-01T00:00:00.000Z') });
    assert.equal(result.isTrial, true); assert.equal(result.limits.whisper_minutes, TRIAL_BUDGETS.student_full!.whisper_minutes); assert.equal(result.limits.workouts, 2);
    const ineligible = resolveEntitlements({ ...activeFull, trial: { active: true, planCode: 'student_starter', startsAt: '2026-08-01T00:00:00.000Z', endsAt: '2026-08-08T00:00:00.000Z' }, now: new Date('2026-08-01T00:00:00.000Z') });
    assert.equal(ineligible.isTrial, false);
  });
  test('rejects audience mismatch and inactive entitlement', () => {
    const mismatch = resolveEntitlements({ role: 'professional', status: 'active', planCode: 'student_full' });
    assert.equal(mismatch.effectiveStatus, 'inactive'); assert.equal(mismatch.canUseAi, false);
    const expired = resolveEntitlements({ ...activeFull, status: 'expired' });
    assert.equal(expired.effectiveStatus, 'inactive'); assert.equal(expired.canUseAi, false);
  });
  test('PRO never receives AI or Whisper and provider gate rejects it', () => {
    const result = resolveEntitlements({ role: 'student', status: 'active', planCode: 'student_pro' });
    assert.equal(result.isPro, true); assert.equal(result.canUseAi, false); assert.equal(result.canUseWhisper, false); assert.equal(result.canPurchaseDirect, false);
    assert.throws(() => assertProviderEntitlement(result, 'ai_generation'), BillingProviderDeniedError);
    assert.throws(() => assertProviderEntitlement(result, 'whisper'), BillingProviderDeniedError);
  });
  test('Full with active link receives benefit price and published content', () => {
    const result = resolveEntitlements({ ...activeFull, proLink: { linked: true, consent: 'active', contentAccessEnabled: true } });
    assert.equal(result.priceCents, 1990); assert.equal(result.canAccessPublishedProfessionalContent, true);
  });
  test('link without active consent does not open content bypass', () => {
    const result = resolveEntitlements({ ...activeFull, proLink: { linked: true, consent: 'revoked', contentAccessEnabled: true } });
    assert.equal(result.canAccessPublishedProfessionalContent, false); assert.equal(result.priceCents, 2990);
  });
});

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
  test('does not authorize an unbounded trial', function () {
    const result = resolveEntitlements({ ...activeFull, trial: { active: true, planCode: 'student_full', startsAt: '2026-08-01T00:00:00.000Z', endsAt: '' }, now: new Date('2026-08-01T00:00:00.000Z') });
    assert.equal(result.isTrial, false);
  });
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
  test('keeps Starter and PRO without Whisper while Full Growth and TOP retain it', function () {
    assert.equal(PLAN_CATALOG.professional_starter.capabilities.includes('whisper'), false);
    assert.equal(PLAN_CATALOG.professional_starter.monthlyQuotas.whisper_minutes, undefined);
    assert.equal(PLAN_CATALOG.student_pro.capabilities.includes('whisper'), false);
    assert.equal(PLAN_CATALOG.student_full.capabilities.includes('whisper'), true);
    assert.equal(PLAN_CATALOG.professional_growth.capabilities.includes('whisper'), true);
    assert.equal(PLAN_CATALOG.professional_top.capabilities.includes('whisper'), true);
    assert.notEqual(PLAN_CATALOG.student_full.monthlyQuotas.whisper_minutes, 0);
    assert.notEqual(PLAN_CATALOG.professional_growth.monthlyQuotas.whisper_minutes, 0);
    assert.notEqual(PLAN_CATALOG.professional_top.monthlyQuotas.whisper_minutes, 0);
  });
  test('rejects RPC rows with missing contract fields', function () {
    const valid = { reservation_id: 'reservation-1', period_id: 'period-1', plan_code: 'student_full', is_pro: false, status: 'reserved', is_new: true, provider_result: null, reconciliation_state: 'none', units_reserved: 1 };
    assert.doesNotThrow(function () { parseBillingReservation(valid); });
    assert.throws(function () { parseBillingReservation({ ...valid, status: undefined }); }, BillingProviderDeniedError);
    assert.throws(function () { parseBillingReservation({ ...valid, provider_result: undefined }); }, BillingProviderDeniedError);
    assert.throws(function () { parseBillingReservation({ ...valid, is_new: 'true' }); }, BillingProviderDeniedError);
  });
});


describe("billing catalog parity",()=>{test("covers Starter, PRO, Full, Growth and TOP Whisper parity",()=>{const expected={student_starter:[false,0],student_pro:[false,0],student_full:[true,30],professional_starter:[false,undefined],professional_growth:[true,600],professional_top:[true,1200]};for(const [code,pair] of Object.entries(expected)){const plan=PLAN_CATALOG[code as keyof typeof PLAN_CATALOG];assert.equal(plan.capabilities.includes("whisper"),pair[0],code);assert.equal(plan.monthlyQuotas.whisper_minutes,pair[1],code)}})})

describe('billing photo quotas (sprint 2)', () => {
  test('Starter and PRO have zero photo/meal/opinion quotas; Full gets the sustainable bundle', () => {
    assert.equal(PLAN_CATALOG.student_starter.monthlyQuotas.photo_assessments, 0);
    assert.equal(PLAN_CATALOG.student_starter.monthlyQuotas.meal_photos, 0);
    assert.equal(PLAN_CATALOG.student_starter.monthlyQuotas.second_opinions, 0);
    assert.equal(PLAN_CATALOG.student_pro.monthlyQuotas.photo_assessments, 0);
    assert.equal(PLAN_CATALOG.student_full.monthlyQuotas.photo_assessments, 4);
    assert.equal(PLAN_CATALOG.student_full.monthlyQuotas.meal_photos, 90);
    assert.equal(PLAN_CATALOG.student_full.monthlyQuotas.second_opinions, 2);
  });
  test('trial keeps one photo assessment and limits meal photos', () => {
    assert.equal(TRIAL_BUDGETS.student_full!.photo_assessments, 1);
    assert.equal(TRIAL_BUDGETS.student_full!.meal_photos, 10);
    assert.equal(TRIAL_BUDGETS.student_full!.second_opinions, 0);
  });
  test('entitlements expose the new limits to the flows', () => {
    const result = resolveEntitlements(activeFull);
    assert.equal(result.limits.photo_assessments, 4);
    assert.equal(result.limits.meal_photos, 90);
    assert.equal(result.limits.second_opinions, 2);
    const starter = resolveEntitlements({ role: 'student', status: 'active', planCode: 'student_starter' });
    assert.equal(starter.limits.photo_assessments, 0);
  });
  test('provider gate maps the new quota keys under ai_generation', () => {
    assert.doesNotThrow(() => assertProviderQuotaMapping('ai_generation', 'photo_assessments'));
    assert.doesNotThrow(() => assertProviderQuotaMapping('ai_generation', 'meal_photos'));
    assert.doesNotThrow(() => assertProviderQuotaMapping('ai_generation', 'second_opinions'));
    assert.throws(() => assertProviderQuotaMapping('whisper', 'photo_assessments'), BillingProviderDeniedError);
  });
});
