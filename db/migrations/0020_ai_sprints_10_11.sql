-- Sprints 10-11: versioned AI generation/review metadata.
-- Additive and reversible: removing these columns/tables restores the previous
-- plan model; the existing plans and billing migrations are untouched.

alter table public.ai_generations
  add column if not exists operation_id text,
  add column if not exists prompt_version text not null default 's10-11.1',
  add column if not exists guardrail_version text not null default 's10-11.1',
  add column if not exists decision text not null default 'allow',
  add column if not exists fallback_used boolean not null default false;

create unique index if not exists ai_generations_operation_idx
  on public.ai_generations(operation_id)
  where operation_id is not null;

alter table public.plans
  add column if not exists ai_original_content jsonb,
  add column if not exists review_diff jsonb;

create table if not exists public.ai_generation_events (
  id uuid primary key default gen_random_uuid(),
  generation_id uuid references public.ai_generations(id) on delete cascade,
  plan_id uuid references public.plans(id) on delete cascade,
  actor_kind text not null check (actor_kind in ('coach', 'student', 'system')),
  actor_id uuid,
  event_type text not null check (event_type in ('requested', 'generated', 'edited', 'approved', 'rejected', 'published', 'fallback')),
  operation_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ai_generation_events_plan_idx
  on public.ai_generation_events(plan_id, created_at desc);
create index if not exists ai_generation_events_generation_idx
  on public.ai_generation_events(generation_id, created_at desc);

alter table public.ai_generation_events enable row level security;

comment on table public.ai_generation_events is
  'Audit trail for AI review decisions. Metadata must not contain prompts, raw provider responses, or clinical payloads.';

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.ai_generation_events to service_role;
  end if;
end;
$$;

