import { config, features } from '../config.js';
import { db, unwrap, unwrapMaybe, type Student, type StudentProfile } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { createBillingPortalSession, createCheckoutSession, hasActiveSubscription } from './stripe.js';

export interface Product {
  id: string;
  code: string;
  name: string;
  description: string | null;
  amount_cents: number;
  currency: string;
  interval: string;
  grants_profile: StudentProfile | null;
  stripe_price_id: string | null;
}

/** Planos oferecidos ao aluno pelo bot (produtos de coach não entram). */
export async function listStudentProducts(): Promise<Product[]> {
  return unwrap<Product[]>(
    await db
      .from('products')
      .select('*')
      .eq('active', true)
      .not('grants_profile', 'is', null)
      .order('amount_cents', { ascending: true }),
  );
}

export function formatPrice(cents: number, currency = 'brl'): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: currency.toUpperCase(),
  });
}

/**
 * Monta o link de pagamento para o aluno.
 *
 * Aluno com professor não assina por aqui: quem paga pela carteira é o coach.
 * Deixar essa porta aberta criaria cobrança duplicada e um aluno pagando por
 * um recurso que o vínculo dele já bloqueia.
 */
export async function buildCheckoutLink(student: Student, productCode: string): Promise<string> {
  if (!features.stripe) {
    throw new DomainError('Os pagamentos ainda não estão ativos. Fale com o suporte.');
  }
  if (student.profile === 'coached') {
    throw new DomainError(
      'Você é acompanhado por um professor — a assinatura fica por conta dele. ' +
        'Fale com ele se quiser mudar de plano.',
    );
  }

  const base = config.WEB_APP_URL ?? config.PUBLIC_URL;
  return createCheckoutSession(
    student,
    productCode,
    `${base}/assinatura/sucesso`,
    `${base}/assinatura/cancelado`,
  );
}

/**
 * Link do portal de cobrança da Stripe.
 *
 * Devolve null quando o aluno nunca teve assinatura — não é erro, é ausência,
 * e o chamador transforma isso numa oferta de assinar em vez de uma falha.
 */
export async function buildPortalLink(studentId: string): Promise<string | null> {
  if (!features.stripe) return null;

  const row = unwrapMaybe<{ stripe_customer_id: string | null }>(
    await db
      .from('subscriptions')
      .select('stripe_customer_id')
      .eq('student_id', studentId)
      .not('stripe_customer_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );

  if (!row?.stripe_customer_id) return null;

  const returnUrl =
    config.STRIPE_PORTAL_RETURN_URL ?? `${config.WEB_APP_URL ?? config.PUBLIC_URL}/assinatura`;

  return createBillingPortalSession(row.stripe_customer_id, returnUrl);
}

/**
 * O aluno tem direito ao recurso com IA?
 *
 * Confere o perfil *e* a assinatura. O perfil sozinho não basta: entre o
 * cancelamento no Stripe e a chegada do webhook existe uma janela em que o
 * perfil ainda diz 'ai'. Esta dupla checagem fecha essa janela.
 */
export async function canUseAi(student: Student): Promise<boolean> {
  if (student.profile !== 'ai') return false;
  if (!features.stripe) return true; // sem cobrança configurada, não há paywall
  return hasActiveSubscription(student.id);
}
