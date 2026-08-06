import Stripe from 'stripe';
import { config } from '../config.js';
import { db, unwrap, unwrapMaybe, type Student, type SubscriptionStatus } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import {
  recordProfessionalInvoiceLedger,
  recordStripeAdjustment,
  redeemProfessionalOrderCoupon,
} from './commercial.js';

export const stripe = config.STRIPE_SECRET_KEY
  ? new Stripe(config.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' })
  : null;

function requireStripe(): Stripe {
  if (!stripe) throw new DomainError('Pagamentos não estão configurados.');
  return stripe;
}

/** Estados em que o acesso pago continua liberado. */
const ENTITLED: SubscriptionStatus[] = ['active', 'trialing'];

export async function hasActiveSubscription(studentId: string): Promise<boolean> {
  const row = unwrapMaybe<{ status: SubscriptionStatus; current_period_end: string | null }>(
    await db
      .from('subscriptions')
      .select('status, current_period_end')
      .eq('student_id', studentId)
      .in('status', ENTITLED)
      .order('current_period_end', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  if (!row) return false;
  // past_due já foi filtrado; aqui só confirmamos que o período não venceu.
  if (row.current_period_end && new Date(row.current_period_end) < new Date()) return false;
  return true;
}

/**
 * Sessão de checkout para o aluno assinar.
 *
 * `client_reference_id` carrega o id do aluno até o webhook: é assim que
 * amarramos o pagamento à pessoa certa sem confiar em e-mail digitado.
 */
export async function createCheckoutSession(
  student: Student,
  productCode: string,
  successUrl: string,
  cancelUrl: string,
): Promise<string> {
  const s = requireStripe();

  const product = unwrapMaybe<{ id: string; stripe_price_id: string | null }>(
    await db
      .from('products')
      .select('id, stripe_price_id')
      .eq('code', productCode)
      .eq('active', true)
      .maybeSingle(),
  );
  if (!product?.stripe_price_id) {
    throw new DomainError('Esse plano não está disponível no momento.');
  }

  const session = await s.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: product.stripe_price_id, quantity: 1 }],
    client_reference_id: student.id,
    ...(student.email ? { customer_email: student.email } : {}),
    success_url: successUrl,
    cancel_url: cancelUrl,
    locale: 'pt-BR',
    subscription_data: { metadata: { student_id: student.id, product_id: product.id } },
    metadata: { student_id: student.id, product_id: product.id },
  });

  if (!session.url) throw new DomainError('Não consegui abrir o checkout. Tente de novo.');
  return session.url;
}

export async function createBillingPortalSession(
  stripeCustomerId: string,
  returnUrl: string,
): Promise<string> {
  const s = requireStripe();
  const session = await s.billingPortal.sessions.create({
    customer: stripeCustomerId,
    return_url: returnUrl,
  });
  return session.url;
}

export function constructWebhookEvent(rawBody: Buffer, signature: string): Stripe.Event {
  const s = requireStripe();
  if (!config.STRIPE_WEBHOOK_SECRET) throw new Error('STRIPE_WEBHOOK_SECRET ausente');
  return s.webhooks.constructEvent(rawBody, signature, config.STRIPE_WEBHOOK_SECRET);
}

/**
 * Processa um evento do Stripe.
 *
 * A Stripe reenvia eventos quando não recebe 2xx rápido, e a ordem de chegada
 * não é garantida. Por isso: gravamos o evento primeiro (chave primária = id
 * do evento, então reenvio colide e sai), e só então aplicamos o efeito.
 */
