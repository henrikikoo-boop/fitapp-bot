import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAdaptationContext } from './adaptation.js';
import type { Anamnesis, Checkin, Measurement, Plan, Student } from '../lib/db.js';

const student = {
  id: 'st-1',
  birth_date: '1990-05-10',
  sex: 'male',
  height_cm: 178,
} as unknown as Student;

const anamnesis = {
  weight_kg: 82.5,
  goal: 'loss',
  activity_level: 'moderate',
  training_days_per_week: 4,
} as unknown as Anamnesis;

const plan = {
  id: 'p-1',
  version: 3,
  title: 'Plano alimentar',
  kind: 'diet',
} as unknown as Plan;

const checkins = [
  { reference_date: '2026-08-05', diet_adherence_pct: 80, workout_completed: true, energy_level: 4 },
  { reference_date: '2026-08-04', diet_adherence_pct: 50, workout_completed: false, energy_level: 2 },
] as unknown as Checkin[];

const measurements = [
  { weight_kg: 81.2, measured_at: '2026-08-05' },
  { weight_kg: 82.5, measured_at: '2026-07-26' },
] as unknown as Measurement[];

describe('Coach IA — contexto de ajuste', () => {
  test('inclui plano anterior, check-ins, delta de peso e anamnese', () => {
    const context = buildAdaptationContext({
      student,
      anamnesis,
      kind: 'diet',
      currentPlan: plan,
      checkins,
      measurements,
    });
    assert.ok(/versão 3/.test(context), 'deve citar a versão do plano anterior');
    assert.ok(/energia 4\/5/.test(context), 'deve citar o nível de energia');
    assert.ok(/Δ -1\.3 kg/.test(context), 'deve citar o delta de peso');
    assert.ok(/Anamnese: peso 82\.5 kg/.test(context), 'deve citar a anamnese');
    assert.ok(/Ajuste para melhorar ADERÊNCIA/.test(context), 'deve orientar o foco do ajuste');
  });

  test('sem plano, sem check-ins e sem peso: gera só com a anamnese', () => {
    const context = buildAdaptationContext({
      student,
      anamnesis: null,
      kind: 'workout',
      currentPlan: null,
      checkins: [],
      measurements: [],
    });
    assert.ok(/Sem plano de workout anterior ativo: gere do zero/.test(context));
    assert.ok(/Sem check-ins recentes/.test(context));
    assert.ok(!/Peso:/.test(context));
  });
});