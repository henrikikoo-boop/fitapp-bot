import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNextCycleSummary, computeWeightSummary, deriveMainProgress, summarizeAdherence,
} from './report-data.js';
import type { AdherenceEventRow } from '../repos/adherence.js';
import type { StoredWeeklyMetrics } from '../repos/weekly-metrics.js';

describe('computeWeightSummary (Fase 7, página 2)', () => {
  test('calcula variação, mínima, máxima e média', () => {
    const summary = computeWeightSummary([{ weightKg: 80 }, { weightKg: 79.2 }, { weightKg: 78.5 }]);
    assert.equal(summary.initialKg, 80);
    assert.equal(summary.currentKg, 78.5);
    assert.equal(summary.changeKg, -1.5);
    assert.equal(summary.minimumKg, 78.5);
    assert.equal(summary.maximumKg, 80);
    assert.equal(summary.averageKg, 79.2);
    assert.equal(summary.recordCount, 3);
  });

  test('retorna tudo nulo/zero para série vazia', () => {
    const summary = computeWeightSummary([]);
    assert.equal(summary.recordCount, 0);
    assert.equal(summary.initialKg, null);
    assert.equal(summary.changeKg, null);
  });
});

describe('deriveMainProgress (página 1)', () => {
  test('prioriza perda de peso quando o objetivo é emagrecimento', () => {
    const text = deriveMainProgress({ weightChangeKg: -1.2, goal: 'fat_loss', checkinStreak: 10, adherencePct: 90 });
    assert.match(text ?? '', /Perdeu 1\.2 kg/);
  });

  test('prioriza ganho de peso quando o objetivo é ganho de massa', () => {
    const text = deriveMainProgress({ weightChangeKg: 1.5, goal: 'muscle_gain', checkinStreak: 0, adherencePct: null });
    assert.match(text ?? '', /Ganhou 1\.5 kg/);
  });

  test('cai para sequência de check-in quando não há mudança de peso relevante ao objetivo', () => {
    const text = deriveMainProgress({ weightChangeKg: 0.1, goal: 'fat_loss', checkinStreak: 7, adherencePct: null });
    assert.match(text ?? '', /Sequência de 7 dias/);
  });

  test('cai para aderência quando não há peso nem sequência relevante', () => {
    const text = deriveMainProgress({ weightChangeKg: null, goal: null, checkinStreak: 1, adherencePct: 85 });
    assert.match(text ?? '', /Aderência média de 85%/);
  });

  test('devolve null quando não há nenhum sinal positivo claro', () => {
    assert.equal(deriveMainProgress({ weightChangeKg: null, goal: null, checkinStreak: 0, adherencePct: 30 }), null);
  });
});

describe('summarizeAdherence (página 5)', () => {
  function event(over: Partial<AdherenceEventRow>): AdherenceEventRow {
    return { referenceDate: '2026-08-03', area: 'general', result: 'completed', barrier: null, ...over };
  }

  test('identifica a área mais consistente entre as que têm pelo menos 2 observações', () => {
    const events = [
      event({ area: 'training', result: 'completed' }),
      event({ area: 'training', result: 'completed' }),
      event({ area: 'general', result: 'missed' }),
      event({ area: 'general', result: 'completed' }),
    ];
    const summary = summarizeAdherence(events, []);
    assert.equal(summary.mostConsistentArea, 'Treino');
  });

  test('conta barreiras recorrentes em ordem decrescente', () => {
    const events = [
      event({ barrier: 'lack_of_time' }),
      event({ barrier: 'lack_of_time' }),
      event({ barrier: 'cravings' }),
    ];
    const summary = summarizeAdherence(events, []);
    assert.equal(summary.recurringBarriers[0]?.label, 'Falta de tempo');
    assert.equal(summary.recurringBarriers[0]?.count, 2);
    assert.equal(summary.topBarrier, 'lack_of_time');
  });

  test('conta semanas com recuperação após falha', () => {
    const weeks: StoredWeeklyMetrics[] = [
      { weekStart: '2026-07-20', adherencePct: 50, daysRegistered: 4, checkinStreakDays: 2, recoveredAfterGap: true },
      { weekStart: '2026-07-27', adherencePct: 80, daysRegistered: 6, checkinStreakDays: 6, recoveredAfterGap: false },
    ];
    assert.equal(summarizeAdherence([], weeks).recoveryCount, 1);
  });

  test('sem eventos nem semanas, devolve tudo nulo/zero', () => {
    const summary = summarizeAdherence([], []);
    assert.deepEqual(summary, { mostConsistentArea: null, hardestWeekday: null, recurringBarriers: [], recoveryCount: 0, topBarrier: null });
  });
});

describe('buildNextCycleSummary (página 6)', () => {
  test('usa o compromisso atual do aluno quando existir', () => {
    const summary = buildNextCycleSummary({
      mostConsistentArea: 'Treino', topBarrier: 'lack_of_time', currentCommitment: 'Meu próprio compromisso', reviewDate: '10/08/2026',
    });
    assert.equal(summary.commitment, 'Meu próprio compromisso');
    assert.match(summary.whatWorked ?? '', /Treino/);
    assert.match(summary.whatHindered ?? '', /Falta de tempo/);
  });

  test('sugere um compromisso a partir da barreira quando o aluno não tem um', () => {
    const summary = buildNextCycleSummary({ mostConsistentArea: null, topBarrier: 'forgetfulness', currentCommitment: null, reviewDate: null });
    assert.match(summary.commitment, /lembretes/);
  });

  test('sem barreira nem área, cai para o padrão genérico', () => {
    const summary = buildNextCycleSummary({ mostConsistentArea: null, topBarrier: null, currentCommitment: null, reviewDate: null });
    assert.equal(summary.whatWorked, null);
    assert.equal(summary.whatHindered, null);
    assert.match(summary.commitment, /check-in/);
  });
});
