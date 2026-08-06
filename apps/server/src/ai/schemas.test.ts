import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDietOutput, parseWorkoutOutput, sanitizeDietOutput } from './schemas.js';

test('AI diet output is structurally validated and model nutrition numbers are discarded', () => {
  const output = parseDietOutput({ title: 'Plano', meals: [
    { name: 'A', items: [{ food: 'Arroz', qty: 1, unit: 'porção', kcal: 999 }] },
    { name: 'B', items: [{ food: 'Feijão', qty: 1, unit: 'concha' }] },
    { name: 'C', items: [{ food: 'Fruta', qty: 1, unit: 'unidade' }] },
  ] });
  assert.equal('kcal' in sanitizeDietOutput(output).meals[0]!.items[0]!, false);
  assert.throws(() => parseDietOutput({ title: 'incompleto', meals: [] }));
});

test('AI workout output constrains exercise sets and sessions', () => {
  const output = parseWorkoutOutput({ title: 'Treino', sessions: [{ day: 'A', focus: 'Força', exercises: [{ name: 'Remada', sets: 3, reps: '8-10' }] }] });
  assert.equal(output.sessions[0]!.exercises[0]!.sets, 3);
  assert.throws(() => parseWorkoutOutput({ title: 'Treino', sessions: [{ day: 'A', focus: 'Força', exercises: [{ name: 'Remada', sets: 0, reps: '8' }] }] }));
});
