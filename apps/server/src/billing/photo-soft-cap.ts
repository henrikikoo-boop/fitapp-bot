import { sql } from 'drizzle-orm';
import { getDrizzleConnection } from '../db/drizzle/client.js';
import { evaluateQuota } from './metering.js';

/**
 * Soft-cap de fotos do plano Plus (cadia-execution-plan.md §3.2/3.7).
 *
 * Diferente da cota rígida de `billing_authorize_usage_v2` (que só bloqueia
 * no teto de verdade — hoje bem acima disso, propositalmente, porque nunca
 * se deve bloquear o ato de registrar): este é um teto conceitual só de
 * QUALIDADE. Passado o gatilho (80% de 150 análises completas no mês), a
 * foto continua sendo aceita e contando para a série do aluno, mas a
 * resposta passa a usar o modelo econômico em vez do modelo de qualidade —
 * protege a margem sem tirar a funcionalidade.
 */
const QUALITY_ANALYSIS_CEILING = 150;
const SOFT_CAP_TRIGGER_PERCENT = 80;

/** Fotos confirmadas/reservadas no ciclo de faturamento vigente do aluno. */
async function currentPeriodMealPhotoUsage(studentId: string): Promise<number> {
  const rows = (await getDrizzleConnection().db.execute(sql`
    select coalesce(sum(r.units_reserved), 0) as used
    from billing_usage_periods p
    join billing_usage_reservations r on r.period_id = p.id
      and r.quota_key = 'meal_photos' and r.status in ('reserved', 'confirmed')
    where p.student_id = ${studentId}
      and p.period_start <= now() and p.period_end > now()
  `)).rows as unknown as Array<{ used: string }>;
  return Number(rows[0]?.used ?? 0);
}

/** true = usar o modelo econômico nesta análise (soft-cap acionado). */
export async function shouldUseEconomyPhotoModel(studentId: string): Promise<boolean> {
  const used = await currentPeriodMealPhotoUsage(studentId);
  return evaluateQuota(used, 0, QUALITY_ANALYSIS_CEILING, 1, SOFT_CAP_TRIGGER_PERCENT).softReached;
}
