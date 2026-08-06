import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { formatDietPlan, formatWorkoutPlan, formatProgress } from './format.js';
import type { Plan } from '../lib/db.js';
import type { Measurement, SkinfoldAssessment } from '../lib/db.js';
import type { ProgressStats } from './progress.js';

function dietPlan(over: Partial<Plan> = {}): Plan {
  return {
    id: 'p1',
    student_id: 's1',
    kind: 'diet',
    status: 'active',
    version: 1,
    title: 'Plano alimentar - 1800 kcal',
    content: {
      meals: [
        {
          name: 'Café da manhã',
          time: '07:00',
          items: [{ food: 'Ovo mexido', qty: 2, unit: 'unidade', kcal: 140 }],
        },
      ],
      notes: 'Beba 2 litros de água.',
    },
    target_kcal: 1800,
    target_protein_g: 140,
    target_carbs_g: 180,
    target_fat_g: 60,
    created_by: 'coach',
    created_by_coach_id: null,
    ai_generation_id: null,
    approved_by_coach_id: null,
    approved_at: null,
    starts_on: null,
    ends_on: null,
    created_at: '2026-07-01T00:00:00Z',
    ...over,
  };
}

describe('formatDietPlan', () => {
  test('inclui título, alvos e itens', () => {
    const text = formatDietPlan(dietPlan());
    assert.match(text, /Plano alimentar - 1800 kcal/);
    assert.match(text, /1800 kcal/);
    assert.match(text, /Café da manhã/);
    assert.match(text, /2 unidade de Ovo mexido/);
    assert.match(text, /Beba 2 litros/);
  });

  test('não quebra com plano vazio', () => {
    const text = formatDietPlan(dietPlan({ content: {} }));
    assert.ok(text.includes('Plano alimentar'));
  });

  test('corta plano gigante sem partir uma linha ao meio', () => {
    const meals = Array.from({ length: 200 }, (_, i) => ({
      name: `Refeição ${i}`,
      items: [{ food: 'Arroz integral com feijão carioca', qty: 100, unit: 'g', kcal: 130 }],
    }));
    const text = formatDietPlan(dietPlan({ content: { meals } }));

    assert.ok(text.length < 4096, `mensagem com ${text.length} caracteres estoura o Telegram`);
    assert.match(text, /plano completo no painel/);
    // O corte cai numa quebra de linha, então nenhuma linha fica truncada.
    const lines = text.split('\n');
    assert.ok(lines.every((l) => !l.endsWith('de Arroz integral com feijão carioc')));
  });
});

describe('formatWorkoutPlan', () => {
  test('lista séries, repetições e descanso', () => {
    const text = formatWorkoutPlan(
      dietPlan({
        kind: 'workout',
        title: 'Treino ABC',
        content: {
          sessions: [
            {
              day: 'Treino A',
              focus: 'Peito',
              exercises: [{ name: 'Supino reto', sets: 4, reps: '8-10', rest_s: 90 }],
            },
          ],
        },
      }),
    );
    assert.match(text, /Treino A/);
    assert.match(text, /Supino reto — 4x8-10/);
    assert.match(text, /90s descanso/);
  });
});

describe('formatProgress', () => {
  const base: ProgressStats = {
    checkinCount: 12,
    adherenceRatePct: 40,
    avgDietAdherencePct: 78,
    workoutsCompleted: 9,
    weightChangeKg: -2.4,
    firstWeightKg: 80,
    lastWeightKg: 77.6,
    currentStreakDays: 4,
  };

  test('mostra os números principais', () => {
    const text = formatProgress(base, 30);
    assert.match(text, /12/);
    assert.match(text, /78%/);
    assert.match(text, /-2\.4 kg/);
    assert.match(text, /📉/);
  });

  test('usa seta de alta quando o peso sobe', () => {
    assert.match(formatProgress({ ...base, weightChangeKg: 1.2 }, 30), /📈/);
  });

  test('avisa quando não há peso registrado', () => {
    const text = formatProgress(
      { ...base, weightChangeKg: null, firstWeightKg: null, lastWeightKg: null },
      30,
    );
    assert.match(text, /sem registros de peso/i);
  });

  test('usa singular para um dia de sequência', () => {
    assert.match(formatProgress({ ...base, currentStreakDays: 1 }, 30), /1\* dia\b/);
  });

  test('inclui medidas antropométricas e composição corporal no /progresso', () => {
    const latest = {
      measured_at: '2026-08-01T12:00:00Z', weight_kg: 80, waist_cm: 90, hip_cm: 100, chest_cm: 102,
      arm_left_relaxed_cm: 32, arm_right_relaxed_cm: 33, thigh_left_cm: 58, thigh_right_cm: 59,
      calf_left_cm: 38, calf_right_cm: 39,
    } as Measurement;
    const previous = { ...latest, measured_at: '2026-07-01T12:00:00Z', weight_kg: 82, waist_cm: 94 } as Measurement;
    const skinfold = { measured_at: '2026-08-01T12:00:00Z', sum7_mm: 120, estimated_body_fat_pct: 20 } as SkinfoldAssessment;
    const text = formatProgress(base, 30, { latestMeasurement: latest, previousMeasurement: previous, latestSkinfold: skinfold });
    assert.match(text, /Medidas antropométricas/);
    assert.match(text, /Cintura: \*90 cm\* \(-4 cm\)/);
    assert.match(text, /Soma das 7 dobras: \*120 mm\*/);
    assert.match(text, /Massa gorda: \*16 kg\*/);
    assert.match(text, /Massa livre de gordura: \*64 kg\*/);
  });
});
