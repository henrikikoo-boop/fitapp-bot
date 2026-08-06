import type { FastifyInstance } from 'fastify';
import { metrics } from '../observability/metrics.js';

/** Operational counters only; no request bodies, IDs, tokens or health data. */
export function registerMetricsRoute(app: FastifyInstance): void {
  app.get('/metrics', async (_request, reply) => {
    return reply.type('text/plain; version=0.0.4').send(metrics.prometheus());
  });
}
