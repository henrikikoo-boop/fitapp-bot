import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pickCandidates, normalizeExerciseName } from './exercises.js';
import type { Exercise } from '../repos/exercises.js';

function fakeExercise(overrides: Partial<Exercise>): Exercise {
  return {
    id: overrides.id ?? 'id',
    sourceCode: 'fitapp-core',
    externalCode: overrides.externalCode ?? 'ex',
    name: overrides.name ?? 'Exercício',
    aliases: [],
    movementPattern: 'squat',
    primaryMuscle: overrides.primaryMuscle ?? 'chest',
    secondaryMuscles: [],
    equipment: [],
    difficulty: 'beginner',
    unilateral: false,
    compound: false,
    contraindicationTags: [],
    techniqueRequirements: [],
    instructions: 'x',
    alternatives: [],
    imageUrl: null,
    videoUrl: null,
    ...overrides,
  };
}

describe('pickCandidates', () => {
  test('cobre cada grupo muscular pedido em vez de deixar um grupo afogar os outros', () => {
    const pool = [
      ...Array.from({ length: 10 }, (_, i) => fakeExercise({ id: `chest-${i}`, primaryMuscle: 'chest' })),
      fakeExercise({ id: 'back-1', primaryMuscle: 'lats' }),
      fakeExercise({ id: 'leg-1', primaryMuscle: 'quads' }),
    ];

    const picked = pickCandidates(pool, ['chest', 'lats', 'quads'], 2);

    assert.equal(picked.filter((e) => e.primaryMuscle === 'chest').length, 2);
    assert.equal(picked.filter((e) => e.primaryMuscle === 'lats').length, 1);
    assert.equal(picked.filter((e) => e.primaryMuscle === 'quads').length, 1);
  });

  test('não duplica um exercício que já apareceu num grupo anterior', () => {
    const shared = fakeExercise({ id: 'shared', primaryMuscle: 'chest' });
    const picked = pickCandidates([shared], ['chest', 'chest'], 4);
    assert.equal(picked.length, 1);
  });

  test('grupo sem candidato no pool simplesmente não aparece no resultado', () => {
    const picked = pickCandidates([fakeExercise({ primaryMuscle: 'chest' })], ['glutes'], 4);
    assert.equal(picked.length, 0);
  });
});

describe('normalizeExerciseName', () => {
  test('remove acento e caixa pra comparar nomes', () => {
    assert.equal(normalizeExerciseName('Agachamento Livre'), 'agachamento livre');
    assert.equal(normalizeExerciseName('Supinação'), 'supinacao');
  });
});
