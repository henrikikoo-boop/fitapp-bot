import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const migration = readFileSync(new URL('../../../../db/migrations/0021_operational_hardening.sql', import.meta.url), 'utf8');

test('operational migration is additive, RLS protected and provider/clinical-data free', () => {
  assert.match(migration, /add column if not exists idempotency_key/i);
  assert.match(migration, /create table if not exists public\.mobile_device_tokens/i);
  assert.match(migration, /create table if not exists public\.push_delivery_events/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /one_owner/i);
  assert.doesNotMatch(migration, /OPENROUTER_API_KEY|access_token|raw_response|prompt/i);
});
