import Stripe from 'stripe';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { db, unwrap, unwrapMaybe, type Coach } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import {
  applyCoupon,
  normalizeCouponCode,
  validateCoupon,
  type CouponDefinition,
} from './coupons.js';

const commercialStripe = config.STRIPE_SECRET_KEY
  ? new Stripe(config.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' })
  : null;

type CatalogPlan = {
  id: string;
  code: string;
  audience: 'student' | 'professional';
  name: string;
  price_cents: number;
  stripe_price_id: string | null;
  trial_eligible: boolean;
  trial_days: number;
};

type CouponRow = CouponDefinition & {
  id: string;
  campaign_id: string;
};

function requireStripe(): Stripe {
  if (!commercialStripe) throw new DomainError('Pagamentos não estão configurados.');
  return commercialStripe;
}

async function loadProfessionalPlan(code: string): Promise<CatalogPlan> {
  const plan = unwrapMaybe<CatalogPlan>(
    await db.from('billing_plans')
      .select('id, code, audience, name, price_cents, stripe_price_id, trial_eligible, trial_days')
      .eq('code', code).eq('active', true).maybeSingle(),
  );
  if (!plan || plan.audience !== 'professional') throw new DomainError('Plano profissional indisponível.');
  if (!plan.stripe_price_id) throw new DomainError('Este plano ainda não está configurado para cobrança.');
  return plan;
}

async function loadCoupon(code: string, owner: { role: 'professional'; id: string }): Promise<CouponRow | null> {
  const normalized = normalizeCouponCode(code);
  const row = unwrapMaybe<Record<string, unknown>>(
    await db.from('billing_coupons')
      .select('id, code, percentage, active, starts_at, expires_at, max_redemptions, used_count, assigned_coach_id, stacking_allowed, campaign_id')
      .eq('code', normalized).maybeSingle(),
  );
  if (!row) return null;
  const campaign = unwrapMaybe<Record<string, unknown>>(
    await db.from('billing_coupon_campaigns')
      .select('active, starts_at, ends_at, max_redemptions, used_count')
      .eq('id', String(row.campaign_id)).maybeSingle(),
  );
  return {
    id: String(row.id), campaign_id: String(row.campaign_id), code: String(row.code),
    percentage: Number(row.percentage), active: Boolean(row.active),
    startsAt: row.starts_at ? String(row.starts_at) : undefined,
    expiresAt: row.expires_at ? String(row.expires_at) : undefined,
    maxRedemptions: Number(row.max_redemptions), usedRedemptions: Number(row.used_count),
    assignedTo: row.assigned_coach_id ? { role: 'professional', id: String(row.assigned_coach_id) } : undefined,
    stackingAllowed: Boolean(row.stacking_allowed),
    campaignActive: campaign ? Boolean(campaign.active) : false,
    campaignStartsAt: campaign?.starts_at ? String(campaign.starts_at) : undefined,
    campaignEndsAt: campaign?.ends_at ? String(campaign.ends_at) : undefined,
    campaignMaxRedemptions: campaign ? Number(campaign.max_redemptions) : undefined,
    campaignUsedRedemptions: campaign ? Number(campaign.used_count) : undefined,
  };
}

export async function previewProfessionalCheckout(
  coachId: string,
  planCode: string,
  couponCode?: string,
): Promise<{ plan: CatalogPlan; coupon: { code: string; percentage: number } | null; grossAmountCents: number; discountCents: number; netAmountCents: number }> {
  const plan = await loadProfessionalPlan(planCode);
  if (!couponCode?.trim()) return { plan, coupon: null, grossAmountCents: plan.price_cents, discountCents: 0, netAmountCents: plan.price_cents };
  const coupon = await loadCoupon(couponCode, { role: 'professional', id: coachId });
  if (!coupon) throw new DomainError('Cupom não encontrado.');
  const validation = validateCoupon(coupon, { owner: { role: 'professional', id: coachId } });
  if (!validation.valid) throw new DomainError(`Cupom inválido: ${validation.reason}.`);
  const amount = applyCoupon(plan.price_cents, validation.percentage);
  return { plan, coupon: { code: validation.normalizedCode, percentage: validation.percentage }, ...amount };
}

export async function createProfessionalCheckoutSession(
  coach: Coach,
  planCode: string,
  successUrl: string,
  cancelUrl: string,
  couponCode?: string,
): Promise<string> {
  const s = requireStripe();
  const account = unwrapMaybe<{ stripe_account_id: string; charges_enabled: boolean; payouts_enabled: boolean }>(
    await db.from('billing_connected_accounts').select('stripe_account_id, charges_enabled, payouts_enabled').eq('coach_id', coach.id).maybeSingle(),
  );
  if (!account?.charges_enabled || !account.payouts_enabled) {
    throw new DomainError('Conclua o cadastro de recebimento antes de vender um plano.');
  }
  const preview = await previewProfessionalCheckout(coach.id, planCode, couponCode);
  const orderId = randomUUID();
  let stripeCoupon: Stripe.Coupon | null = null;
  if (preview.coupon) {
    stripeCoupon = await s.coupons.create({
      percent_off: preview.coupon.percentage,
      duration: 'once',
      name: `Cadia ${preview.coupon.code}`,
      metadata: { billing_order_id: orderId, coupon_code: preview.coupon.code },
    }, { idempotencyKey: `cadia:checkout-coupon:${orderId}` });
  }

  try {
    const session = await s.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: preview.plan.stripe_price_id!, quantity: 1 }],
      ...(stripeCoupon ? { discounts: [{ coupon: stripeCoupon.id }] } : {}),
      client_reference_id: coach.id,
      ...(coach.email ? { customer_email: coach.email } : {}),
      success_url: successUrl,
      cancel_url: cancelUrl,
      locale: 'pt-BR',
      subscription_data: {
        application_fee_percent: config.STRIPE_CONNECT_APPLICATION_FEE_PERCENT,
        transfer_data: { destination: account.stripe_account_id },
        metadata: { coach_id: coach.id, plan_code: preview.plan.code, order_id: orderId },
      },
      metadata: {
        coach_id: coach.id, plan_code: preview.plan.code, order_id: orderId,
        ...(preview.coupon ? { coupon_code: preview.coupon.code } : {}),
      },
    });
    if (!session.url) throw new DomainError('Não consegui abrir o checkout. Tente de novo.');
    unwrap(await db.from('billing_orders').insert({
      id: orderId, coach_id: coach.id, plan_id: preview.plan.id,
      stripe_checkout_session_id: session.id, status: 'pending',
      gross_amount_cents: preview.grossAmountCents, discount_cents: preview.discountCents,
      net_amount_cents: preview.netAmountCents,
      metadata: { coupon_code: preview.coupon?.code ?? null },
    }).select('id').single());
    return session.url;
  } catch (err) {
    if (stripeCoupon) await s.coupons.del(stripeCoupon.id).catch(() => undefined);
    throw err;
  }
}

