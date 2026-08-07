import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Whisper boundary and billing contract remain explicit', () => {
  const adapter = readFileSync(new URL('./adapter.ts', import.meta.url), 'utf8');
  const gate = readFileSync(new URL('../billing/ai-gate.ts', import.meta.url), 'utf8');
  assert.match(adapter, /audio.length === 0/);
  assert.match(adapter, /WHISPER_MAX_BYTES/);
  assert.match(adapter, /WHISPER_ALLOWED_MIME_TYPES/);
  assert.match(adapter, /WHISPER_TIMEOUT_MS/);
  assert.match(adapter, /response.json/);
  assert.match(gate, /withWhisperReservation/);
  assert.match(gate, /provider_not_configured/);
  const configCheckIndex = gate.indexOf('if (!isWhisperConfigured()) throw new BillingProviderNotConfiguredError();');
  const reservationCallIndex = gate.indexOf('withProviderReservation(', configCheckIndex + 1);
  assert.ok(configCheckIndex >= 0 && reservationCallIndex > configCheckIndex);
});

test('Whisper transcribes through OpenRouter (openai/whisper-1), not local infra', () => {
  const adapter = readFileSync(new URL('./adapter.ts', import.meta.url), 'utf8');
  assert.match(adapter, /\/audio\/transcriptions/);
  assert.match(adapter, /OPENROUTER_API_KEY/);
  assert.match(adapter, /openai\/whisper-1/);
  assert.doesNotMatch(adapter, /WHISPER_API_ENDPOINT/);
  assert.doesNotMatch(adapter, /WHISPER_API_TOKEN/);
  const config = readFileSync(new URL('../config.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(config, /WHISPER_API_ENDPOINT/);
  assert.doesNotMatch(config, /whisper_api_token/);
});
