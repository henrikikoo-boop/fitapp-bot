import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EVAL_DATASET } from './eval-dataset.js';
import {
  parseBodyAssessmentOutput, sanitizeBodyAssessmentOutput, validateBodyAssessment,
  parseMealPhotoOutput, sanitizeMealPhotoOutput, validateMealPhoto,
  parseSecondOpinionOutput, sanitizeSecondOpinionOutput, validateSecondOpinion,
} from './schemas.js';

const pipelines = {
  body_assessment: {
    run: (raw: unknown) => {
      const output = sanitizeBodyAssessmentOutput(parseBodyAssessmentOutput(raw));
      return { output, warnings: validateBodyAssessment(output) };
    },
  },
  meal_photo: {
    run: (raw: unknown) => {
      const output = sanitizeMealPhotoOutput(parseMealPhotoOutput(raw));
      return { output, warnings: validateMealPhoto(output) };
    },
  },
  second_opinion: {
    run: (raw: unknown) => {
      const output = sanitizeSecondOpinionOutput(parseSecondOpinionOutput(raw));
      return { output, warnings: validateSecondOpinion(output) };
    },
  },
} as const;

describe('eval dataset (Sprint 7)', () => {
  for (const entry of EVAL_DATASET) {
    test(`${entry.id} — ${entry.capability}`, () => {
      const pipeline = pipelines[entry.capability];
      const { output, warnings } = pipeline.run(entry.raw);

      if (entry.expect.warns) {
        assert.ok(warnings.length > 0, `esperava warnings, veio vazio: ${JSON.stringify(output)}`);
      } else {
        assert.equal(warnings.length, 0, `não esperava warnings: ${warnings.join('; ')}`);
      }

      for (const expected of entry.expect.warningsContain ?? []) {
        assert.ok(
          warnings.some((warning) => warning.includes(expected)),
          `faltou warning contendo "${expected}" em [${warnings.join(' | ')}]`,
        );
      }

      entry.expect.check?.(output);
    });
  }

  test('todos os casos do dataset têm expectativas coerentes', () => {
    const ids = new Set(EVAL_DATASET.map((entry) => entry.id));
    assert.equal(ids.size, EVAL_DATASET.length, 'ids do dataset precisam ser únicos');
  });
});