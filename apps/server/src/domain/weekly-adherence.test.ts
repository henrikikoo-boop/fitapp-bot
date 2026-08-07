import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeWeeklyMetrics, weekStartFor, type DailyMetricRow } from './weekly-adherence.js';

function day(referenceDate: string, checkinCompleted: boolean, dietAdherencePct: number | null = null): DailyMetricRow {
  return { referenceDate, checkinCompleted, dietAdherencePct };
}

describe('weekStartFor', () => {
  test('segunda-feira mapeia para si mesma', () => {
    assert.equal(weekStartFor('2026-08-03'), '2026-08-03');
  });

  test('domingo mapeia para a segunda anterior', () => {
    assert.equal(weekStartFor('2026-08-09'), '2026-08-03');
  });

  test('quarta-feira mapeia para a segunda da mesma semana', () => {
    assert.equal(weekStartFor('2026-08-05'), '2026-08-03');
  });
});

describe('computeWeeklyMetrics', () => {
  test('semana sem nenhum check-in', () => {
    const metrics = computeWeeklyMetrics([day('2026-08-03', false), day('2026-08-04', false)]);
    assert.deepEqual(metrics, { adherencePct: null, daysRegistered: 0, checkinStreakDays: 0, recoveredAfterGap: false });
  });

  test('aderência é a média só dos dias com check-in', () => {
    const metrics = computeWeeklyMetrics([
      day('2026-08-03', true, 100),
      day('2026-08-04', true, 50),
      day('2026-08-05', false),
    ]);
    assert.equal(metrics.adherencePct, 75);
    assert.equal(metrics.daysRegistered, 2);
  });

  test('sequência é a maior corrida de dias consecutivos com check-in na semana', () => {
    const metrics = computeWeeklyMetrics([
      day('2026-08-03', true, 100),
      day('2026-08-04', true, 100),
      day('2026-08-05', false),
      day('2026-08-06', true, 100),
      day('2026-08-07', true, 100),
      day('2026-08-08', true, 100),
    ]);
    assert.equal(metrics.checkinStreakDays, 3);
  });

  test('ordem de entrada não importa — a função ordena por data', () => {
    const inOrder = computeWeeklyMetrics([day('2026-08-03', true, 100), day('2026-08-04', false), day('2026-08-05', true, 100)]);
    const shuffled = computeWeeklyMetrics([day('2026-08-05', true, 100), day('2026-08-03', true, 100), day('2026-08-04', false)]);
    assert.deepEqual(inOrder, shuffled);
  });

  test('recoveredAfterGap: falhou e depois voltou na mesma semana', () => {
    const metrics = computeWeeklyMetrics([
      day('2026-08-03', true, 100),
      day('2026-08-04', false),
      day('2026-08-05', true, 100),
    ]);
    assert.equal(metrics.recoveredAfterGap, true);
  });

  test('recoveredAfterGap é falso quando não houve nenhuma falha', () => {
    const metrics = computeWeeklyMetrics([day('2026-08-03', true, 100), day('2026-08-04', true, 100)]);
    assert.equal(metrics.recoveredAfterGap, false);
  });

  test('recoveredAfterGap é falso quando falhou e nunca mais voltou', () => {
    const metrics = computeWeeklyMetrics([day('2026-08-03', true, 100), day('2026-08-04', false), day('2026-08-05', false)]);
    assert.equal(metrics.recoveredAfterGap, false);
  });
});
