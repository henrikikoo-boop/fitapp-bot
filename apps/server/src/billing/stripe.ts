import Stripe from 'stripe';
import { config } from '../config.js';
import { db, unwrap, unwrapMaybe, type Student, type SubscriptionStatus } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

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
  const { error } = await db
    .from('stripe_events')
    .insert({ id: event.id, type: event.type, payload: event as unknown as object });

  if (error) {
    // 23505 = unique_violation: já processamos este evento.
    if ((error as { code?: string }).code === '23505') {
      logger.debug({ eventId: event.id }, 'evento do Stripe repetido; ignorando');
      return;
    }
    throw error;
  }

  try {
    await applyEvent(event);
    await db
      .from('stripe_events')
      .update({ processed_at: new Date().toISOString() })
      .eq('id', event.id);
  } catch (err) {
    await db
      .from('stripe_events')
      .update({ error: String(err).slice(0, 1000) })
      .eq('id', event.id);
    throw err;
  }
}

async function applyEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      await onCheckoutCompleted(session);
      break;
    }

    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription;
      await syncSubscription(sub);
      break;
    }

    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice;
      await recordInvoice(invoice);
      break;
    }

    default:
      logger.debug({ type: event.type }, 'evento do Stripe sem tratamento');
  }
}

async function onCheckoutCompleted(session: Stripe.Checkout.Session): Promise<void> {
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
        await db
          .from('students')
          .update({ profile: product.grants_profile, status: 'active' })
          .eq('id', studentId);
      }
    }
  }

  if (typeof session.customer === 'string' && session.subscription) {
    const s = requireStripe();
    const sub = await s.subscriptions.retrieve(
      typeof session.subscription === 'string' ? session.subscription : session.subscription.id,
    );
    await syncSubscription(sub);
  }
}

async function syncSubscription(sub: Stripe.Subscription): Promise<void> {
  const studentId = sub.metadata?.student_id ?? null;
  const coachId = sub.metadata?.coach_id ?? null;

  if (!studentId && !coachId) {
    logger.warn({ subscriptionId: sub.id }, 'assinatura sem dono identificado');
    return;
  }

  const productId = sub.metadata?.product_id ?? null;

  await db.from('subscriptions').upsert(
    {
      student_id: studentId,
      coach_id: coachId,
      product_id: productId,
      status: sub.status as SubscriptionStatus,
      stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
      stripe_subscription_id: sub.id,
      current_period_start: new Date(sub.current_period_start * 1000).toISOString(),
      current_period_end: new Date(sub.current_period_end * 1000).toISOString(),
      cancel_at_period_end: sub.cancel_at_period_end,
      canceled_at: sub.canceled_at ? new Date(sub.canceled_at * 1000).toISOString() : null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'stripe_subscription_id' },
  );

  // Assinatura encerrada rebaixa o aluno avulso para o perfil básico. Ele não
  // perde histórico — perde a geração por IA.
  if (studentId && !ENTITLED.includes(sub.status as SubscriptionStatus)) {
    const student = unwrap<{ profile: string }>(
      await db.from('students').select('profile').eq('id', studentId).single(),
    );
    if (student.profile === 'ai') {
      await db.from('students').update({ profile: 'basic' }).eq('id', studentId);
      logger.info({ studentId }, 'assinatura encerrada; perfil rebaixado para basic');
    }
  }
}

async function recordInvoice(invoice: Stripe.Invoice): Promise<void> {
  const subscriptionId =
    typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id;

  const local = subscriptionId
    ? unwrapMaybe<{ id: string; student_id: string | null; coach_id: string | null }>(
        await db
          .from('subscriptions')
          .select('id, student_id, coach_id')
          .eq('stripe_subscription_id', subscriptionId)
          .maybeSingle(),
      )
    : null;

  await db.from('payments').upsert(
    {
      subscription_id: local?.id ?? null,
      student_id: local?.student_id ?? null,
      coach_id: local?.coach_id ?? null,
      stripe_invoice_id: invoice.id,
      stripe_payment_intent_id:
        typeof invoice.payment_intent === 'string' ? invoice.payment_intent : null,
      amount_cents: invoice.amount_paid || invoice.amount_due,
      currency: invoice.currency,
      status: invoice.status ?? 'open',
      paid_at: invoice.status_transitions?.paid_at
        ? new Date(invoice.status_transitions.paid_at * 1000).toISOString()
        : null,
      invoice_url: invoice.hosted_invoice_url ?? null,
    },
    { onConflict: 'stripe_invoice_id' },
  );
}
