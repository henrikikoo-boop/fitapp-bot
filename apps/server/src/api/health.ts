import type { FastifyInstance } from 'fastify';
import { config, features } from '../config.js';

export interface HealthOptions {
  checkDatabase?: () => Promise<boolean>;
}

/** Public liveness/readiness contract. No credentials or provider details leak. */
export function registerHealthRoute(app: FastifyInstance, prefix = '', options: HealthOptions = {}): void {
  const safeFeatures = () => ({
    ai: features.ai,
    queue: features.queue,
    push: features.push,
    offlineSync: features.offlineSync,
  });

  app.get(`${prefix}/health`, async (_request, reply) => {
    reply.header('X-Release-Id', config.RELEASE_ID);
    return {
    status: 'ok' as const,
    features: safeFeatures(),
    version: process.env.npm_package_version ?? '0.1.0',
    releaseId: config.RELEASE_ID,
  };
  });

  app.get(`${prefix}/ready`, async (_request, reply) => {
    let database = true;
    if (options.checkDatabase) {
      try {
        database = await options.checkDatabase();
      } catch {
        database = false;
      }
    }
    const ready = database;
    reply.header('X-Release-Id', config.RELEASE_ID);
    if (!ready) reply.code(503);
    return {
      status: ready ? 'ready' as const : 'not_ready' as const,
      checks: { database },
      releaseId: config.RELEASE_ID,
    };
  });
}
