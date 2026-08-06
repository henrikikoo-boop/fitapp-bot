import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBodyComposition } from './body-composition.js';

describe('body composition', () => {
  test('calculates fat mass and fat-free mass from body weight and Pollock body fat', () => {
    assert.deepEqual(calculateBodyComposition({ weightKg: 80, bodyFatPct: 20 }), {
      weightKg: 80,
      bodyFatPct: 20,
      fatMassKg: 16,
      fatFreeMassKg: 64,
    });
  });

  test('rounds values for display without changing terminology', () => {
    assert.deepEqual(calculateBodyComposition({ weightKg: 73.45, bodyFatPct: 18.7 }), {
      weightKg: 73.45,
      bodyFatPct: 18.7,
      fatMassKg: 13.74,
      fatFreeMassKg: 59.71,
    });
  });

  test('rejects invalid inputs', () => {
    assert.throws(() => calculateBodyComposition({ weightKg: 0, bodyFatPct: 20 }), RangeError);
    assert.throws(() => calculateBodyComposition({ weightKg: 80, bodyFatPct: 101 }), RangeError);
  });
});
