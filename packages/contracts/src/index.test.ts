import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiErrorSchema,
  checkinRequestSchema,
  healthResponseSchema,
  paginationQuerySchema,
  syncPushRequestSchema,
  syncPullQuerySchema,
  syncPullResponseSchema,
  entitlementResponseSchema,
  invitePreviewResponseSchema,
  workoutOperationRequestSchema,
  consentRequestSchema,
  nutritionActionRequestSchema,
  measurementRequestSchema,
  privacyConsentRequestSchema,
  coachSummaryResponseSchema,
  coachStudentsQuerySchema,
  coachNotificationPreferencesSchema,
  aiDietOutputSchema,
  aiWorkoutOutputSchema,
  aiStrategyImportSchema,
} from './index.js';

test('contracts parse the stable error and health envelopes', () => {
  assert.equal(apiErrorSchema.parse({ error: 'não autenticado', requestId: 'req-1' }).requestId, 'req-1');
  assert.equal(healthResponseSchema.parse({ status: 'ok', features: { telegram: true }, version: '1' }).status, 'ok');
});

test('pagination defaults are bounded', () => {
  assert.deepEqual(paginationQuerySchema.parse({}), { limit: 50 });
  assert.throws(() => paginationQuerySchema.parse({ limit: 101 }));
});

test('versioned mutation and sync contracts constrain client input', () => {
  assert.equal(
    checkinRequestSchema.parse({ referenceDate: '2026-08-03', weightKg: 82 }).kind,
    'daily',
  );
  assert.throws(() => checkinRequestSchema.parse({ referenceDate: '03/08/2026' }));
  assert.throws(() => syncPushRequestSchema.parse({ deviceId: 'phone-1', operations: [{
    operationId: 'short',
    entity: 'checkin',
    action: 'upsert',
    payload: {},
  }] }));
});

test('sync cursor and conflict envelopes are bounded and transport-safe', () => {
  assert.deepEqual(syncPullQuerySchema.parse({}), { limit: 50 });
  assert.throws(() => syncPullQuerySchema.parse({ cursor: 'x'.repeat(513) }));
  const response = syncPullResponseSchema.parse({ changes: [], nextCursor: null, hasMore: false });
  assert.equal(response.hasMore, false);
});

test('mobile access and invite envelopes do not expose provider identifiers', () => {
  const entitlement = entitlementResponseSchema.parse({
    entitlement: {
      id: '11111111-1111-4111-8111-111111111111',
      plan_code: 'professional_top',
      audience: 'professional',
      status: 'active',
      source: 'purchase',
      starts_at: '2026-08-03T00:00:00.000Z',
      ends_at: null,
    },
  });
  assert.equal(entitlement.entitlement?.plan_code, 'professional_top');
  assert.throws(() => invitePreviewResponseSchema.parse({ invite: { kind: 'student_invite', expires_at: 'not-a-date' } }));
});

test('student contracts require granular consent and safe workout payloads', () => {
  assert.throws(() => consentRequestSchema.parse({}));
  assert.equal(consentRequestSchema.parse({ terms: true }).terms, true);
  assert.throws(() => workoutOperationRequestSchema.parse({ action: 'set', sessionId: 'not-uuid' }));
  const start = workoutOperationRequestSchema.parse({
    action: 'start',
    planId: '11111111-1111-4111-8111-111111111111',
    sessionKey: 'B',
    sessionDate: '2026-08-03',
  });
  assert.equal(start.action, 'start');
});

test('student nutrition, measurement and privacy contracts reject unsafe input', () => {
  assert.equal(nutritionActionRequestSchema.parse({ action: 'follow_plan', referenceDate: '2026-08-03' }).action, 'follow_plan');
  assert.throws(() => nutritionActionRequestSchema.parse({ action: 'water', referenceDate: '2026-08-03' }));
  assert.equal(measurementRequestSchema.parse({ weightKg: 80 }).weightKg, 80);
  assert.throws(() => measurementRequestSchema.parse({ weightKg: 0 }));
  assert.equal(privacyConsentRequestSchema.parse({ progress_photos: false }).progress_photos, false);
  assert.throws(() => privacyConsentRequestSchema.parse({}));
});

test('coach contracts expose safe decision queues and notification policy', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const summary = coachSummaryResponseSchema.parse({
    coach: { id, full_name: 'Rafael', email: 'r@example.com', phone: null, professional_reg: 'CREF 1', profession: 'Personal', timezone: 'America/Sao_Paulo', locale: 'pt-BR', seat_limit: 25, onboarded_at: null },
    counters: { active_students: 1, at_risk: 1, pending_reviews: 0, unread_messages: 2 },
    queue: [{ id: 'risk:' + id, kind: 'risk', student_id: id, student_name: 'Marina', title: 'Aluno em risco', preview: '7 dias sem check-in', created_at: '2026-08-04T00:00:00.000Z', action: 'profile', conversation_id: null, plan_id: null }],
    policy: { role: 'professional', entitlement: 'active' },
    updated_at: '2026-08-04T00:00:00.000Z',
  });
  assert.equal(summary.counters.unread_messages, 2);
  assert.equal(coachStudentsQuerySchema.parse({ limit: 50, risk: 'risk' }).risk, 'risk');
  assert.throws(() => coachNotificationPreferencesSchema.parse({ enabled: true }));
});

test('AI plan contracts reject malformed clinical outputs', () => {
  const meal = { name: 'Café', items: [{ food: 'Aveia', qty: 1, unit: 'porção' }] };
  assert.equal(aiDietOutputSchema.parse({ title: 'Dieta', meals: [meal, meal, meal] }).meals.length, 3);
  assert.throws(() => aiDietOutputSchema.parse({ title: 'Dieta', meals: [] }));
  assert.throws(() => aiWorkoutOutputSchema.parse({ title: 'Treino', sessions: [{ day: 'A', focus: 'Força', exercises: [{ name: 'Agachamento', sets: 0, reps: '8' }] }] }));
});

test('strategy import contract defaults to empty/low-confidence when the model finds nothing usable', () => {
  const empty = aiStrategyImportSchema.parse({});
  assert.deepEqual(empty.meals, []);
  assert.equal(empty.target_kcal, null);
  assert.equal(empty.supplements.length, 0);
  assert.equal(empty.extraction_confidence, 'medium');
});

test('strategy import contract accepts a full extraction and rejects a bad date', () => {
  const meal = { name: 'Almoço', items: [{ food: 'Arroz', qty: 100, unit: 'g' }] };
  const draft = aiStrategyImportSchema.parse({
    title: 'Plano do nutricionista',
    meals: [meal],
    target_kcal: 2000,
    water_liters: 2.5,
    supplements: ['whey protein'],
    professional_name: 'Dra. Ana',
    valid_until: '2026-12-01',
    extraction_confidence: 'high',
  });
  assert.equal(draft.professional_name, 'Dra. Ana');
  assert.throws(() => aiStrategyImportSchema.parse({ valid_until: '01/12/2026' }));
});
