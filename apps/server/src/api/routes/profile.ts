import type { FastifyInstance } from 'fastify';
import type { AuthenticatedRequest } from '../auth.js';

export function registerProfileRoutes(api: FastifyInstance): void {
  api.get('/me', async (request: AuthenticatedRequest) => ({ coach: request.coach }));
}
