import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computeDailyMacroBudget, resolveDailyMacroTarget } from './macro-budget.js';
import type { Anamnesis, Plan, Student } from '../lib/db.js';

function makeStudent(over: Partial<Student> = {}): Student {
  return {
    id: 's1', profile: 'ai', status: 'active', full_name: 'Teste', email: null,
    birth_date: '1990-01-01', sex: 'female', height_cm: 165, timezone: 'America/Sao_Paulo', locale: 'pt-BR',
    terms_accepted_at: '2026-01-01T00:00:00Z', health_disclaimer_ack_at: '2026-01-01T00:00:00Z',
    last_seen_at: null, created_at: '2026-01-01T00:00:00Z',
    checkin_cadence: 'daily', reminder_hour: 19, communication_tone: 'friendly',
    wants_weight_reminder: true, wants_weekly_summary: true, wants_meal_reminder: false, first_commitment: null, first_weekly_summary_at: null,
    consecutive_missed_checkins: 0,
    ...over,
  };
}

function makeAnamnesis(over: Partial<Anamnesis> = {}): Anamnesis {
  return {
    id: 'a1', student_id: 's1', version: 1, answers: {}, weight_kg: 65, activity_level: 'moderate',
    goal: 'fat_loss', training_days_per_week: 4, has_chronic_condition: false, chronic_conditions: [],
    takes_medication: false, medications: [], food_allergies: [], dietary_restrictions: [], injuries: [],
    is_pregnant_or_breastfeeding: false, has_eating_disorder_history: false, completed_at: '2026-01-02T00:00:00Z',
    success_definition: null, has_existing_plan: null, existing_plan_source: null,
    diet_attempt_duration: null, meal_prep_minutes: null, primary_barrier: null,
    ...over,
  };
}

describe('resolveDailyMacroTarget', () => {
  test('usa o plano ativo quando tem todos os alvos', () => {
    const plan: Pick<Plan, 'target_kcal' | 'target_protein_g' | 'target_carbs_g' | 'target_fat_g'> = {
      target_kcal: 1800, target_protein_g: 130, target_carbs_g: 150, target_fat_g: 60,
    };
    const target = resolveDailyMacroTarget(makeStudent(), makeAnamnesis(), plan);
    assert.deepEqual(target, { kcal: 1800, proteinG: 130, carbsG: 150, fatG: 60 });
  });

  test('cai para cálculo por TDEE sem plano ativo', () => {
    const target = resolveDailyMacroTarget(makeStudent(), makeAnamnesis(), null);
    assert.ok(target);
    assert.ok(target!.kcal > 0);
  });

  test('devolve null sem anamnese suficiente para calcular', () => {
    assert.equal(resolveDailyMacroTarget(makeStudent(), null, null), null);
    assert.equal(resolveDailyMacroTarget(makeStudent(), makeAnamnesis({ activity_level: null }), null), null);
  });

  test('plano parcial (faltando um alvo) não é usado — cai para TDEE', () => {
    const plan = { target_kcal: 1800, target_protein_g: null, target_carbs_g: 150, target_fat_g: 60 };
    const target = resolveDailyMacroTarget(makeStudent(), makeAnamnesis(), plan);
    // TDEE de uma mulher de 65kg/165cm/moderada não bate com 1800 por acaso
    // neste fixture — o que importa é que não devolveu o plano incompleto.
    assert.notEqual(target?.kcal, 1800);
  });
});

describe('computeDailyMacroBudget', () => {
  const target = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60 };

  test('resto é alvo menos consumido', () => {
    const budget = computeDailyMacroBudget(target, { kcal: 800, proteinG: 60, carbsG: 80, fatG: 20 });
    assert.deepEqual(budget.remaining, { kcal: 1200, proteinG: 90, carbsG: 120, fatG: 40 });
    assert.equal(budget.exceeded, false);
  });

  test('nunca devolve resto negativo — clampa em zero', () => {
    const budget = computeDailyMacroBudget(target, { kcal: 2500, proteinG: 150, carbsG: 200, fatG: 60 });
    assert.deepEqual(budget.remaining, { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
    assert.equal(budget.exceeded, true);
  });

  test('marca exceeded mesmo com só um macro estourado', () => {
    const budget = computeDailyMacroBudget(target, { kcal: 1000, proteinG: 200, carbsG: 100, fatG: 20 });
    assert.equal(budget.exceeded, true);
  });

  test('nada consumido ainda: resto é igual ao alvo', () => {
    const budget = computeDailyMacroBudget(target, { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
    assert.deepEqual(budget.remaining, target);
    assert.equal(budget.exceeded, false);
  });
});
