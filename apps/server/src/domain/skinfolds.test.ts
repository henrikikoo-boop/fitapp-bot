import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ageAtDate, calculatePollock7 } from './skinfolds.js';

describe('Pollock 7', () => {
  test('soma os sete pontos e calcula gordura masculina com Siri', () => {
    const result = calculatePollock7({
      chestMm: 10,
      midaxillaryMm: 10,
      tricepsMm: 10,
      subscapularMm: 10,
      abdominalMm: 10,
      suprailiacMm: 10,
      thighMm: 10,
      ageYears: 30,
      sex: 'male',
    });

    assert.equal(result.sum7Mm, 70);
    assert.equal(result.bodyDensity, 1.0756);
    assert.equal(result.estimatedBodyFatPct, 10.2);
  });

  test('usa o coeficiente feminino e calcula idade na data da coleta', () => {
    const result = calculatePollock7({
      chestMm: 20,
      midaxillaryMm: 20,
      tricepsMm: 20,
      subscapularMm: 20,
      abdominalMm: 20,
      suprailiacMm: 20,
      thighMm: 20,
      ageYears: 29,
      sex: 'female',
    });

    assert.equal(result.sum7Mm, 140);
    assert.equal(ageAtDate('1996-08-03', new Date('2026-08-02T12:00:00Z')), 29);
    assert.equal(ageAtDate('1996-08-02', new Date('2026-08-02T12:00:00Z')), 30);
  });

  test('recusa idade fora do domínio da equação', () => {
    assert.throws(
      () => calculatePollock7({
        chestMm: 10,
        midaxillaryMm: 10,
        tricepsMm: 10,
        subscapularMm: 10,
        abdominalMm: 10,
        suprailiacMm: 10,
        thighMm: 10,
        ageYears: 9,
        sex: 'male',
      }),
      /idade para Pollock 7/,
    );
  });
});
