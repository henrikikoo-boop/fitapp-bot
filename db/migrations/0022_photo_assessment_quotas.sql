-- 0022: cotas de avaliação corporal por foto, refeição por foto e 2ª opinião.
--
-- Parte do plano de sprints (docs/operacional/PLANO_SPRINTS.md). O objetivo é
-- manter a fatia de IA do plano Full (R$29,90; ~R$9 de ferramentas) dentro do
-- orçamento: Full = 1 rodada/semana (4 fotos), 3 refeições/dia e 2 opiniões/mês.
-- Additive only; migrações anteriores são imutáveis.

-- 1) Unidades novas no check de billing_quota_definitions.
alter table public.billing_quota_definitions
  drop constraint if exists billing_quota_definitions_unit_check;
alter table public.billing_quota_definitions
  add constraint billing_quota_definitions_unit_check
  check (unit in ('minute', 'workout', 'diet', 'interaction', 'generation', 'assessment', 'photo', 'opinion'));

-- 2) Definições novas (uma rodada de avaliação = 4 fotos: frente/lado/costas + 1).
insert into public.billing_quota_definitions (quota_key, unit, scope, description) values
  ('photo_assessments', 'assessment', 'owner', 'Rodadas de avaliação corporal por foto (1 rodada = 4 fotos) no ciclo'),
  ('meal_photos', 'photo', 'owner', 'Fotos de refeição analisadas no ciclo'),
  ('second_opinions', 'opinion', 'owner', 'Segundas opiniões de IA no ciclo')
on conflict (quota_key) do nothing;

-- 3) Cotas mensais por plano.
insert into public.billing_plan_quotas (plan_id, quota_key, bucket, limit_units)
select p.id, q.quota_key, 'monthly'::billing_quota_bucket, q.limit_units
from public.billing_plans p
join (values
  ('student_starter', 'photo_assessments', 0::bigint),
  ('student_starter', 'meal_photos', 0::bigint),
  ('student_starter', 'second_opinions', 0::bigint),
  ('student_full', 'photo_assessments', 4::bigint),
  ('student_full', 'meal_photos', 90::bigint),
  ('student_full', 'second_opinions', 2::bigint),
  ('student_pro', 'photo_assessments', 0::bigint),
  ('student_pro', 'meal_photos', 0::bigint),
  ('student_pro', 'second_opinions', 0::bigint),
  ('professional_starter', 'photo_assessments', 8::bigint),
  ('professional_starter', 'meal_photos', 150::bigint),
  ('professional_starter', 'second_opinions', 5::bigint),
  ('professional_growth', 'photo_assessments', 16::bigint),
  ('professional_growth', 'meal_photos', 300::bigint),
  ('professional_growth', 'second_opinions', 10::bigint),
  ('professional_top', 'photo_assessments', 24::bigint),
  ('professional_top', 'meal_photos', 500::bigint),
  ('professional_top', 'second_opinions', 20::bigint)
) q(code, quota_key, limit_units) on q.code = p.code
on conflict (plan_id, quota_key, bucket) do update
set limit_units = excluded.limit_units;

-- 4) Cotas do trial (janela de 7 dias: 1 avaliação, refeições limitadas).
insert into public.billing_plan_quotas (plan_id, quota_key, bucket, limit_units)
select p.id, q.quota_key, 'trial'::billing_quota_bucket, q.limit_units
from public.billing_plans p
join (values
  ('student_full', 'photo_assessments', 1::bigint),
  ('student_full', 'meal_photos', 10::bigint),
  ('student_full', 'second_opinions', 0::bigint),
  ('professional_top', 'photo_assessments', 4::bigint),
  ('professional_top', 'meal_photos', 50::bigint),
  ('professional_top', 'second_opinions', 2::bigint)
) q(code, quota_key, limit_units) on q.code = p.code
on conflict (plan_id, quota_key, bucket) do update
set limit_units = excluded.limit_units;

-- 5) Copy do catálogo do bot: Full passa a citar a avaliação corporal semanal.
update public.products
set description = 'Starter com IA, Whisper, avaliação corporal por foto (1 rodada/semana) e acesso a conteúdo profissional elegível.',
    active = true
where code = 'student_full';