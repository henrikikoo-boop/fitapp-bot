import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBodyAssessmentOutput,
  sanitizeBodyAssessmentOutput,
  validateBodyAssessment,
  parseMealPhotoOutput,
  sanitizeMealPhotoOutput,
  validateMealPhoto,
  parseSecondOpinionOutput,
  sanitizeSecondOpinionOutput,
  validateSecondOpinion,
  type SanitizedBodyAssessment,
} from './schemas.js';
import type { AiBodyAssessment, AiMealPhoto, AiSecondOpinion } from '@fitapp/contracts';

const base: AiBodyAssessment = {
  estimated_body_fat_pct: 22.4,
  confidence: 'medium',
  suspicious_photo: false,
  red_flags: [],
  summary: 'Composição normal para o peso atual.',
};

describe('avaliação corporal por foto', () => {
  test('parse aceita percentual nulo (fotos insuficientes)', () => {
    const value = parseBodyAssessmentOutput({ ...base, estimated_body_fat_pct: null, suspicious_photo: true });
    assert.equal(value.estimated_body_fat_pct, null);
    assert.ok(value.suspicious_photo);
  });

  test('parse aplica defaults e rejeita violações de contrato', () => {
    const noConfidence = parseBodyAssessmentOutput({ ...base, confidence: undefined } as unknown as AiBodyAssessment);
    assert.equal(noConfidence.confidence, 'low');
    assert.throws(() => parseBodyAssessmentOutput({ ...base, estimated_body_fat_pct: 'muito' }));
    assert.throws(() => parseBodyAssessmentOutput({ ...base, confidence: 'certain' }));
    assert.throws(() => parseBodyAssessmentOutput({ ...base, summary: '' }));
  });

  test('sanitiza arredondando 1 decimal e garante o saneamento de campos', () => {
    const rounded = sanitizeBodyAssessmentOutput({ ...base, estimated_body_fat_pct: 22.44 });
    assert.equal(rounded.estimatedBodyFatPct, 22.4);
    const dirty = sanitizeBodyAssessmentOutput({
      ...base,
      invented_field: true,
    } as unknown as AiBodyAssessment);
    assert.deepEqual(Object.keys(dirty).sort(), [
      'confidence',
      'distributionNotes',
      'estimatedBodyFatPct',
      'postureNotes',
      'redFlags',
      'summary',
      'suspiciousPhoto',
    ]);
  });

  test('validate sinaliza baixa confiança e foto inadequada, mas não bloqueia', () => {
    assert.deepEqual(validateBodyAssessment(sanitizeBodyAssessmentOutput(base)), []);
    const low = sanitizeBodyAssessmentOutput({ ...base, confidence: 'low' });
    assert.ok(validateBodyAssessment(low).some((w) => /baixa/.test(w)));

    const warnings = validateBodyAssessment(
      sanitizeBodyAssessmentOutput({
        ...base,
        confidence: 'low',
        suspicious_photo: true,
        estimated_body_fat_pct: null,
      }),
    );
    assert.ok(warnings.some((w) => /foto/.test(w)), 'deve falar da foto inadequada');
    assert.ok(warnings.some((w) => /percentual/.test(w)), 'deve avisar sem percentual');
  });

  test('tipagem resultante é usável na renderização do bot', () => {
    const clean: SanitizedBodyAssessment = sanitizeBodyAssessmentOutput(base);
    assert.equal(typeof clean.summary, 'string');
    assert.ok(Array.isArray(clean.redFlags));
  });
});

const mealBase: AiMealPhoto = {
  detected_items: [
    { name: 'Arroz branco', estimated_portion: '1 concha média', confidence: 'medium' },
    { name: 'Frango grelhado', estimated_portion: '1 filé médio', confidence: 'high' },
  ],
  estimated_calories_lo: 520,
  estimated_calories_hi: 780,
  estimated_protein_g_lo: 32,
  estimated_protein_g_hi: 44,
  estimated_carbs_g_lo: 60,
  estimated_carbs_g_hi: 85,
  estimated_fat_g_lo: 10,
  estimated_fat_g_hi: 18,
  estimated_micronutrients: { fiber_g: 6, sodium_mg: 420 },
  uncertainty_reasons: [],
  moderation_flags: [],
  needs_clarification: false,
  summary: 'Refeição equilibrada, com fonte de proteína e carboidrato.',
};