export async function createConnectOnboarding(coachId: string, refreshUrl: string, returnUrl: string): Promise<string> {
  const s = requireStripe();
  const existing = unwrapMaybe<{ stripe_account_id: string }>(
    await db.from('billing_connected_accounts').select('stripe_account_id').eq('coach_id', coachId).maybeSingle(),
  );
  const accountId = existing?.stripe_account_id ?? (await s.accounts.create({
    type: 'express', capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    metadata: { coach_id: coachId },
  })).id;
  unwrap(await db.from('billing_connected_accounts').upsert({ coach_id: coachId, stripe_account_id: accountId, updated_at: new Date().toISOString() }, { onConflict: 'coach_id' }).select('id').single());
  const link = await s.accountLinks.create({ account: accountId, refresh_url: refreshUrl, return_url: returnUrl, type: 'account_onboarding' });
  return link.url;
}

export async function refreshConnectAccount(coachId: string): Promise<Record<string, unknown> | null> {
  const s = requireStripe();
  const local = unwrapMaybe<{ stripe_account_id: string }>(await db.from('billing_connected_accounts').select('stripe_account_id').eq('coach_id', coachId).maybeSingle());
  if (!local) return null;
  const account = await s.accounts.retrieve(local.stripe_account_id);
  if (account.deleted) return null;
  const values = {
    details_submitted: account.details_submitted, charges_enabled: account.charges_enabled,
    payouts_enabled: account.payouts_enabled, requirements: account.requirements ?? {}, updated_at: new Date().toISOString(),
  };
  return unwrap<Record<string, unknown>>(await db.from('billing_connected_accounts').update(values).eq('coach_id', coachId).select('*').single());
}

export async function grantProfessionalTrial(coachId: string, planCode = 'professional_top') {
  return unwrap(await db.rpc('billing_grant_trial', { p_plan_code: planCode, p_coach_id: coachId, p_student_id: null, p_identity_key: `professional:${coachId}:${planCode}` }));
}

