import { evaluateAiEligibility, type GuardrailVerdict } from '../domain/guardrails.js';
import { db, unwrap, unwrapMaybe, type Anamnesis, type Coach, type Student } from '../lib/db.js';
import { DomainError, ForbiddenError } from '../lib/errors.js';
import { getLatestAnamnesis } from '../repos/students.js';
import { getPlan, type PlanCode } from '../billing/catalog.js';

export interface AiGenerationAccess {
  student: Student;
  anamnesis: Anamnesis;
  verdict: GuardrailVerdict;
  coachId: string;
  quotaKey: 'generations_per_active_student';
}

/**
 * Server-side preflight for the professional surface. It intentionally runs
 * before the billing reservation and therefore before any provider call.
 */
export async function assertCoachCanGenerate(
  coach: Coach,
  studentId: string,
): Promise<AiGenerationAccess> {
  if (!coach.profession && !coach.professional_reg) throw new ForbiddenError('perfil profissional incompleto');

  const student = unwrapMaybe<Student>(await db.from('students').select('*')
    .eq('id', studentId).eq('coach_id', coach.id).maybeSingle());
  if (!student) throw new ForbiddenError('Aluno não encontrado.');
  if (student.status !== 'active') throw new ForbiddenError('Aluno não disponível para esta operação.');

  const [consent, link] = await Promise.all([
    db.from('student_privacy_consents').select('student_id').eq('student_id', studentId).eq('consent_kind', 'professional_sharing').eq('granted', true).maybeSingle(),
    db.from('billing_pro_links').select('student_id').eq('student_id', studentId).eq('coach_id', coach.id).eq('status', 'active').eq('consent_status', 'active').eq('content_access_enabled', true).maybeSingle(),
  ]);
  if (consent.error && link.error) throw new ForbiddenError('Consentimento profissional indisponível.');
  if (!consent.data && !link.data) throw new ForbiddenError('Consentimento profissional ausente.');

  const entitlement = unwrapMaybe<{ status: string; billing_plans: { code: string; audience: string } | null }>(
    await db.from('billing_entitlements').select('status, billing_plans!inner(code, audience)')
      .eq('coach_id', coach.id).in('status', ['trialing', 'active', 'past_due']).order('updated_at', { ascending: false }).limit(1).maybeSingle(),
  );
  const plan = entitlement?.billing_plans?.code ? getPlan(entitlement.billing_plans.code as PlanCode) : null;
  if (!entitlement || entitlement.billing_plans?.audience !== 'professional' || !plan?.capabilities.includes('ai_generation')) {
    throw new ForbiddenError('Seu plano profissional não permite geração por IA.');
  }

  const anamnesis = await getLatestAnamnesis(student.id);
  const verdict = evaluateAiEligibility(student, anamnesis);
  if (!anamnesis || !verdict.allowed) {
    throw new DomainError(verdict.message ?? 'A geração automática não está liberada para este aluno.');
  }

  return { student, anamnesis, verdict, coachId: coach.id, quotaKey: 'generations_per_active_student' };
}
