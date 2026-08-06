import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMobileRuntimeConfig } from './config.js';

test('mobile runtime config rejects missing public configuration and normalizes API URL', () => {
  assert.throws(() => createMobileRuntimeConfig({ role: 'student' }));
  const config = createMobileRuntimeConfig({
    role: 'coach',
    apiBaseUrl: 'https://api.example.test/',
    supabaseUrl: 'https://project.supabase.co',
    supabaseAnonKey: 'anon-key',
  });
  assert.equal(config.apiBaseUrl, 'https://api.example.test');
});