export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  const claimResult = await db.rpc('billing_claim_stripe_event', { p_event_id: event.id, p_type: event.type, p_payload: event as unknown as object, p_event_created_at: new Date(event.created * 1000).toISOString() }); if (claimResult.error) throw claimResult.error; const claim = Array.isArray(claimResult.data) ? claimResult.data[0] : claimResult.data; if (!claim?.claimed || !claim.claim_token) return; const claimToken = claim.claim_token;

  try {
    await applyEvent(event);
    const processed = await db.rpc('billing_mark_stripe_event_processed', { p_event_id: event.id, p_claim_token: claimToken }); if (processed.error || processed.data !== true) throw processed.error ?? new Error('Stripe event was not marked processed');
  } catch (err) {
    const failed = await db.rpc('billing_mark_stripe_event_failed', { p_event_id: event.id, p_claim_token: claimToken, p_error: err instanceof DomainError ? err.message.slice(0, 500) : 'stripe_event_processing_failed' }); if (failed.error) logger.error({ eventId: event.id, code: (failed.error as { code?: string }).code }, 'failed to persist Stripe failure state');
    throw err;
  }
}
async function applyEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      await onCheckoutCompleted(session, new Date(event.created * 1000));
      break;
    }

    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      await syncSubscription(sub, new Date(event.created * 1000));
      break;
    }

    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice;
      await recordInvoice(invoice, event.id);
      break;
    }

    case 'charge.refunded': {
      const charge = event.data.object as Stripe.Charge;
      await recordStripeAdjustment({ entryType: 'refund', amountCents: charge.amount_refunded, objectId: charge.id, eventId: event.id, paymentIntentId: typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id });
      break;
    }

    case 'charge.dispute.created': {
      const dispute = event.data.object as Stripe.Dispute;
      await recordStripeAdjustment({ entryType: 'chargeback', amountCents: dispute.amount, objectId: dispute.id, eventId: event.id, paymentIntentId: typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id });
      break;
    }

    case 'charge.dispute.closed': {
      const dispute = event.data.object as Stripe.Dispute;
      if (dispute.status === 'won') await recordStripeAdjustment({ entryType: 'chargeback_reversal', amountCents: dispute.amount, objectId: dispute.id, eventId: event.id, paymentIntentId: typeof dispute.payment_intent === 'string' ? dispute.payment_intent : dispute.payment_intent?.id });
      break;
    }

    default:
      logger.debug({ type: event.type }, 'evento do Stripe sem tratamento');
  }
}

async function onCheckoutCompleted(session: Stripe.Checkout.Session, eventCreatedAt = new Date()): Promise<void> {
  if (session.metadata?.plan_code && session.metadata.coach_id) {
    const orderId = session.metadata.order_id;
    const order = orderId
      ? unwrapMaybe<{ id: string; gross_amount_cents: number; discount_cents: number }>(await db.from('billing_orders').select('id, gross_amount_cents, discount_cents').eq('id', orderId).maybeSingle())
      : null;
    if (order) {
      unwrap(await db.from('billing_orders').update({ status: 'paid', stripe_subscription_id: typeof session.subscription === 'string' ? session.subscription : session.subscription?.id ?? null, updated_at: new Date().toISOString() }).eq('id', order.id).select('id').single());
      await redeemProfessionalOrderCoupon(order.id, session.metadata.coach_id, session.metadata.coupon_code, order.gross_amount_cents, order.discount_cents);
    }
    if (typeof session.subscription === 'string') {
      const s = requireStripe();
      await syncSubscription(await s.subscriptions.retrieve(session.subscription), eventCreatedAt);
    }
    return;
  }

  const studentId = session.client_reference_id ?? session.metadata?.student_id;
  if (!studentId) {
    logger.warn({ sessionId: session.id }, 'checkout sem student_id');
    return;
  }

  const productId = session.metadata?.product_id ?? null;

  // Promove o aluno ao perfil que o produto concede — é isto que libera a IA.
  if (productId) {
    const product = unwrapMaybe<{ grants_profile: string | null }>(
      await db.from('products').select('grants_profile').eq('id', productId).maybeSingle(),
    );
    if (product?.grants_profile) {
      // Aluno de professor não é rebaixado nem promovido por compra: o perfil
      // 'coached' vem do vínculo, não do pagamento.
      const student = unwrap<{ profile: string }>(
        await db.from('students').select('profile').eq('id', studentId).single(),
      );
      if (student.profile !== 'coached') {
        unwrap(await db
          .from('students')
          .update({ profile: product.grants_profile, status: 'active' })
          .eq('id', studentId)
          .select('id').single());
      }
    }
  }

  if (typeof session.customer === 'string' && session.subscription) {
    const s = requireStripe();
    const sub = await s.subscriptions.retrieve(
      typeof session.subscription === 'string' ? session.subscription : session.subscription.id,
    );
    await syncSubscription(sub, eventCreatedAt);
  }
}

