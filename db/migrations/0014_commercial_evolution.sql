/* Commercial evolution: professional checkout, Connect onboarding, immutable
   financial ledger, full trial lifecycle primitives, agenda and report snapshots. */

alter table public.billing_plans
  add column if not exists stripe_product_id text,
  add column if not exists stripe_price_id text;

create unique index if not exists billing_plans_stripe_price_uidx
  on public.billing_plans (stripe_price_id) where stripe_price_id is not null;

create table if not exists public.billing_connected_accounts (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null unique references public.coaches (id) on delete cascade,
  stripe_account_id text not null unique,
  account_type text not null default 'express' check (account_type in ('express')),
  details_submitted boolean not null default false,
  charges_enabled boolean not null default false,
  payouts_enabled boolean not null default false,
  requirements jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_orders (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid references public.coaches (id) on delete set null,
  student_id uuid references public.students (id) on delete set null,
  plan_id uuid not null references public.billing_plans (id) on delete restrict,
  coupon_id uuid references public.billing_coupons (id) on delete set null,
  stripe_checkout_session_id text not null unique,
  stripe_subscription_id text unique,
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'disputed', 'canceled')),
  gross_amount_cents integer not null check (gross_amount_cents >= 0),
  discount_cents integer not null default 0 check (discount_cents >= 0 and discount_cents <= gross_amount_cents),
  net_amount_cents integer not null check (net_amount_cents = gross_amount_cents - discount_cents),
  currency text not null default 'brl' check (currency = 'brl'),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_orders_one_owner check ((coach_id is not null) <> (student_id is not null))
);

create index if not exists billing_orders_coach_created_idx on public.billing_orders (coach_id, created_at desc);

create table if not exists public.billing_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid references public.coaches (id) on delete set null,
  student_id uuid references public.students (id) on delete set null,
  order_id uuid references public.billing_orders (id) on delete set null,
  entry_type text not null check (entry_type in ('sale', 'discount', 'stripe_fee', 'commission', 'payout', 'refund', 'chargeback', 'chargeback_reversal')),
  amount_cents bigint not null check (amount_cents <> 0),
  currency text not null default 'brl' check (currency = 'brl'),
  stripe_event_id text,
  stripe_object_id text,
  idempotency_key text not null unique,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists billing_ledger_coach_created_idx on public.billing_ledger_entries (coach_id, created_at desc);
create index if not exists billing_ledger_order_idx on public.billing_ledger_entries (order_id, created_at desc);

create or replace function public.billing_reject_ledger_mutation()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'Billing ledger entries are immutable';
end;
$$;
drop trigger if exists billing_ledger_no_update on public.billing_ledger_entries;
create trigger billing_ledger_no_update before update or delete on public.billing_ledger_entries
for each row execute function public.billing_reject_ledger_mutation();

create or replace function public.billing_record_ledger_entry(
  p_coach_id uuid, p_student_id uuid, p_order_id uuid, p_entry_type text,
  p_amount_cents bigint, p_idempotency_key text, p_stripe_event_id text default null,
  p_stripe_object_id text default null, p_metadata jsonb default '{}'::jsonb
)
returns table (entry_id uuid) language plpgsql security definer set search_path = public as $$
begin
  if p_amount_cents = 0 or p_idempotency_key is null or length(p_idempotency_key) < 8 then
    raise exception 'Invalid ledger entry';
  end if;
  insert into public.billing_ledger_entries
    (coach_id, student_id, order_id, entry_type, amount_cents, idempotency_key, stripe_event_id, stripe_object_id, metadata)
  values (p_coach_id, p_student_id, p_order_id, p_entry_type, p_amount_cents, p_idempotency_key, p_stripe_event_id, p_stripe_object_id, coalesce(p_metadata, '{}'::jsonb))
  on conflict (idempotency_key) do nothing;
  select id into entry_id from public.billing_ledger_entries where idempotency_key = p_idempotency_key;
  if entry_id is null then raise exception 'Ledger entry was not persisted'; end if;
  return next;
end;
$$;

