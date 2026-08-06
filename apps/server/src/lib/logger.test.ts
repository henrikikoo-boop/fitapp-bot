import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REDACT_PATHS, serializeOperationalError } from './logger.js';

test('operational logger redacts provider credentials and request bodies', () => {
  for (const path of [
    'req.headers.authorization',
    'req.headers.apikey',
    'req.headers["x-evolution-secret"]',
    'req.body',
    '*.token',
    '*.apiKey',
  ]) {
    assert.ok(REDACT_PATHS.includes(path), `redaction missing for ${path}`);
  }
});

test('error serializer does not export provider messages or stacks', () => {
  assert.deepEqual(serializeOperationalError({ name: 'ProviderError', code: 'E_PROVIDER', message: 'clinical prompt', stack: 'secret' }), {
    name: 'ProviderError', code: 'E_PROVIDER',
  });
});
