import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProgress, todayInTimezone, type CheckinLike, type MeasurementLike,
} from '../domain/progress.js';

function checkin(date: string, over: Partial<CheckinLike> = {}): CheckinLike {
  return {
    reference_date: date,
    diet_adherence_pct: null,
    workout_completed: null,
    weight_kg: null,
    ...over,
  };
}

function measurement(at: string, kg: number | null): MeasurementLike {
  return { measured_at: `${at}T08:00:00Z`, weight_kg: kg };
}

describe('todayInTimezone', () => {
  test('usa o fuso do aluno, não o do servidor', () => {
    // 02:00 UTC de 15/03 ainda é 23:00 de 14/03 em São Paulo (UTC-3).
    const instant = new Date('2026-03-15T02:00:00Z');
    assert.equal(todayInTimezone('America/Sao_Paulo', instant), '2026-03-14');
    assert.equal(todayInTimezone('UTC', instant), '2026-03-15');
  });

  test('devolve no formato YYYY-MM-DD', () => {
    const d = todayInTimezone('America/Sao_Paulo', new Date('2026-07-04T15:00:00Z'));
    assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('computeProgress', () => {
  test('conta check-ins e calcula a taxa sobre o período', () => {
    const stats = computeProgress(
      [checkin('2026-07-01'), checkin('2026-07-02'), checkin('2026-07-03')],
      [],
      30,
    );
    assert.equal(stats.checkinCount, 3);
    assert.equal(stats.adherenceRatePct, 10);
  });

  test('média de aderência ignora dias sem resposta', () => {
    const stats = computeProgress(
      [
        checkin('2026-07-01', { diet_adherence_pct: 100 }),
        checkin('2026-07-02', { diet_adherence_pct: 50 }),
        checkin('2026-07-03'), // sem resposta: não entra na média
      ],
      [],
      30,
    );
    assert.equal(stats.avgDietAdherencePct, 75);
  });

  test('dia de descanso (null) não conta como treino feito', () => {
    const stats = computeProgress(
      [
        checkin('2026-07-01', { workout_completed: true }),
        checkin('2026-07-02', { workout_completed: false }),
        checkin('2026-07-03', { workout_completed: null }),
      ],
      [],
      30,
    );
    assert.equal(stats.workoutsCompleted, 1);
  });

  test('combina peso vindo de check-in e de medição', () => {
    const stats = computeProgress(
      [checkin('2026-07-10', { weight_kg: 78 })],
      [measurement('2026-07-01', 80), measurement('2026-07-20', 76)],
      30,
    );
    assert.equal(stats.firstWeightKg, 80);
    assert.equal(stats.lastWeightKg, 76);
    assert.equal(stats.weightChangeKg, -4);
  });

  test('sem peso registrado devolve null em vez de zero', () => {
    const stats = computeProgress([checkin('2026-07-01')], [], 30);
    assert.equal(stats.weightChangeKg, null);
    assert.equal(stats.firstWeightKg, null);
  });

  test('não quebra com listas vazias', () => {
    const stats = computeProgress([], [], 30);
    assert.equal(stats.checkinCount, 0);
    assert.equal(stats.adherenceRatePct, 0);
    assert.equal(stats.currentStreakDays, 0);
    assert.equal(stats.avgDietAdherencePct, null);
  });

  test('período zero não causa divisão por zero', () => {
    const stats = computeProgress([checkin('2026-07-01')], [], 0);
    assert.equal(stats.adherenceRatePct, 0);
    assert.ok(Number.isFinite(stats.adherenceRatePct));
  });

  test('sequência conta dias consecutivos terminando hoje', () => {
    const today = new Date('2026-07-30T12:00:00Z');
    const stats = computeProgress(
      [checkin('2026-07-28'), checkin('2026-07-29'), checkin('2026-07-30')],
      [],
      30,
      today,
    );
    assert.equal(stats.currentStreakDays, 3);
  });

  test('sequência sobrevive ao dia de hoje ainda sem check-in', () => {
    // São 12h de 30/07 e o aluno costuma registrar à noite: a sequência de
    // 28 e 29 não pode aparecer zerada.
    const today = new Date('2026-07-30T12:00:00Z');
    const stats = computeProgress([checkin('2026-07-28'), checkin('2026-07-29')], [], 30, today);
    assert.equal(stats.currentStreakDays, 2);
  });

  test('sequência quebra em dia faltante', () => {
    const today = new Date('2026-07-30T12:00:00Z');
    const stats = computeProgress(
      [checkin('2026-07-25'), checkin('2026-07-29'), checkin('2026-07-30')],
      [],
      30,
      today,
    );
    assert.equal(stats.currentStreakDays, 2);
  });

  test('sequência é zero quando o último check-in é antigo', () => {
    const today = new Date('2026-07-30T12:00:00Z');
    const stats = computeProgress([checkin('2026-07-01')], [], 30, today);
    assert.equal(stats.currentStreakDays, 0);
  });

  test('ordem de entrada não altera o resultado', () => {
    const rows = [
      checkin('2026-07-03', { weight_kg: 76 }),
      checkin('2026-07-01', { weight_kg: 80 }),
      checkin('2026-07-02', { weight_kg: 78 }),
    ];
    const a = computeProgress(rows, [], 30);
    const b = computeProgress([...rows].reverse(), [], 30);
    assert.deepEqual(a, b);
    assert.equal(a.firstWeightKg, 80);
    assert.equal(a.lastWeightKg, 76);
  });
});