describe('refeição por foto', () => {
  test('parse aceita contrato completo com faixas', () => {
    const value = parseMealPhotoOutput(mealBase);
    assert.equal(value.detected_items.length, 2);
    assert.ok(value.estimated_calories_hi > value.estimated_calories_lo);
  });

  test('faixa invertida (hi menor que lo) é normalizada no sanitize, nunca exibida ao aluno', () => {
    const inverted = parseMealPhotoOutput({ ...mealBase, estimated_calories_hi: 300 });
    assert.equal(inverted.estimated_calories_hi, 300);
    const clean = sanitizeMealPhotoOutput(inverted);
    assert.ok(clean.estimatedCalories.lo <= clean.estimatedCalories.hi);
    assert.equal(clean.estimatedCalories.lo, 300);
  });

  test('sanitize garante ordem lo<=hi e limites defensivos', () => {
    const clean = sanitizeMealPhotoOutput({ ...mealBase, estimated_calories_lo: 4000, estimated_calories_hi: 9000 });
    assert.ok(clean.estimatedCalories.lo <= clean.estimatedCalories.hi);
    assert.ok(clean.estimatedCalories.hi <= 5000);
    const empty = sanitizeMealPhotoOutput({ ...mealBase, detected_items: [{ name: 'x', estimated_portion: '1', confidence: 'low' }], needs_clarification: true });
    assert.equal(empty.needsClarification, true);
  });

  test('validate marca revisão para moderação, esclarecimento e confiança baixa', () => {
    assert.deepEqual(validateMealPhoto(sanitizeMealPhotoOutput(mealBase)), []);
    const warnings = validateMealPhoto(
      sanitizeMealPhotoOutput({
        ...mealBase,
        needs_clarification: true,
        moderation_flags: ['possível bebida alcoólica'],
        detected_items: [{ name: 'x', estimated_portion: '1', confidence: 'low' }],
      }),
    );
    assert.ok(warnings.some((w) => /ambígua|esclarecimento/.test(w)));
    assert.ok(warnings.some((w) => /moderação/.test(w)));
    assert.ok(warnings.some((w) => /confiança baixa/.test(w)));
  });
});

const opinionBase: AiSecondOpinion = {
  overall_assessment: 'on_track',
  strengths: ['Volume de proteína adequado ao objetivo'],
  concerns: [],
  suggested_adjustments: [],
  summary: 'Plano adequado; manter a rotina.',
};

describe('segunda opinião', () => {
  test('parse aceita veredito on_track sem nada a ajustar', () => {
    const value = parseSecondOpinionOutput(opinionBase);
    assert.equal(value.overall_assessment, 'on_track');
    assert.deepEqual(value.concerns, []);
  });

  test('parse rejeita veredito fora do contrato', () => {
    assert.throws(() => parseSecondOpinionOutput({ ...opinionBase, overall_assessment: 'perfect' }));
    assert.throws(() => parseSecondOpinionOutput({ ...opinionBase, summary: '' }));
  });

  test('sanitize mantém só o que o coach/aluno viu e capa listas', () => {
    const clean = sanitizeSecondOpinionOutput({
      ...opinionBase,
      overall_assessment: 'needs_tweaks',
      concerns: Array.from({ length: 12 }, (_, i) => `ponto ${i}`),
    });
    assert.equal(clean.overall, 'needs_tweaks');
    assert.equal(clean.concerns.length, 8);
  });

  test('validate bloqueia "concerning" para revisão humana', () => {
    assert.deepEqual(validateSecondOpinion(sanitizeSecondOpinionOutput(opinionBase)), []);
    const concerning = sanitizeSecondOpinionOutput({ ...opinionBase, overall_assessment: 'concerning' });
    const warnings = validateSecondOpinion(concerning);
    assert.ok(warnings.some((w) => /revis[ãa]o profissional/.test(w)));
  });
});