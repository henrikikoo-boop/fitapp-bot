import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, unwrap } from '../../lib/db.js';
import {
  createConnectOnboarding,
  createProfessionalCheckoutSession,
  grantProfessionalTrial,
  previewProfessionalCheckout,
  refreshConnectAccount,
} from '../../billing/commercial.js';
import type { AuthenticatedRequest } from '../auth.js';
import { sendError, urlSchema } from './shared.js';
import { metrics } from '../../observability/metrics.js';

export function registerBillingRoutes(api: FastifyInstance): void {
  api.get('/billing/catalog', async (_request, reply) => {
    try {
      return {
        plans: unwrap<Record<string, unknown>[]>(await db.from('billing_plans')
          .select('code, name, price_cents, currency, interval, trial_eligible, trial_days, stripe_price_id')
          .eq('audience', 'professional').eq('active', true).order('price_cents'))
          .map((plan) => ({ ...plan, available: Boolean(plan.stripe_price_id) })),
      };
    } catch (err) { return sendError(reply, err); }
  });

  api.get('/billing/connect', async (request: AuthenticatedRequest, reply) => {
    try {
      return { account: await refreshConnectAccount(request.coach!.id) };
    } catch (err) { return sendError(reply, err); }
  });

  api.post('/billing/connect/onboarding', async (request: AuthenticatedRequest, reply) => {
    try {
      const body = z.object({ refreshUrl: urlSchema, returnUrl: urlSchema }).parse(request.body);
      return { url: await createConnectOnboarding(request.coach!.id, body.refreshUrl, body.returnUrl) };
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'URLs inválidas', issues: err.issues });
      return sendError(reply, err);
    }
  });

  api.post('/billing/trial', async (request: AuthenticatedRequest, reply) => {
    try {
      const body = z.object({ planCode: z.literal('professional_top') }).default({ planCode: 'professional_top' }).parse(request.body ?? {});
      return reply.code(201).send({ trial: await grantProfessionalTrial(request.coach!.id, body.planCode) });
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'plano de trial inválido', issues: err.issues });
      return sendError(reply, err);
    }
  });

  api.post('/billing/coupon/preview', async (request: AuthenticatedRequest, reply) => {
    try {
      const body = z.object({ planCode: z.string().min(1), couponCode: z.string().trim().min(4).max(80) }).parse(request.body);
      return previewProfessionalCheckout(request.coach!.id, body.planCode, body.couponCode);
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'dados inválidos', issues: err.issues });
      return sendError(reply, err);
    }
  });

  api.post('/billing/checkout', async (request: AuthenticatedRequest, reply) => {
    try {
      metrics.increment('billing_checkout_requests_total');
      const body = z.object({ planCode: z.string().min(1), successUrl: urlSchema, cancelUrl: urlSchema, couponCode: z.string().trim().min(4).max(80).optional() }).parse(request.body);
      return { url: await createProfessionalCheckoutSession(request.coach!, body.planCode, body.successUrl, body.cancelUrl, body.couponCode) };
    } catch (err) {
      if (err instanceof z.ZodError) return reply.code(400).send({ error: 'dados inválidos', issues: err.issues });
      return sendError(reply, err);
    }
  });
}
