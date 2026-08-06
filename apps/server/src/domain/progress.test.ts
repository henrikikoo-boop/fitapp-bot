import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { computeHabitStreaks, type CheckinLike } from './progress.js';

const checkin = (reference_date: string, workout: boolean | null, water: number | null): CheckinLike => ({
  reference_date,
  workout_completed: workout,
  water_liters: water,
  diet_adherence_pct: null,
  weight_kg: null,
});

const today = new Date('2026-08-06T12:00:00Z');

describe('computeHabitStreaks', () => {
  test('conta sequências de check-in, treino e água', () => {
    const streaks = computeHabitStreaks(
      [
        checkin('2026-08-06', true, 2.5),
        checkin('2026-08-05', true, 2.0),
        checkin('2026-08-04', false, 1.0),
      ],
      today,
    );

    assert.equal(streaks.checkinStreakDays, 3);
    assert.equal(streaks.workoutStreakDays, 2);
    assert.equal(streaks.waterStreakDays, 2);
    assert.equal(streaks.workoutsInPeriod, 2);
    assert.equal(streaks.waterDaysInPeriod, 2);
  });

  test('sem registro hoje, a sequência continua a partir de ontem', () => {
    const streaks = computeHabitStreaks(
      [
        checkin('2026-08-05', true, 2.5),
        checkin('2026-08-04', true, 2.5),
      ],
      today,
    );

    assert.equal(streaks.checkinStreakDays, 2);
    assert.equal(streaks.workoutStreakDays, 2);
  });

  test('falha de hoje zera a sequência quando ontem não teve registro', () => {
    const streaks = computeHabitStreaks(
      [checkin('2026-08-04', true, 2.5)],
      today,
    );

    assert.equal(streaks.checkinStreakDays, 0);
  });

  test('sem dados não quebra', () => {
    const streaks = computeHabitStreaks([], today);
    assert.deepEqual(streaks, {
      checkinStreakDays: 0,
      workoutStreakDays: 0,
      waterStreakDays: 0,
      workoutsInPeriod: 0,
      waterDaysInPeriod: 0,
    });
  });
});