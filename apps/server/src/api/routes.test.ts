import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { registerApiRoutes } from './routes.js';
import { registerV1Routes } from './v1.js';
import { apiErrorSchema, healthResponseSchema } from '@fitapp/contracts';

describe('API resource route composition', () => {
  test('keeps the legacy /api namespace and authentication boundary', async () => {
    const app = Fastify();
    await registerApiRoutes(app);
    await app.ready();

    for (const route of [
      { method: 'GET' as const, url: '/api/me' },
      { method: 'GET' as const, url: '/api/students' },
      { method: 'GET' as const, url: '/api/students/:studentId' },
      { method: 'POST' as const, url: '/api/students/:studentId/plans/:kind' },
      { method: 'POST' as const, url: '/api/students/:studentId/ai/:kind/generate' },
      { method: 'PATCH' as const, url: '/api/plans/:planId' },
      { method: 'POST' as const, url: '/api/plans/:planId/approve' },
      { method: 'POST' as const, url: '/api/plans/:planId/reject' },
      { method: 'POST' as const, url: '/api/plans/:planId/publish' },
      { method: 'GET' as const, url: '/api/invites' },
      { method: 'GET' as const, url: '/api/billing/catalog' },
      { method: 'GET' as const, url: '/api/agenda' },
      { method: 'GET' as const, url: '/api/reports/advanced' },
      { method: 'GET' as const, url: '/api/finance/summary' },
      { method: 'GET' as const, url: '/api/finance/ai-costs' },
    ]) {
      assert.equal(app.hasRoute(route), true, `missing route ${route.method} ${route.url}`);
    }

    const response = await app.inject({ method: 'GET', url: '/api/me' });
    assert.equal(response.statusCode, 401);
    assert.equal(response.json<{ error: string }>().error, 'não autenticado');
    await app.close();
  });

  test('registers the additive v1 health and authorized resource surface', async () => {
    const app = Fastify();
    await registerV1Routes(app);
    await app.ready();

    for (const route of [
      { method: 'GET' as const, url: '/v1/health' },
      { method: 'GET' as const, url: '/v1/ready' },
      { method: 'GET' as const, url: '/v1/me' },
      { method: 'GET' as const, url: '/v1/students' },
      { method: 'GET' as const, url: '/v1/students/:studentId' },
      { method: 'GET' as const, url: '/v1/students/:studentId/tracking' },
      { method: 'POST' as const, url: '/v1/students/:studentId/check-ins' },
      { method: 'POST' as const, url: '/v1/sync/push' },
      { method: 'GET' as const, url: '/v1/sync/pull' },
      { method: 'GET' as const, url: '/v1/coach/summary' },
      { method: 'GET' as const, url: '/v1/coach/students' },
      { method: 'GET' as const, url: '/v1/coach/inbox' },
      { method: 'GET' as const, url: '/v1/coach/conversations/:conversationId' },
      { method: 'POST' as const, url: '/v1/coach/conversations/:conversationId/messages' },
      { method: 'GET' as const, url: '/v1/coach/reviews' },
      { method: 'PATCH' as const, url: '/v1/coach/reviews/:planId/status' },
      { method: 'POST' as const, url: '/v1/students/:studentId/ai/:kind/generate' },
      { method: 'GET' as const, url: '/v1/coach/notification-preferences' },
      { method: 'PATCH' as const, url: '/v1/coach/notification-preferences' },
      { method: 'PATCH' as const, url: '/v1/coach/notification-preferences/class-mode' },
      { method: 'GET' as const, url: '/v1/student/nutrition' },
      { method: 'POST' as const, url: '/v1/student/nutrition/actions' },
      { method: 'GET' as const, url: '/v1/student/tracking' },
      { method: 'POST' as const, url: '/v1/student/check-ins' },
      { method: 'POST' as const, url: '/v1/student/measurements' },
      { method: 'POST' as const, url: '/v1/student/sync/push' },
      { method: 'GET' as const, url: '/v1/student/progress-photos' },
      { method: 'POST' as const, url: '/v1/student/progress-photos/upload' },
      { method: 'DELETE' as const, url: '/v1/student/progress-photos/:photoId' },
      { method: 'GET' as const, url: '/v1/student/privacy' },
      { method: 'PATCH' as const, url: '/v1/student/privacy/consents' },
      { method: 'POST' as const, url: '/v1/student/privacy/export' },
      { method: 'DELETE' as const, url: '/v1/student/account' },
      { method: 'POST' as const, url: '/v1/student/devices' },
      { method: 'DELETE' as const, url: '/v1/student/devices/:deviceId' },
      { method: 'POST' as const, url: '/v1/devices' },
      { method: 'DELETE' as const, url: '/v1/devices/:deviceId' },
    ]) {
      assert.equal(app.hasRoute(route), true, `missing route ${route.method} ${route.url}`);
    }

    const health = await app.inject({ method: 'GET', url: '/v1/health' });
    assert.equal(health.statusCode, 200);
    assert.equal(healthResponseSchema.parse(health.json()).status, 'ok');

    const protectedResponse = await app.inject({ method: 'GET', url: '/v1/students' });
    assert.equal(protectedResponse.statusCode, 401);
    assert.equal(apiErrorSchema.parse(protectedResponse.json()).error, 'não autenticado');
    const coachProtectedResponse = await app.inject({ method: 'GET', url: '/v1/coach/summary' });
    assert.equal(coachProtectedResponse.statusCode, 401);
    assert.equal(apiErrorSchema.parse(coachProtectedResponse.json()).code, 'unauthorized');
    await app.close();
  });
});
