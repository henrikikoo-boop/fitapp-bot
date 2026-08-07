import { type AuthorKind, type Plan, type PlanContent, type PlanKind } from '../lib/db.js';
import { DomainError } from '../lib/errors.js';
import { buildReviewDiff, recordAiEvent } from './ai-audit.js';
import { recordDomainEvent } from './domain-events.js';
import { logger } from '../lib/logger.js';
import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';

export async function getActivePlan(studentId: string, kind: PlanKind): Promise<Plan | null> {
  const result = await getDrizzleConnection().db.execute(sql`
    select * from plans where student_id = ${studentId} and kind = ${kind} and status = 'active'
    limit 1
  `);
  return (result.rows[0] as unknown as Plan | undefined) ?? null;
}

export async function listPlans(studentId: string, kind?: PlanKind): Promise<Plan[]> {
  const result = kind
    ? await getDrizzleConnection().db.execute(sql`select * from plans where student_id = ${studentId} and kind = ${kind} order by created_at desc`)
    : await getDrizzleConnection().db.execute(sql`select * from plans where student_id = ${studentId} order by created_at desc`);
  return result.rows as unknown as Plan[];
}

export interface CreatePlanInput {
  studentId: string;
  kind: PlanKind;
  title: string;
  content: PlanContent;
  createdBy: AuthorKind;
  source?: Plan['source'];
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
  const source = input.source
    ?? (input.createdBy === 'ai' ? 'cadia_assisted' : input.createdBy === 'coach' ? 'imported_professional' : 'user_defined');
  const result = await getDrizzleConnection().db.execute(sql`
    insert into plans (
      student_id, kind, status, version, title, content, target_kcal, target_protein_g,
      target_carbs_g, target_fat_g, created_by, source, ai_generation_id, ai_original_content
    ) values (
      ${input.studentId}, ${input.kind}, ${input.status ?? 'draft'}, ${nextVersion}, ${input.title},
      ${JSON.stringify(input.content)}::jsonb, ${input.targetKcal ?? null}, ${input.targetProteinG ?? null},
      ${input.targetCarbsG ?? null}, ${input.targetFatG ?? null}, ${input.createdBy}, ${source},
      ${input.aiGenerationId ?? null},
      ${input.aiOriginalContent === undefined ? null : JSON.stringify(input.aiOriginalContent)}::jsonb
    )
    returning *
  `);
  return result.rows[0] as unknown as Plan;
}

async function nextPlanVersion(studentId: string, kind: PlanKind): Promise<number> {
  const result = await getDrizzleConnection().db.execute(sql`
    select version from plans where student_id = ${studentId} and kind = ${kind}
    order by version desc limit 1
  `);
  const row = result.rows[0] as unknown as { version: number } | undefined;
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
export async function activatePlan(planId: string): Promise<Plan> {
  const { db: drizzleDb } = getDrizzleConnection();

  const current = await drizzleDb.execute(sql`select * from plans where id = ${planId} limit 1`);
  const plan = current.rows[0] as unknown as Plan | undefined;
  if (!plan) throw new DomainError('Plano não encontrado.');

  if (plan.created_by === 'ai' && !plan.ai_generation_id) {
    throw new DomainError('Plano de IA sem registro de geração não pode ser ativado.');
  }

  await drizzleDb.execute(sql`
    update plans set status = 'archived'
    where student_id = ${plan.student_id} and kind = ${plan.kind} and status = 'active'
  `);

  const result = await drizzleDb.execute(sql`
    update plans set status = 'active', starts_on = ${new Date().toISOString().slice(0, 10)}
    where id = ${planId}
    returning *
  `);
  const activated = result.rows[0] as unknown as Plan;

  void recordDomainEvent({
    eventType: 'strategy.activated',
    aggregateType: 'plan',
    aggregateId: activated.id,
    studentId: activated.student_id,
    data: { kind: activated.kind, source: activated.source, createdBy: activated.created_by },
  }).catch((err) => logger.warn({ err, planId: activated.id }, 'não consegui registrar strategy.activated'));

  if (activated.kind === 'diet') {
    void import('../jobs/scheduler.js')
      .then(({ scheduleMealRemindersForStudent }) => scheduleMealRemindersForStudent(activated.student_id))
      .catch((err) => logger.warn({ err, planId: activated.id }, 'não consegui agendar lembretes de refeição'));
  }

  return activated;
}

export async function updatePlanContent(
  planId: string,
  content: PlanContent,
  title?: string,
): Promise<Plan> {
  const { db: drizzleDb } = getDrizzleConnection();
  const currentResult = await drizzleDb.execute(sql`select * from plans where id = ${planId} limit 1`);
  const current = currentResult.rows[0] as unknown as Plan | undefined;
  if (!current) throw new DomainError('Plano não encontrado.');
  if (current.status === 'active') throw new DomainError('Planos publicados não podem ser editados; crie uma nova versão.');

  const diff = current.ai_generation_id
    ? buildReviewDiff(current.ai_original_content ?? current.content, content)
    : null;

  const result = title !== undefined
    ? await drizzleDb.execute(sql`
        update plans set content = ${JSON.stringify(content)}::jsonb, title = ${title}
        where id = ${planId} returning *
      `)
    : await drizzleDb.execute(sql`
        update plans set content = ${JSON.stringify(content)}::jsonb
        where id = ${planId} returning *
      `);
  const updated = result.rows[0] as unknown as Plan;

  if (current.ai_generation_id) {
    await recordAiEvent({ generationId: current.ai_generation_id, planId, actorKind: 'coach', eventType: 'edited', metadata: { changed: Boolean(diff?.changed) } });
  }
  return updated;
}

export async function archivePlan(planId: string): Promise<void> {
  await getDrizzleConnection().db.execute(sql`update plans set status = 'archived' where id = ${planId}`);
}
