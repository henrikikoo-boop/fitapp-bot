import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

/**
 * These tests exercise the composed Fastify application when a test Supabase
 * configuration is supplied. They intentionally do not call real Telegram,
 * Evolution, Stripe or Supabase providers.
 */
const configured = Boolean(
  process.env.PUBLIC_URL && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);

describe('composed API smoke coverage', { skip: configured ? false : 'SUPABASE_URL/PUBLIC_URL não configurados; smoke E2E pulado' }, () => {
  test('health, metrics and auth error envelopes', async () => {
    const { buildServer } = await import('./server.js');
    const app = await buildServer();
    try {
      const health = await app.inject({ method: 'GET', url: '/health' });
      assert.equal(health.statusCode, 200);
      const metrics = await app.inject({ method: 'GET', url: '/metrics' });
      assert.equal(metrics.statusCode, 200);
      const unauthenticated = await app.inject({ method: 'GET', url: '/v1/me' });
      assert.equal(unauthenticated.statusCode, 401);
      assert.equal(unauthenticated.json<{ code: string }>().code, 'unauthorized');
    } finally {
      await app.close();
    }
  });

  test('rejects invalid Telegram and Evolution webhook credentials', async () => {
    const { buildServer } = await import('./server.js');
    const app = await buildServer();
    try {
      if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_WEBHOOK_SECRET) {
        const telegram = await app.inject({ method: 'POST', url: '/webhooks/telegram', payload: { update_id: 1 } });
        assert.equal(telegram.statusCode, 401);
      }
      if (process.env.EVOLUTION_API_URL && process.env.EVOLUTION_API_KEY && process.env.EVOLUTION_INSTANCE) {
        const evolution = await app.inject({ method: 'POST', url: '/webhooks/evolution', payload: { event: 'messages.upsert' } });
        assert.equal(evolution.statusCode, 401);
      }
    } finally {
      await app.close();
    }
  });
});
