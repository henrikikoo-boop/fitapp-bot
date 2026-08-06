-- Sprints 8-9: coach mobile inbox, notification preferences and safe read state.
-- Additive only: previous migrations remain immutable. Push delivery is deliberately
-- outside this migration; these preferences are the server-side policy source.

create table if not exists public.coach_conversation_reads (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.coaches(id) on delete cascade,
  channel_kind channel_kind not null,
  external_id text not null check (length(external_id) between 1 and 200),
  last_read_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (coach_id, channel_kind, external_id)
);

create index if not exists coach_conversation_reads_lookup_idx
  on public.coach_conversation_reads (coach_id, channel_kind, external_id);

create table if not exists public.coach_notification_preferences (
  coach_id uuid primary key references public.coaches(id) on delete cascade,
  enabled boolean not null default true,
  push_messages boolean not null default true,
  push_urgent boolean not null default true,
  push_ai_badge boolean not null default true,
  push_risk_digest boolean not null default true,
  push_agenda boolean not null default false,
  push_daily_summary boolean not null default true,
  business_hours_start time not null default '08:00',
  business_hours_end time not null default '20:00',
  timezone text not null default 'America/Sao_Paulo',
  class_mode_until timestamptz,
  grouping_window_minutes smallint not null default 30 check (grouping_window_minutes between 5 and 120),
  updated_at timestamptz not null default now()
);

alter table public.coach_conversation_reads enable row level security;
alter table public.coach_notification_preferences enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.coach_conversation_reads, public.coach_notification_preferences to service_role;
  end if;
end;
$$;
