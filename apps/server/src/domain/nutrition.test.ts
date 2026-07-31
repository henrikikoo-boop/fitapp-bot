import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  basalMetabolicRate,
  totalDailyEnergyExpenditure,
  macroTargets,
  ageFromBirthDate,
  bodyMassIndex,
  bmiBand,
} from './nutrition.js';

describe('basalMetabolicRate', () => {
  test('confere com Mifflin-St Jeor para homem', () => {
    // 10*80 + 6.25*180 - 5*30 + 5 = 800 + 1125 - 150 + 5 = 1780
    const bmr = basalMetabolicRate({
      weightKg: 80, heightCm: 180, ageYears: 30, sex: 'male', activityLevel: 'moderate',
    });
    assert.equal(bmr, 1780);
  });

  test('confere com Mifflin-St Jeor para mulher', () => {
    // 10*60 + 6.25*165 - 5*30 - 161 = 600 + 1031.25 - 150 - 161 = 1320.25 -> 1320
    const bmr = basalMetabolicRate({
      weightKg: 60, heightCm: 165, ageYears: 30, sex: 'female', activityLevel: 'moderate',
    });
    assert.equal(bmr, 1320);
  });

  test('usa coeficiente intermediário para "other"', () => {
    const base = { weightKg: 70, heightCm: 170, ageYears: 30, activityLevel: 'moderate' } as const;
    const f = basalMetabolicRate({ ...base, sex: 'female' });
    const m = basalMetabolicRate({ ...base, sex: 'male' });
    const o = basalMetabolicRate({ ...base, sex: 'other' });
    assert.ok(o > f && o < m, `esperado ${f} < ${o} < ${m}`);
  });
});

describe('totalDailyEnergyExpenditure', () => {
  test('cresce junto com o nível de atividade', () => {
    const base = { weightKg: 70, heightCm: 170, ageYears: 30, sex: 'male' } as const;
    const values = (['sedentary', 'light', 'moderate', 'high', 'athlete'] as const).map((a) =>
      totalDailyEnergyExpenditure({ ...base, activityLevel: a }),
    );
    for (let i = 1; i < values.length; i++) {
      assert.ok(values[i]! > values[i - 1]!, `${values[i]} deveria ser > ${values[i - 1]}`);
    }
  });
});

describe('macroTargets', () => {
  test('aplica déficit no emagrecimento e superávit no ganho', () => {
    const cut = macroTargets(2500, 'fat_loss', 70);
    const bulk = macroTargets(2500, 'muscle_gain', 70);
    const keep = macroTargets(2500, 'maintenance', 70);
    assert.equal(cut.kcal, 2000);
    assert.equal(bulk.kcal, 2750);
    assert.equal(keep.kcal, 2500);
  });

  test('macros somam aproximadamente o alvo calórico', () => {
    const t = macroTargets(2500, 'maintenance', 70);
    const kcalFromMacros = t.proteinG * 4 + t.carbsG * 4 + t.fatG * 9;
    assert.ok(
      Math.abs(kcalFromMacros - t.kcal) <= 15,
      `macros dão ${kcalFromMacros} kcal, alvo é ${t.kcal}`,
    );
  });

  test('protege o piso de gordura em déficit agressivo', () => {
    // Pessoa pesada com alvo calórico baixo força o cenário de aperto.
    const t = macroTargets(1400, 'fat_loss', 100);
    assert.ok(t.fatG >= 55, `gordura ${t.fatG}g abaixo do piso fisiológico`);
    assert.ok(t.carbsG >= 0);
  });

  test('nunca devolve macro negativo', () => {
    const t = macroTargets(1000, 'fat_loss', 120);
    assert.ok(t.proteinG >= 0 && t.carbsG >= 0 && t.fatG >= 0);
  });

  test('proteína escala com o peso corporal', () => {
    assert.ok(macroTargets(2500, 'fat_loss', 90).proteinG > macroTargets(2500, 'fat_loss', 60).proteinG);
  });
});

describe('ageFromBirthDate', () => {
  test('não conta o aniversário que ainda não chegou', () => {
    assert.equal(ageFromBirthDate('1990-12-31', new Date('2026-06-15T00:00:00Z')), 35);
  });

  test('conta o aniversário já passado', () => {
    assert.equal(ageFromBirthDate('1990-01-01', new Date('2026-06-15T00:00:00Z')), 36);
  });

  test('trata o próprio dia do aniversário', () => {
    assert.equal(ageFromBirthDate('1990-06-15', new Date('2026-06-15T00:00:00Z')), 36);
  });
});

describe('bodyMassIndex', () => {
  test('calcula com uma casa decimal', () => {
    assert.equal(bodyMassIndex(70, 175), 22.9);
  });

  test('classifica nas faixas da OMS', () => {
    assert.equal(bmiBand(17), 'abaixo do peso');
    assert.equal(bmiBand(22), 'peso normal');
    assert.equal(bmiBand(27), 'sobrepeso');
    assert.equal(bmiBand(32), 'obesidade grau I');
    assert.equal(bmiBand(45), 'obesidade grau III');
  });
});
