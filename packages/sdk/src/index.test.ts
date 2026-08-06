import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiClient, ApiError } from './index.js';

test('SDK injects auth and retries safe requests', async () => {
  let calls = 0;
  const client = new ApiClient({
    baseUrl: 'https://api.example.test/api',
    auth: { getAccessToken: async () => 'token' },
    fetch: async (_input, init) => {
      calls++;
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer token');
      return new Response(calls === 1 ? JSON.stringify({ error: 'temporário' }) : JSON.stringify({ ok: true }), {
        status: calls === 1 ? 503 : 200,
        headers: { 'content-type': 'application/json' },
      });
    },
    maxRetries: 1,
  });

  assert.deepEqual(await client.request('/health'), { ok: true });
  assert.equal(calls, 2);
});

test('SDK does not retry a mutation unless it is explicitly idempotent', async () => {
  const client = new ApiClient({
    baseUrl: 'https://api.example.test/api',
    fetch: async () => new Response(JSON.stringify({ error: 'falhou' }), { status: 503 }),
    maxRetries: 2,
  });
  await assert.rejects(() => client.request('/agenda', { method: 'POST', body: '{}' }), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 503);
    return true;
  });
});

test('typed SDK methods refresh once after an expired access token', async () => {
  let calls = 0;
  let refreshes = 0;
  const client = new ApiClient({
    baseUrl: 'https://api.example.test/v1',
    auth: {
      getAccessToken: async () => (refreshes ? 'new-token' : 'old-token'),
      refreshAccessToken: async () => {
        refreshes++;
        return 'new-token';
      },
    },
    fetch: async (_input, init) => {
      calls++;
      const authorization = new Headers(init?.headers).get('authorization');
      if (calls === 1) {
        assert.equal(authorization, 'Bearer old-token');
        return new Response(JSON.stringify({ error: 'sessão expirada', code: 'unauthorized' }), { status: 401 });
      }
      assert.equal(authorization, 'Bearer new-token');
      return new Response(JSON.stringify({
        coach: {
          id: '11111111-1111-4111-8111-111111111111',
          full_name: 'Coach',
          email: 'coach@example.test',
          phone: null,
          professional_reg: null,
          profession: null,
          timezone: 'UTC',
          locale: 'pt-BR',
          seat_limit: 10,
          onboarded_at: null,
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    maxRetries: 0,
  });

  const profile = await client.getProfile();
  assert.equal(profile.coach.email, 'coach@example.test');
  assert.equal(refreshes, 1);
  assert.equal(calls, 2);
});

test('typed check-in mutation carries operation metadata and is retry-safe', async () => {
  const client = new ApiClient({
    baseUrl: 'https://api.example.test/v1',
    fetch: async (_input, init) => {
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('x-operation-id'), 'operation-123');
      return new Response(JSON.stringify({
        checkin: {
          id: '22222222-2222-4222-8222-222222222222',
          student_id: '33333333-3333-4333-8333-333333333333',
          kind: 'daily',
          reference_date: '2026-08-03',
          diet_adherence_pct: null,
          workout_completed: null,
          weight_kg: 82,
          sleep_hours: null,
          water_liters: null,
          energy_level: null,
          mood: null,
          notes: null,
          created_at: '2026-08-03T00:00:00.000Z',
        },
        idempotency: { operationId: 'operation-123' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });

  const result = await client.checkIn('33333333-3333-4333-8333-333333333333', {
    referenceDate: '2026-08-03',
    weightKg: 82,
  }, { operationId: 'operation-123' });
  assert.equal(result.idempotency.operationId, 'operation-123');
});

test('mobile SDK exposes entitlement and public invite preview contracts', async () => {
  const client = new ApiClient({
    baseUrl: 'https://api.example.test/v1',
    fetch: async (input) => {
      const url = String(input);
      if (url.endsWith('/entitlement')) {
        return new Response(JSON.stringify({ entitlement: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ invite: { kind: 'student_invite', expires_at: '2026-08-10T00:00:00.000Z' } }), { status: 200 });
    },
  });
  assert.equal((await client.getEntitlement()).entitlement, null);
  assert.equal((await client.previewInvite('ABCD2345')).invite.kind, 'student_invite');
});
