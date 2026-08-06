import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBodyAssessmentOutput,
  sanitizeBodyAssessmentOutput,
  validateBodyAssessment,
  type SanitizedBodyAssessment,
} from './schemas.js';
import type { AiBodyAssessment } from '@fitapp/contracts';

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