-- 0036: cota própria para features de IA conversacionais/leves (resumo de
-- progresso, consultor de macros — Fase 4 do cadia-execution-plan.md).
--
-- billing_authorize_usage_v2 (0007) proíbe explicitamente combinar
-- capability='ai_generation' com quota_key='interactions' — 'interactions'
-- nunca foi ligada a essa RPC (era do antigo capability
-- 'student_interactions', nunca implementado). generateProgressSummary()
-- já chamava a RPC com quota_key='interactions' para alunos, o que sempre
-- lançava 'AI generation quota is incompatible'; esta migração corrige isso
-- dando um quota_key de verdade para esse tipo de uso, sem tocar na função.
-- Additive only; migrações anteriores são imutáveis.

alter table public.billing_quota_definitions
  drop constraint if exists billing_quota_definitions_unit_check;
alter table public.billing_quota_definitions
  add constraint billing_quota_definitions_unit_check
  check (unit in ('minute', 'workout', 'diet', 'interaction', 'generation', 'assessment', 'photo', 'opinion', 'message'));

insert into public.billing_quota_definitions (quota_key, unit, scope, description) values
  ('ai_chat', 'message', 'owner', 'Trocas de IA conversacional no ciclo (resumo de progresso, consultor de macros)')
on conflict (quota_key) do nothing;

-- Cotas mensais por plano — mesma faixa das demais features de IA do Full,
-- generosa o bastante para uso diário sem abrir margem para abuso.
insert into public.billing_plan_quotas (plan_id, quota_key, bucket, limit_units)
select p.id, q.quota_key, 'monthly'::billing_quota_bucket, q.limit_units
from public.billing_plans p
join (values
  ('student_starter', 'ai_chat', 0::bigint),
  ('student_full', 'ai_chat', 60::bigint),
  ('student_pro', 'ai_chat', 0::bigint),
  ('professional_starter', 'ai_chat', 100::bigint),
  ('professional_growth', 'ai_chat', 250::bigint),
  ('professional_top', 'ai_chat', 500::bigint)
) q(code, quota_key, limit_units) on q.code = p.code
on conflict (plan_id, quota_key, bucket) do update
set limit_units = excluded.limit_units;

-- Cotas do trial (7 dias).
insert into public.billing_plan_quotas (plan_id, quota_key, bucket, limit_units)
select p.id, q.quota_key, 'trial'::billing_quota_bucket, q.limit_units
from public.billing_plans p
join (values
  ('student_full', 'ai_chat', 15::bigint),
  ('professional_top', 'ai_chat', 20::bigint)
) q(code, quota_key, limit_units) on q.code = p.code
on conflict (plan_id, quota_key, bucket) do update
set limit_units = excluded.limit_units;
