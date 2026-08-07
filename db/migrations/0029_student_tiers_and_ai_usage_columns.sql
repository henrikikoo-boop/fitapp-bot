-- 0029: modelar os 3 planos comerciais do aluno (Sprint 3 do
-- cadia-execution-plan.md) em cima da engine de billing existente.
--
-- Achado importante ao investigar 0004/0012/0013_billing_*.sql: as funções
-- PL/pgSQL de reserva de cota (billing_authorize_usage_v2 e companhia)
-- comparam `quota_scope` contra os literais 'owner' e 'active_student' em
-- TODA chamada, incondicionalmente — remover 'owner' do enum
-- billing_quota_scope quebraria a reserva de cota para qualquer aluno,
-- não só para coach. Por isso esta migration NÃO toca em
-- billing_quota_scope, billing_audience, nem nas colunas coach_id de
-- billing_usage_periods/billing_entitlements/billing_orders/subscriptions/
-- payments — ficam para uma auditoria dedicada das ~1300 linhas dessas
-- funções, fora do escopo seguro de hoje.
--
-- O que muda aqui é só o que já é seguro e aditivo:
--   * ai_generations ganha image_count/audio_seconds (paridade com o
--     AiUsageRecord de cache.md/stack.md §16).
--   * student_pro (plano de R$0 vinculado a coach, sem produto Stripe
--     correspondente) é desativado — vestígio do fluxo profissional.
--   * student_starter (Essencial, R$19,90) ganha a capability
--     ai_generation e uma cota real de meal_photos — hoje tinha 0,
--     então nenhum aluno Essencial conseguia analisar foto de refeição.
--     diets/workouts/photo_assessments/second_opinions/whisper_minutes
--     continuam em 0: só a leitura de refeição é liberada, não a geração
--     completa de plano — essa distinção continua sendo o que separa
--     Essencial de Plus (student_full).

alter table public.ai_generations
  add column if not exists image_count integer not null default 0,
  add column if not exists audio_seconds integer not null default 0;

update billing_plans set active = false where code = 'student_pro';

insert into billing_plan_capabilities (plan_id, capability_code, enabled)
select p.id, 'ai_generation', true
from billing_plans p
where p.code = 'student_starter'
on conflict do nothing;

update billing_plan_quotas pq
set limit_units = 90
from billing_plans p
where pq.plan_id = p.id
  and p.code = 'student_starter'
  and pq.quota_key = 'meal_photos'
  and pq.bucket = 'monthly';
