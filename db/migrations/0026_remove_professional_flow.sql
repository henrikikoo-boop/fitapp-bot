-- 0026: remove o fluxo profissional (coach) do schema principal.
--
-- Cadia ainda não foi para produção (Stripe em modo de teste, sem usuário
-- real) — cadia-execution-plan.md Fase 1/Sprint 2 remove esse fluxo
-- diretamente em vez de descontinuação gradual. Additive-only não se aplica
-- aqui de propósito: esta é a migration destrutiva combinada com essa
-- decisão de produto.
--
-- Escopo desta migration (o que é seguro remover isolado, sem tocar a
-- engine de billing/quota em PL/pgSQL):
--   * Tabelas exclusivas do fluxo profissional (coaches, agenda, convites,
--     conta conectada Stripe, sync do app do coach).
--   * Colunas coach_id/revisão-por-coach em tabelas de conteúdo do aluno
--     que sobrevivem (students, plans, ai_generations, meal_photos,
--     body_assessments, second_opinions, report_snapshots,
--     mobile_device_tokens, push_delivery_events).
--   * Enum student_profile perde o valor 'coached'.
--
-- Explicitamente FORA de escopo aqui (fica para o Sprint 3, que já é
-- "modelar tiers e quotas do novo produto"): billing_usage_periods,
-- billing_entitlements, billing_orders, billing_coupon_redemptions,
-- billing_coupons, subscriptions, payments — o coach_id dessas tabelas
-- está entrelaçado nas funções PL/pgSQL de reserva/confirmação de cota
-- (0004/0012/0013_billing_*.sql, ~1300 linhas) e no enum billing_audience/
-- billing_quota_scope. Tocar nisso sem auditar cada função primeiro
-- arrisca quebrar a reserva de cota que o bot usa hoje para gatear IA.
-- `DROP TABLE coaches CASCADE` abaixo remove só as *constraints* de FK
-- dessas tabelas; as colunas coach_id sobrevivem órfãs (nullable, sem FK)
-- até o Sprint 3 terminar a limpeza.

-- =============================================================================
-- 1. Políticas RLS que dependem de coach_id/current_coach_id()
-- =============================================================================
-- RLS só vale para o papel `authenticated` (painel web do coach) — o bot usa
-- service_role e sempre ignorou essas políticas (ver comentário em
-- 0002_rls.sql). Removê-las não afeta o bot; o painel de coach já está fora
-- do produto.

drop policy if exists students_of_coach on students;
drop policy if exists students_insert_by_coach on students;
drop policy if exists students_update_by_coach on students;
drop policy if exists student_channels_of_coach on student_channels;
drop policy if exists anamneses_of_coach on anamneses;
drop policy if exists measurements_of_coach on measurements;
drop policy if exists plans_of_coach on plans;
drop policy if exists plans_write_by_coach on plans;
drop policy if exists checkins_of_coach on checkins;
drop policy if exists ai_generations_of_coach on ai_generations;
drop policy if exists ai_generations_review_by_coach on ai_generations;
drop policy if exists subscriptions_of_coach on subscriptions;
drop policy if exists payments_of_coach on payments;
drop policy if exists skinfold_assessments_of_coach on public.skinfold_assessments;
drop policy if exists meal_photos_of_coach on public.meal_photos;
drop policy if exists body_assessments_of_coach on public.body_assessments;
drop policy if exists second_opinions_of_coach on public.second_opinions;

drop function if exists current_coach_id();

-- =============================================================================
-- 2. Tabelas exclusivas do fluxo profissional
-- =============================================================================
-- Ordem respeita dependências de FK (filhas antes das mães).

drop table if exists agenda_reminders;
drop table if exists agenda_events;
drop table if exists coach_conversation_reads;
drop table if exists coach_notification_preferences;
drop table if exists coach_channels;
drop table if exists billing_connected_accounts;
drop table if exists billing_pro_links cascade; -- cascade: remove a FK de billing_entitlements.pro_link_id (coluna sobrevive órfã, ver Sprint 3)
drop table if exists sync_changes;
drop table if exists sync_entity_versions;
drop table if exists invite_codes;
-- Idempotência de coach — substituída por student_operation_records, que já
-- cobre o caminho B2C sozinha.
drop table if exists operation_records;
drop table if exists coaches cascade; -- cascade: remove as FKs de billing_* /subscriptions/payments que ficam para o Sprint 3

drop type if exists invite_kind;
drop type if exists billing_pro_link_status;
drop type if exists billing_consent_status;

-- =============================================================================
-- 3. Colunas coach_id / revisão-por-coach em tabelas que sobrevivem
-- =============================================================================

alter table students
  drop constraint if exists students_profile_coach_consistency,
  drop column if exists coach_id,
  drop column if exists invited_by_coach_at;

alter table plans
  drop column if exists created_by_coach_id,
  drop column if exists approved_by_coach_id,
  drop column if exists approved_at,
  drop column if exists review_diff;

alter table ai_generations
  drop column if exists coach_id,
  drop column if exists reviewed_by_coach_id,
  drop column if exists reviewed_at;

alter table public.meal_photos drop column if exists coach_id;
alter table public.body_assessments drop column if exists coach_id;
alter table public.second_opinions drop column if exists coach_id;

-- report_snapshots era dono-por-coach (coach_id not null, student_id
-- opcional); vira dono-por-aluno. Linhas sem student_id não têm mais dono
-- válido — é dado de teste, não produção real.
delete from report_snapshots where student_id is null;
alter table report_snapshots
  drop column if exists coach_id,
  alter column student_id set not null;

alter table public.mobile_device_tokens drop constraint if exists mobile_device_tokens_one_owner;
delete from public.mobile_device_tokens where student_id is null;
alter table public.mobile_device_tokens
  drop column if exists coach_id,
  alter column student_id set not null;

alter table public.push_delivery_events drop constraint if exists push_delivery_events_one_owner;
delete from public.push_delivery_events where student_id is null;
alter table public.push_delivery_events
  drop column if exists coach_id,
  alter column student_id set not null;

-- =============================================================================
-- 4. student_profile perde 'coached'
-- =============================================================================

update students set profile = 'basic' where profile = 'coached';
update products set grants_profile = 'basic' where grants_profile = 'coached';

create type student_profile_new as enum ('basic', 'ai');

alter table students
  alter column profile type student_profile_new using profile::text::student_profile_new;
alter table products
  alter column grants_profile type student_profile_new using grants_profile::text::student_profile_new;

drop type student_profile;
alter type student_profile_new rename to student_profile;
