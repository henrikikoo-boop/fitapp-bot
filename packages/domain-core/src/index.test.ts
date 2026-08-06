import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateBodyComposition, computeProgress } from './index.js';

test('body composition is deterministic and validates input', () => {
  assert.deepEqual(calculateBodyComposition({ weightKg: 80, bodyFatPct: 20 }), {
    weightKg: 80,
    bodyFatPct: 20,
    fatMassKg: 16,
    fatFreeMassKg: 64,
  });
  assert.throws(() => calculateBodyComposition({ weightKg: 0, bodyFatPct: 20 }), RangeError);
});

test('progress combines checkins and measurements without I/O', () => {
  const stats = computeProgress(
    [{ reference_date: '2026-08-01', diet_adherence_pct: 80, workout_completed: true, weight_kg: 80 }],
    [{ measured_at: '2026-08-02T00:00:00.000Z', weight_kg: 79.5 }],
    7,
    new Date('2026-08-02T12:00:00.000Z'),
  );
  assert.equal(stats.weightChangeKg, -0.5);
  assert.equal(stats.checkinCount, 1);
});
