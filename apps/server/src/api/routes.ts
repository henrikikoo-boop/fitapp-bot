import type { FastifyInstance } from 'fastify';
import { requireCoach } from './auth.js';
import { registerAgendaRoutes } from './routes/agenda.js';
import { registerBillingRoutes } from './routes/billing.js';
import { registerFinanceRoutes } from './routes/finance.js';
import { registerInviteRoutes } from './routes/invites.js';
import { registerPlanRoutes } from './routes/plans.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerReportRoutes } from './routes/reports.js';
import { registerStudentRoutes } from './routes/students.js';

/** Composição única: cada recurso registra suas rotas no mesmo namespace legado. */
export async function registerApiRoutes(app: FastifyInstance): Promise<void> {
  app.register(async (api) => {
    api.addHook('preHandler', requireCoach);
    registerProfileRoutes(api);
    registerStudentRoutes(api);
    registerPlanRoutes(api);
    registerInviteRoutes(api);
    registerBillingRoutes(api);
    registerAgendaRoutes(api);
    registerReportRoutes(api);
    registerFinanceRoutes(api);
  }, { prefix: '/api' });
}
