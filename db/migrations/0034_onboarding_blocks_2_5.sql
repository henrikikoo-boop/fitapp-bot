-- 0034: onboarding novo, blocos 2-5 (cadia-refactor.md §4, Fase 3/Sprint 13
-- do cadia-execution-plan.md). Bloco 1 (elegibilidade e segurança) já existe
-- desde a anamnese atual — guardrails.ts já lê todas as colunas relevantes.
--
-- Descoberta de situação atual e o objetivo detalhado são pontuais (mudam a
-- cada nova anamnese) e por isso vivem em `anamneses`, versionada. Já as
-- preferências de acompanhamento (bloco 5) são estado vivo do aluno — mudam
-- fora do fluxo de anamnese (futuro /preferencias) — por isso vivem em
-- `students`, junto com o resultado do onboarding (primeiro compromisso e
-- data do primeiro resumo semanal).

alter table public.anamneses
  add column if not exists success_definition text,
  add column if not exists has_existing_plan boolean,
  add column if not exists existing_plan_source text
    check (existing_plan_source in ('self', 'professional', 'app', 'other')),
  add column if not exists diet_attempt_duration text
    check (diet_attempt_duration in ('never', 'less_than_month', 'one_to_three_months', 'three_to_six_months', 'more_than_six_months')),
  add column if not exists meal_prep_minutes smallint check (meal_prep_minutes between 0 and 240),
  -- Mesmo catálogo de adherence_events.barrier (0030) — é a mesma barreira,
  -- só que capturada como declaração inicial em vez de observada no dia a dia.
  add column if not exists primary_barrier text check (primary_barrier in (
    'lack_of_time', 'lack_of_planning', 'hunger', 'cravings', 'social_events', 'weekends',
    'emotional_eating', 'food_cost', 'limited_options', 'travel', 'forgetfulness',
    'low_motivation', 'unclear_plan', 'other'
  ));

alter table public.students
  add column if not exists checkin_cadence text not null default 'daily'
    check (checkin_cadence in ('daily', 'weekdays', 'few_times_week')),
  add column if not exists reminder_hour smallint not null default 19 check (reminder_hour between 0 and 23),
  add column if not exists communication_tone text not null default 'friendly'
    check (communication_tone in ('direct', 'friendly', 'motivational')),
  add column if not exists wants_weight_reminder boolean not null default true,
  add column if not exists wants_weekly_summary boolean not null default true,
  add column if not exists first_commitment text,
  add column if not exists first_weekly_summary_at date;
