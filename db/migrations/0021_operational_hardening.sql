-- Sprints 12-13: operational hardening. Additive only; previous migrations are
-- immutable. Provider credentials and clinical payloads are intentionally absent.

alter table public.scheduled_jobs
  add column if not exists idempotency_key text,
  add column if not exists max_attempts smallint not null default 5,
  add column if not exists next_attempt_at timestamptz,
  add column if not exists dead_lettered_at timestamptz;

create unique index if not exists scheduled_jobs_idempotency_idx
  on public.scheduled_jobs(job_type, idempotency_key)
  where idempotency_key is not null;

create table if not exists public.mobile_device_tokens (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references public.students(id) on delete cascade,
  coach_id uuid references public.coaches(id) on delete cascade,
  token text not null check (length(token) between 20 and 4096),
  platform text not null check (platform in ('ios', 'android', 'web')),
  provider text not null default 'expo' check (provider in ('expo', 'fcm', 'apns')),
  app_version text,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mobile_device_tokens_one_owner check ((student_id is not null) <> (coach_id is not null))
);

create unique index if not exists mobile_device_tokens_token_idx on public.mobile_device_tokens(token);
create index if not exists mobile_device_tokens_student_idx on public.mobile_device_tokens(student_id) where revoked_at is null;
create index if not exists mobile_device_tokens_coach_idx on public.mobile_device_tokens(coach_id) where revoked_at is null;

create table if not exists public.push_delivery_events (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique,
  student_id uuid references public.students(id) on delete cascade,
  coach_id uuid references public.coaches(id) on delete cascade,
  notification_kind text not null,
  status text not null check (status in ('queued', 'sent', 'skipped', 'failed')),
  attempt_count smallint not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint push_delivery_events_one_owner check ((student_id is not null) <> (coach_id is not null))
);
create index if not exists push_delivery_events_owner_idx on public.push_delivery_events(student_id, created_at desc) where student_id is not null;
create index if not exists push_delivery_events_coach_idx on public.push_delivery_events(coach_id, created_at desc) where coach_id is not null;

alter table public.mobile_device_tokens enable row level security;
alter table public.push_delivery_events enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.mobile_device_tokens, public.push_delivery_events to service_role;
  end if;
end;
$$;

comment on table public.mobile_device_tokens is 'Server-only device registrations. Never log or expose token values.';
comment on table public.push_delivery_events is 'Idempotent push delivery metadata; payloads and clinical content are not stored.';
