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
  assert.ok(gate.indexOf('if (!isWhisperConfigured()) throw new BillingProviderNotConfiguredError();') < gate.indexOf('return withProviderReservation'));
});