export async function expireTrials(): Promise<number> {
  return unwrap<number>(await db.rpc('billing_expire_trials'));
}

export async function redeemCouponForOrder(args: { couponId: string; coachId: string; orderId: string; grossAmountCents: number; discountCents: number }) {
  return unwrap(await db.rpc('billing_redeem_coupon', {
    p_coupon_id: args.couponId, p_student_id: null, p_coach_id: args.coachId,
    p_order_id: args.orderId, p_idempotency_key: `coupon:${args.orderId}`,
    p_gross_amount_cents: args.grossAmountCents, p_discount_cents: args.discountCents,
  }));
}

export async function recordLedgerEntry(args: {
  coachId?: string | null;
  studentId?: string | null;
  orderId?: string | null;
  entryType: string;
  amountCents: number;
  idempotencyKey: string;
  stripeEventId?: string;
  stripeObjectId?: string;
  metadata?: Record<string, unknown>;
}) {
  return unwrap(await db.rpc('billing_record_ledger_entry', {
    p_coach_id: args.coachId ?? null,
    p_student_id: args.studentId ?? null,
    p_order_id: args.orderId ?? null,
    p_entry_type: args.entryType,
    p_amount_cents: args.amountCents,
    p_idempotency_key: args.idempotencyKey,
    p_stripe_event_id: args.stripeEventId ?? null,
    p_stripe_object_id: args.stripeObjectId ?? null,
    p_metadata: args.metadata ?? {},
  }));
}

export async function redeemProfessionalOrderCoupon(orderId: string, coachId: string, couponCode: string | undefined, grossAmountCents: number, discountCents: number) {
  if (!couponCode) return;
  const coupon = unwrapMaybe<{ id: string }>(await db.from('billing_coupons').select('id').eq('code', normalizeCouponCode(couponCode)).maybeSingle());
  if (!coupon) throw new DomainError('Cupom do checkout não foi encontrado.');
  await redeemCouponForOrder({ couponId: coupon.id, coachId, orderId, grossAmountCents, discountCents });
}

export async function recordProfessionalInvoiceLedger(args: {
  subscriptionId: string;
  invoiceId: string;
  eventId: string;
  amountCents: number;
}) {
  if (args.amountCents <= 0) return;
  const order = unwrapMaybe<{ id: string; coach_id: string | null }>(await db.from('billing_orders').select('id, coach_id').eq('stripe_subscription_id', args.subscriptionId).maybeSingle());
  if (!order?.coach_id) return;
  const commission = Math.floor((args.amountCents * config.STRIPE_CONNECT_APPLICATION_FEE_PERCENT) / 100);
  await recordLedgerEntry({ coachId: order.coach_id, orderId: order.id, entryType: 'sale', amountCents: args.amountCents, idempotencyKey: `sale:invoice:${args.invoiceId}`, stripeEventId: args.eventId, stripeObjectId: args.invoiceId });
  if (commission > 0) await recordLedgerEntry({ coachId: order.coach_id, orderId: order.id, entryType: 'commission', amountCents: -commission, idempotencyKey: `commission:invoice:${args.invoiceId}`, stripeEventId: args.eventId, stripeObjectId: args.invoiceId });
}

export async function recordStripeAdjustment(args: {
  entryType: 'refund' | 'chargeback' | 'chargeback_reversal';
  amountCents: number;
  objectId: string;
  eventId: string;
  paymentIntentId?: string | null;
}) {
  if (args.amountCents <= 0) return;
  const payment = args.paymentIntentId
    ? unwrapMaybe<{ coach_id: string | null; stripe_subscription_id: string | null }>(await db.from('payments').select('coach_id, stripe_subscription_id').eq('stripe_payment_intent_id', args.paymentIntentId).maybeSingle())
    : null;
  if (!payment?.coach_id) return;
  const order = payment.stripe_subscription_id
    ? unwrapMaybe<{ id: string }>(await db.from('billing_orders').select('id').eq('stripe_subscription_id', payment.stripe_subscription_id).maybeSingle())
    : null;
  const signedAmount = args.entryType === 'chargeback_reversal' ? args.amountCents : -args.amountCents;
  await recordLedgerEntry({ coachId: payment.coach_id, orderId: order?.id, entryType: args.entryType, amountCents: signedAmount, idempotencyKey: `${args.entryType}:${args.objectId}`, stripeEventId: args.eventId, stripeObjectId: args.objectId });
}
