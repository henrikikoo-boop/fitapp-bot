import {
  db, unwrap, unwrapMaybe,
  type AuthorKind, type Plan, type PlanContent, type PlanKind,
} from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { buildReviewDiff, recordAiEvent } from './ai-audit.js';

export async function getActivePlan(studentId: string, kind: PlanKind): Promise<Plan | null> {
  return unwrapMaybe<Plan>(
    await db
      .from('plans')
      .select('*')
      .eq('student_id', studentId)
      .eq('kind', kind)
      .eq('status', 'active')
      .maybeSingle(),
  );
}

export async function listPlans(studentId: string, kind?: PlanKind): Promise<Plan[]> {
  let q = db.from('plans').select('*').eq('student_id', studentId);
  if (kind) q = q.eq('kind', kind);
  return unwrap<Plan[]>(await q.order('created_at', { ascending: false }));
}

export interface CreatePlanInput {
  studentId: string;
  kind: PlanKind;
  title: string;
  content: PlanContent;
  createdBy: AuthorKind;
  createdByCoachId?: string | null;
  aiGenerationId?: string | null;
  aiOriginalContent?: PlanContent | null;
  targetKcal?: number | null;
  targetProteinG?: number | null;
  targetCarbsG?: number | null;
  targetFatG?: number | null;
  status?: 'draft' | 'pending_review';
}

export async function createPlan(input: CreatePlanInput): Promise<Plan> {
  const nextVersion = await nextPlanVersion(input.studentId, input.kind);
  return unwrap<Plan>(
    await db
      .from('plans')
      .insert({
        student_id: input.studentId,
        kind: input.kind,
        status: input.status ?? 'draft',
        version: nextVersion,
        title: input.title,
        content: input.content,
        target_kcal: input.targetKcal ?? null,
        target_protein_g: input.targetProteinG ?? null,
        target_carbs_g: input.targetCarbsG ?? null,
        target_fat_g: input.targetFatG ?? null,
        created_by: input.createdBy,
        created_by_coach_id: input.createdByCoachId ?? null,
        ai_generation_id: input.aiGenerationId ?? null,
        ai_original_content: input.aiOriginalContent ?? null,
      })
      .select('*')
      .single(),
  );
}

async function nextPlanVersion(studentId: string, kind: PlanKind): Promise<number> {
  const row = unwrapMaybe<{ version: number }>(
    await db
      .from('plans')
      .select('version')
      .eq('student_id', studentId)
      .eq('kind', kind)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle(),
  );
  return (row?.version ?? 0) + 1;
}

/**
 * Ativa um plano, arquivando o anterior do mesmo tipo.
 *
 * O índice único `plans_one_active_per_kind` garante um só ativo por tipo; por
 * isso o arquivamento vem antes da ativação, e não depois. Se a ativação
 * falhar, o pior caso é o aluno ficar sem plano ativo — não com dois planos
 * conflitantes, que seria o erro perigoso.
 */
export async function activatePlan(
  planId: string,
  approvedByCoachId: string | null,
): Promise<Plan> {
  const plan = unwrap<Plan>(await db.from('plans').select('*').eq('id', planId).single());

  if (plan.created_by === 'ai' && !plan.ai_generation_id) {
    throw new DomainError('Plano de IA sem registro de geração não pode ser ativado.');
  }

  await db
    .from('plans')
    .update({ status: 'archived' })
    .eq('student_id', plan.student_id)
    .eq('kind', plan.kind)
    .eq('status', 'active');

  return unwrap<Plan>(
    await db
      .from('plans')
      .update({
        status: 'active',
        approved_by_coach_id: approvedByCoachId,
        approved_at: new Date().toISOString(),
        starts_on: new Date().toISOString().slice(0, 10),
      })
      .eq('id', planId)
      .select('*')
      .single(),
  );
}

export async function updatePlanContent(
  planId: string,
  content: PlanContent,
  title?: string,
): Promise<Plan> {
  const current = unwrap<Plan>(await db.from('plans').select('*').eq('id', planId).single());
  if (current.status === 'active') throw new DomainError('Planos publicados não podem ser editados; crie uma nova versão.');
  const patch: Record<string, unknown> = { content };
  if (title) patch.title = title;
  if (current.ai_generation_id) patch.review_diff = buildReviewDiff(current.ai_original_content ?? current.content, content);
  const updated = unwrap<Plan>(
    await db.from('plans').update(patch).eq('id', planId).select('*').single(),
  );
  if (current.ai_generation_id) {
    await recordAiEvent({ generationId: current.ai_generation_id, planId, actorKind: 'coach', eventType: 'edited', metadata: { changed: Boolean((patch.review_diff as { changed?: boolean } | undefined)?.changed) } });
  }
  return updated;
}

export async function archivePlan(planId: string): Promise<void> {
  unwrap(await db.from('plans').update({ status: 'archived' }).eq('id', planId).select('id').single());
}