async function syncCatalogSubscription(sub: Stripe.Subscription, eventCreatedAt: Date): Promise<void> {
  const coachId = sub.metadata?.coach_id;
  const planCode = sub.metadata?.plan_code;
  if (!coachId || !planCode) return;
  const plan = unwrapMaybe<{ id: string; trial_eligible: boolean }>(await db.from('billing_plans').select('id, trial_eligible').eq('code', planCode).eq('active', true).maybeSingle());
  if (!plan) throw new DomainError('Assinatura Stripe sem plano de catálogo.');
  const status = sub.status as SubscriptionStatus;
  const candidate = unwrapMaybe<{ id: string }>(await db.from('subscriptions').select('id').eq('stripe_subscription_id', sub.id).maybeSingle());
  const values = {
    coach_id: coachId, product_id: null, status, stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id ?? null,
    stripe_subscription_id: sub.id,
    ...(sub.current_period_start ? { current_period_start: new Date(sub.current_period_start * 1000).toISOString() } : {}),
    ...(sub.current_period_end ? { current_period_end: new Date(sub.current_period_end * 1000).toISOString() } : {}),
    ...(sub.trial_end ? { trial_ends_at: new Date(sub.trial_end * 1000).toISOString() } : {}),
    cancel_at_period_end: sub.cancel_at_period_end, stripe_event_created_at: eventCreatedAt.toISOString(), updated_at: new Date().toISOString(),
  };
  const local = candidate
    ? unwrap<{ id: string }>(await db.from('subscriptions').update(values).eq('id', candidate.id).select('id').single())
    : unwrap<{ id: string }>(await db.from('subscriptions').insert(values).select('id').single());
  if (sub.metadata?.order_id) {
    unwrap(await db.from('billing_orders').update({ stripe_subscription_id: sub.id, updated_at: new Date().toISOString() }).eq('id', sub.metadata.order_id).select('id').maybeSingle());
  }
  const entitlementStatus = status === 'trialing' ? 'trialing' : status === 'active' ? 'active' : status === 'past_due' ? 'past_due' : 'canceled';
  const endsAt = sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null;
  const entitlement = unwrapMaybe<{ id: string }>(await db.from('billing_entitlements').select('id').eq('source_subscription_id', local.id).maybeSingle());
  if (entitlement) {
    unwrap(await db.from('billing_entitlements').update({ plan_id: plan.id, coach_id: coachId, student_id: null, status: entitlementStatus, source: 'purchase', trial_id: null, starts_at: new Date((sub.current_period_start ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(), ends_at: endsAt, source_event_created_at: eventCreatedAt.toISOString(), updated_at: new Date().toISOString() }).eq('id', entitlement.id).select('id').single());
  } else if (['trialing', 'active', 'past_due'].includes(entitlementStatus)) {
    unwrap(await db.from('billing_entitlements').insert({ plan_id: plan.id, coach_id: coachId, status: entitlementStatus, source: 'purchase', starts_at: new Date((sub.current_period_start ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(), ends_at: endsAt, source_subscription_id: local.id, source_event_created_at: eventCreatedAt.toISOString() }).select('id').single());
  }
}

async function syncSubscription(sub: Stripe.Subscription, eventCreatedAt = new Date()): Promise<void> {
  if (sub.metadata?.coach_id && sub.metadata?.plan_code) {
    await syncCatalogSubscription(sub, eventCreatedAt);
    return;
  }
  const stripeCustomerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id ?? null;
  const stripePriceId = sub.items.data[0]?.price?.id ?? null;
  const metadataStudentId = sub.metadata?.student_id ?? null;
  const metadataCoachId = sub.metadata?.coach_id ?? null;
  const metadataProductId = sub.metadata?.product_id ?? null;
  let local = unwrapMaybe<{ id: string; student_id: string | null; coach_id: string | null; product_id: string | null; stripe_subscription_id: string | null; stripe_event_created_at: string | null }>(await db.from('subscriptions').select('id, student_id, coach_id, product_id, stripe_subscription_id, stripe_event_created_at').eq('stripe_subscription_id', sub.id).maybeSingle());
  let candidate = local;
  if (!candidate && stripeCustomerId) {
    const customerRows = unwrap<{ id: string; student_id: string | null; coach_id: string | null; product_id: string | null; stripe_subscription_id: string | null; stripe_event_created_at: string | null }[]>(await db.from('subscriptions').select('id, student_id, coach_id, product_id, stripe_subscription_id, stripe_event_created_at').eq('stripe_customer_id', stripeCustomerId).order('updated_at', { ascending: false }));
    if (stripePriceId) {
      const matchingProduct = unwrapMaybe<{ id: string }>(await db.from('products').select('id').eq('stripe_price_id', stripePriceId).maybeSingle());
      candidate = matchingProduct ? customerRows.find((row) => row.product_id === matchingProduct.id) ?? null : null;
    } else candidate = customerRows[0] ?? null;
  }
  const priceProduct = !metadataProductId && stripePriceId ? unwrapMaybe<{ id: string }>(await db.from('products').select('id').eq('stripe_price_id', stripePriceId).maybeSingle()) : null;
  const studentId = metadataStudentId ?? candidate?.student_id ?? null;
  const coachId = metadataCoachId ?? candidate?.coach_id ?? null;
  const productId = metadataProductId ?? candidate?.product_id ?? priceProduct?.id ?? null;
  if (!studentId && !coachId) { logger.warn({ subscriptionId: sub.id }, 'assinatura sem dono identificado'); return; }
  if (studentId && coachId) throw new DomainError('Assinatura Stripe com proprietários conflitantes.');
  if (candidate?.stripe_event_created_at && eventCreatedAt < new Date(candidate.stripe_event_created_at)) { logger.debug({ subscriptionId: sub.id }, 'evento Stripe antigo ignorado'); return; }
  const periodPayload = { ...(sub.current_period_start ? { current_period_start: new Date(sub.current_period_start * 1000).toISOString() } : {}), ...(sub.current_period_end ? { current_period_end: new Date(sub.current_period_end * 1000).toISOString() } : {}), ...(sub.trial_end ? { trial_ends_at: new Date(sub.trial_end * 1000).toISOString() } : {}), ...(sub.canceled_at ? { canceled_at: new Date(sub.canceled_at * 1000).toISOString() } : {}) };
  const values = { ...(studentId ? { student_id: studentId } : {}), ...(coachId ? { coach_id: coachId } : {}), ...(productId ? { product_id: productId } : {}), status: sub.status as SubscriptionStatus, ...(stripeCustomerId ? { stripe_customer_id: stripeCustomerId } : {}), stripe_subscription_id: sub.id, ...periodPayload, cancel_at_period_end: sub.cancel_at_period_end, stripe_event_created_at: eventCreatedAt.toISOString(), updated_at: new Date().toISOString() };
  if (candidate && (candidate.stripe_subscription_id === null || candidate.stripe_subscription_id === sub.id)) local = unwrap<{ id: string }>(await db.from('subscriptions').update(values).eq('id', candidate.id).select('id, student_id, coach_id, product_id, stripe_subscription_id, stripe_event_created_at').single()) as typeof candidate;
  else local = unwrap<{ id: string }>(await db.from('subscriptions').insert(values).select('id, student_id, coach_id, product_id, stripe_subscription_id, stripe_event_created_at').single()) as typeof candidate;
  unwrap(await db.from('payments').update({ subscription_id: local!.id, student_id: studentId, coach_id: coachId }).eq('stripe_subscription_id', sub.id).is('subscription_id', null).select('id'));
  const projection = await db.rpc('billing_sync_legacy_subscription', { p_subscription_id: local!.id, p_event_created_at: eventCreatedAt.toISOString() });
  if (projection.error || !projection.data) throw projection.error ?? new Error('legacy subscription projection failed');
  if (studentId && !ENTITLED.includes(sub.status as SubscriptionStatus)) {
    const student = unwrap<{ profile: string }>(await db.from('students').select('profile').eq('id', studentId).single());
    if (student.profile === 'ai') { unwrap(await db.from('students').update({ profile: 'basic' }).eq('id', studentId).select('id').single()); logger.info({ studentId }, 'assinatura encerrada; perfil rebaixado para basic'); }
  }
}
async function recordInvoice(invoice: Stripe.Invoice, eventId?: string): Promise<void> {
  const stripeSubscriptionId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id ?? null;
  const stripeCustomerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id ?? null;
  const local = stripeSubscriptionId
    ? unwrapMaybe<{ id: string; student_id: string | null; coach_id: string | null }>(await db.from('subscriptions').select('id, student_id, coach_id').eq('stripe_subscription_id', stripeSubscriptionId).maybeSingle())
    : stripeCustomerId
      ? unwrapMaybe<{ id: string; student_id: string | null; coach_id: string | null }>(await db.from('subscriptions').select('id, student_id, coach_id').eq('stripe_customer_id', stripeCustomerId).order('updated_at', { ascending: false }).limit(1).maybeSingle())
      : null;
  unwrap(await db.from('payments').upsert({
    subscription_id: local?.id ?? null, student_id: local?.student_id ?? null, coach_id: local?.coach_id ?? null,
    stripe_subscription_id: stripeSubscriptionId, stripe_invoice_id: invoice.id,
    stripe_payment_intent_id: typeof invoice.payment_intent === 'string' ? invoice.payment_intent : invoice.payment_intent?.id ?? null,
    amount_cents: invoice.amount_paid || invoice.amount_due, currency: invoice.currency, status: invoice.status ?? 'open',
    paid_at: invoice.status_transitions?.paid_at ? new Date(invoice.status_transitions.paid_at * 1000).toISOString() : null,
    invoice_url: invoice.hosted_invoice_url ?? null,
  }, { onConflict: 'stripe_invoice_id' }).select('id').single());
  if (invoice.status === 'paid' && stripeSubscriptionId && eventId) {
    await recordProfessionalInvoiceLedger({ subscriptionId: stripeSubscriptionId, invoiceId: invoice.id, eventId, amountCents: invoice.amount_paid || invoice.amount_due });
  }
}