create or replace function public.billing_grant_trial(
  p_plan_code text, p_coach_id uuid default null, p_student_id uuid default null, p_identity_key text default null
)
returns table (trial_id uuid, entitlement_id uuid, starts_at timestamptz, ends_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_plan billing_plans%rowtype; v_trial billing_trials%rowtype; v_entitlement uuid;
begin
  if (p_coach_id is null) = (p_student_id is null) then raise exception 'Trial requires exactly one owner'; end if;
  if p_identity_key is null or length(p_identity_key) < 8 then raise exception 'Trial identity key is required'; end if;
  select * into v_plan from public.billing_plans where code = p_plan_code and active = true;
  if not found or not v_plan.trial_eligible or v_plan.trial_days <> 7 then raise exception 'Plan is not eligible for a seven-day trial'; end if;
  if (v_plan.audience = 'professional' and p_coach_id is null) or (v_plan.audience = 'student' and p_student_id is null) then raise exception 'Trial owner does not match plan audience'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_identity_key, 0));
  select * into v_trial from public.billing_trials where identity_key = p_identity_key;
  if found then
    if v_trial.status in ('expired', 'canceled') or v_trial.ends_at <= now() then
      raise exception 'Trial already used or expired';
    end if;
    select e.id into v_entitlement from public.billing_entitlements e where e.trial_id = v_trial.id order by e.created_at desc limit 1;
    trial_id := v_trial.id; entitlement_id := v_entitlement; starts_at := v_trial.starts_at; ends_at := v_trial.ends_at; return next;
  end if;
  insert into public.billing_trials (plan_id, coach_id, student_id, identity_key, status, starts_at, ends_at)
  values (v_plan.id, p_coach_id, p_student_id, p_identity_key, 'active', now(), now() + interval '7 days') returning * into v_trial;
  insert into public.billing_entitlements (plan_id, coach_id, student_id, trial_id, status, source, starts_at, ends_at)
  values (v_plan.id, p_coach_id, p_student_id, v_trial.id, 'trialing', 'trial', v_trial.starts_at, v_trial.ends_at) returning id into v_entitlement;
  trial_id := v_trial.id; entitlement_id := v_entitlement; starts_at := v_trial.starts_at; ends_at := v_trial.ends_at; return next;
end;
$$;

create or replace function public.billing_expire_trials()
returns integer language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  update public.billing_trials
  set status = 'expired'
  where status in ('granted', 'active') and ends_at <= now();
  get diagnostics v_count = row_count;
  update public.billing_entitlements
  set status = 'expired', updated_at = now()
  where source = 'trial' and status in ('trialing', 'active', 'past_due')
    and ends_at is not null and ends_at <= now();
  return v_count;
end;
$$;

create table if not exists public.agenda_events (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches (id) on delete cascade,
  student_id uuid references public.students (id) on delete set null, title text not null check (length(title) between 1 and 160),
  starts_at timestamptz not null, ends_at timestamptz not null, status text not null default 'scheduled' check (status in ('scheduled', 'completed', 'canceled', 'no_show')),
  notes text, idempotency_key text not null unique, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint agenda_events_period check (ends_at > starts_at)
);
create index if not exists agenda_events_coach_period_idx on public.agenda_events (coach_id, starts_at, status);

create table if not exists public.agenda_reminders (
  id uuid primary key default gen_random_uuid(), event_id uuid not null references public.agenda_events (id) on delete cascade,
  reminder_at timestamptz not null, channel text not null check (channel in ('telegram', 'whatsapp', 'email')), sent_at timestamptz, created_at timestamptz not null default now(),
  unique (event_id, reminder_at, channel)
);

create table if not exists public.report_snapshots (
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.coaches (id) on delete cascade,
  student_id uuid references public.students (id) on delete cascade, report_kind text not null check (report_kind in ('progress', 'adherence', 'financial', 'advanced')),
  period_start date not null, period_end date not null, payload jsonb not null, created_at timestamptz not null default now(), expires_at timestamptz,
  constraint report_snapshots_period check (period_end >= period_start)
);
create index if not exists report_snapshots_owner_idx on public.report_snapshots (coach_id, report_kind, period_end desc);

alter table public.billing_connected_accounts enable row level security;
alter table public.billing_orders enable row level security;
alter table public.billing_ledger_entries enable row level security;
alter table public.agenda_events enable row level security;
alter table public.agenda_reminders enable row level security;
alter table public.report_snapshots enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.billing_connected_accounts, public.billing_orders, public.billing_ledger_entries, public.agenda_events, public.agenda_reminders, public.report_snapshots to service_role;
    grant execute on function public.billing_record_ledger_entry(uuid, uuid, uuid, text, bigint, text, text, text, jsonb) to service_role;
    grant execute on function public.billing_grant_trial(text, uuid, uuid, text) to service_role;
    grant execute on function public.billing_expire_trials() to service_role;
  end if;
end;
$$;
revoke all on function public.billing_record_ledger_entry(uuid, uuid, uuid, text, bigint, text, text, text, jsonb) from public;
revoke all on function public.billing_grant_trial(text, uuid, uuid, text) from public;
revoke all on function public.billing_expire_trials() from public;
