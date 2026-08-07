-- 0030: modelo de domínio central do produto B2C (Sprint 4 do
-- cadia-execution-plan.md, Fase 2/Sprint 10 do roadmap original).
--
-- Tudo aditivo, sem tocar em tabela existente além de `plans` (uma coluna
-- nova + um valor novo de enum, os dois seguros).

-- =============================================================================
-- 1. Barreiras estruturadas (cadia-refactor.md §8)
-- =============================================================================

create table if not exists public.adherence_events (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  reference_date date not null,
  area text not null check (area in (
    'breakfast', 'lunch', 'dinner', 'snacks', 'training', 'hydration', 'sleep', 'general'
  )),
  result text not null check (result in ('completed', 'partial', 'missed', 'not_reported')),
  barrier text check (barrier in (
    'lack_of_time', 'lack_of_planning', 'hunger', 'cravings', 'social_events', 'weekends',
    'emotional_eating', 'food_cost', 'limited_options', 'travel', 'forgetfulness',
    'low_motivation', 'unclear_plan', 'other'
  )),
  severity smallint check (severity between 1 and 5),
  note text,
  source text not null check (source in ('checkin', 'message', 'meal', 'system')),
  created_at timestamptz not null default now()
);

create index if not exists adherence_events_student_date_idx
  on public.adherence_events (student_id, reference_date desc);

alter table public.adherence_events enable row level security;

-- =============================================================================
-- 2. Eventos de domínio genéricos (stack.md §9) — mesmo desenho que
--    ai_generation_events já usa e prova em produção, generalizado para fora
--    do escopo de IA.
-- =============================================================================

create table if not exists public.domain_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  aggregate_type text not null,
  aggregate_id uuid not null,
  student_id uuid references public.students (id) on delete cascade,
  correlation_id text,
  causation_id text,
  schema_version smallint not null default 1,
  data jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

create index if not exists domain_events_student_idx
  on public.domain_events (student_id, occurred_at desc);
create index if not exists domain_events_aggregate_idx
  on public.domain_events (aggregate_type, aggregate_id, occurred_at desc);
create index if not exists domain_events_type_idx
  on public.domain_events (event_type, occurred_at desc);

alter table public.domain_events enable row level security;

-- =============================================================================
-- 3. Agregações diárias/semanais (stack.md §10) — populadas por job
--    idempotente na Fase 5 (loop semanal); a tabela já nasce pronta.
-- =============================================================================

create table if not exists public.student_daily_metrics (
  student_id uuid not null references public.students (id) on delete cascade,
  reference_date date not null,
  checkin_completed boolean not null default false,
  diet_adherence_pct smallint,
  workout_completed boolean,
  weight_kg numeric(5,2),
  water_liters numeric(3,1),
  updated_at timestamptz not null default now(),
  primary key (student_id, reference_date)
);

alter table public.student_daily_metrics enable row level security;

create table if not exists public.student_weekly_metrics (
  student_id uuid not null references public.students (id) on delete cascade,
  week_start date not null,
  adherence_pct numeric(5,2),
  days_registered smallint not null default 0,
  checkin_streak_days smallint not null default 0,
  recovered_after_gap boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (student_id, week_start)
);

alter table public.student_weekly_metrics enable row level security;

-- =============================================================================
-- 4. plans → ActiveStrategy (cadia-refactor.md §5/§13)
-- =============================================================================

alter type public.plan_kind add value if not exists 'habits';

alter table public.plans
  add column if not exists source text
    check (source in ('user_defined', 'imported_professional', 'imported_other', 'cadia_assisted'));

-- Backfill: planos existentes vêm de IA (auto-liberados) ou foram cadastrados
-- pelo antigo fluxo de coach (agora um profissional externo, do ponto de
-- vista do produto) — nunca 'user_defined' porque o aluno ainda não tem um
-- caminho de "definir a própria estratégia" (isso é Fase 3+).
update public.plans
set source = case
  when created_by = 'ai' then 'cadia_assisted'
  when created_by = 'coach' then 'imported_professional'
  else 'user_defined'
end
where source is null;

alter table public.plans alter column source set not null;
