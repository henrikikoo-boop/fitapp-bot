/* FitApp billing foundation: additive migration 0004;

 all prices are integer BRL cents. Every table below is RLS-enabled with no authenticated policies: internal billing data is service-role-only. No ledger/refund/fiscal tables are added in this slice. */ create type billing_audience as enum ($q$student$q$, $q$professional$q$);

 create type billing_quota_bucket as enum ($q$monthly$q$, $q$trial$q$);

 create type billing_quota_scope as enum ($q$owner$q$, $q$active_student$q$);

 create type billing_entitlement_status as enum ($q$pending$q$, $q$trialing$q$, $q$active$q$, $q$paused$q$, $q$past_due$q$, $q$canceled$q$, $q$expired$q$);

 create type billing_entitlement_source as enum ($q$purchase$q$, $q$trial$q$, $q$pro_invite$q$, $q$manual$q$);

 create type billing_pro_link_status as enum ($q$pending$q$, $q$active$q$, $q$suspended$q$, $q$revoked$q$);

 create type billing_consent_status as enum ($q$pending$q$, $q$active$q$, $q$revoked$q$);

 create type billing_trial_status as enum ($q$granted$q$, $q$active$q$, $q$expired$q$, $q$canceled$q$);

 create type billing_period_source as enum ($q$monthly$q$, $q$trial$q$);

 create type billing_reservation_status as enum ($q$reserved$q$, $q$confirmed$q$, $q$released$q$, $q$expired$q$);

 create table billing_plans (id uuid primary key default gen_random_uuid(),
  code text not null,
  version integer not null default 1 check (version > 0),
  audience billing_audience not null,
  name text not null,
  description text,
  price_cents integer not null check (price_cents >= 0),
  currency text not null default $q$brl$q$ check (currency = $q$brl$q$),
  interval text not null default $q$month$q$ check (interval = $q$month$q$),
  trial_eligible boolean not null default false,
  trial_days integer not null default 0 check (trial_days between 0 and 7),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (code,
  version),
  check ((trial_eligible and trial_days = 7) or (not trial_eligible and trial_days = 0))
);

 create unique index billing_plans_one_active_code on billing_plans (code) where active;

 create table billing_capabilities (code text primary key check (code = lower(code) and length(code) between 2 and 80), description text not null);

 create table billing_plan_capabilities (plan_id uuid not null references billing_plans (id) on delete cascade, capability_code text not null references billing_capabilities (code) on delete restrict, enabled boolean not null default true, primary key (plan_id, capability_code));

 create table billing_quota_definitions (quota_key text primary key check (quota_key = lower(quota_key) and length(quota_key) between 2 and 80),
  unit text not null check (unit in ($q$minute$q$,
  $q$workout$q$,
  $q$diet$q$,
  $q$interaction$q$,
  $q$generation$q$)),
  scope billing_quota_scope not null,
  description text not null
);

 create table billing_plan_quotas (plan_id uuid not null references billing_plans (id) on delete cascade, quota_key text not null references billing_quota_definitions (quota_key) on delete restrict, bucket billing_quota_bucket not null, limit_units bigint not null check (limit_units >= 0), soft_limit_percent smallint not null default 80 check (soft_limit_percent between 1 and 99), primary key (plan_id, quota_key, bucket));

 create table billing_plan_benefits (plan_id uuid not null references billing_plans (id) on delete cascade,
  benefit_code text not null check (benefit_code = lower(benefit_code)),
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default $q$brl$q$ check (currency = $q$brl$q$),
  description text not null,
  primary key (plan_id,
  benefit_code)
);


insert into billing_plans (code, audience, name, price_cents, trial_eligible, trial_days) values ($q$student_starter$q$, $q$student$q$, $q$Aluno Starter$q$, 1990, false, 0), ($q$student_full$q$, $q$student$q$, $q$Aluno Full$q$, 2990, true, 7), ($q$student_pro$q$, $q$student$q$, $q$Aluno PRO$q$, 0, false, 0), ($q$professional_starter$q$, $q$professional$q$, $q$Profissional Starter$q$, 4990, false, 0), ($q$professional_growth$q$, $q$professional$q$, $q$Profissional Growth$q$, 11990, false, 0), ($q$professional_top$q$, $q$professional$q$, $q$Profissional TOP$q$, 18990, true, 7);

 insert into billing_capabilities (code, description) values ($q$published_professional_content$q$, $q$Acesso a conte?do profissional publicado quando v?nculo e consentimento estiverem ativos$q$), ($q$ai_generation$q$, $q$Gera??o de treino ou dieta por IA ap?s guardrails$q$), ($q$whisper$q$, $q$Transcri??o Whisper para intera??es eleg?veis$q$), ($q$student_interactions$q$, $q$Intera??es do aluno com o produto$q$), ($q$pro_benefit_price$q$, $q$Pre?o de benef?cio para aluno Full com v?nculo PRO$q$);

 insert into billing_quota_definitions (quota_key, unit, scope, description) values ($q$whisper_minutes$q$, $q$minute$q$, $q$owner$q$, $q$Minutos de ?udio consumidos pelo Whisper$q$), ($q$workouts$q$, $q$workout$q$, $q$owner$q$, $q$Treinos gerados ou liberados no ciclo$q$), ($q$diets$q$, $q$diet$q$, $q$owner$q$, $q$Dietas geradas ou liberadas no ciclo$q$), ($q$interactions$q$, $q$interaction$q$, $q$owner$q$, $q$Intera??es contabilizadas no ciclo$q$), ($q$generations_per_active_student$q$, $q$generation$q$, $q$active_student$q$, $q$Gera??es por aluno ativo do profissional no ciclo$q$);

 insert into billing_plan_benefits (plan_id, benefit_code, amount_cents, description) select id, $q$pro_link_price$q$, 1990, $q$Pre?o definido no cat?logo para Full com v?nculo profissional ativo$q$ from billing_plans where code = $q$student_full$q$ and version = 1;

 insert into billing_plan_capabilities (plan_id, capability_code) select p.id, c.code from billing_plans p cross join billing_capabilities c where p.code in ($q$student_full$q$, $q$professional_starter$q$, $q$professional_growth$q$, $q$professional_top$q$) and (c.code = $q$ai_generation$q$ or (c.code = $q$whisper$q$ and p.code in ($q$student_full$q$, $q$professional_growth$q$, $q$professional_top$q$)));

 insert into billing_plan_capabilities (plan_id, capability_code) select p.id, $q$published_professional_content$q$ from billing_plans p where p.code in ($q$student_pro$q$, $q$student_full$q$, $q$professional_starter$q$, $q$professional_growth$q$, $q$professional_top$q$);

 insert into billing_plan_capabilities (plan_id, capability_code) select id, $q$pro_benefit_price$q$ from billing_plans where code = $q$student_full$q$;

 create table billing_pro_links (id uuid primary key default gen_random_uuid(),
  student_id uuid not null references students (id) on delete cascade,
  coach_id uuid not null references coaches (id) on delete cascade,
  status billing_pro_link_status not null default $q$pending$q$,
  consent_status billing_consent_status not null default $q$pending$q$,
  content_access_enabled boolean not null default true,
  consent_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id,
  coach_id)
);

 create unique index billing_pro_links_one_active_student on billing_pro_links (student_id) where status = $q$active$q$ and consent_status = $q$active$q$;

 create table billing_entitlements (id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references billing_plans (id) on delete restrict,
  student_id uuid references students (id) on delete cascade,
  coach_id uuid references coaches (id) on delete cascade,
  pro_link_id uuid references billing_pro_links (id) on delete set null,
  status billing_entitlement_status not null,
  source billing_entitlement_source not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_entitlements_one_owner check ((student_id is not null) <> (coach_id is not null)),
  constraint billing_entitlements_period check (ends_at is null or ends_at > starts_at),
  constraint billing_entitlements_pro_source check ((source = $q$pro_invite$q$) = (pro_link_id is not null))
);

 create unique index billing_entitlements_active_student on billing_entitlements (student_id) where student_id is not null and status in ($q$trialing$q$, $q$active$q$, $q$past_due$q$);

 create unique index billing_entitlements_active_coach on billing_entitlements (coach_id) where coach_id is not null and status in ($q$trialing$q$, $q$active$q$, $q$past_due$q$);

 create table billing_trials (id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references billing_plans (id) on delete restrict,
  student_id uuid references students (id) on delete cascade,
  coach_id uuid references coaches (id) on delete cascade,
  identity_key text not null unique,
  status billing_trial_status not null default $q$granted$q$,
  granted_at timestamptz not null default now(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  renewal_allowed boolean not null default false check (not renewal_allowed),
  created_at timestamptz not null default now(),
  constraint billing_trials_one_owner check ((student_id is not null) <> (coach_id is not null)),
  constraint billing_trials_period check (ends_at > starts_at)
);

 create unique index billing_trials_one_student on billing_trials (student_id) where student_id is not null;

 create unique index billing_trials_one_coach on billing_trials (coach_id) where coach_id is not null;


insert into billing_plan_quotas (plan_id, quota_key, bucket, limit_units) select p.id, q.quota_key, $q$monthly$q$::billing_quota_bucket, q.limit_units from billing_plans p join (values ($q$student_starter$q$, $q$whisper_minutes$q$, 0::bigint), ($q$student_starter$q$, $q$workouts$q$, 0::bigint), ($q$student_starter$q$, $q$diets$q$, 0::bigint), ($q$student_starter$q$, $q$interactions$q$, 20::bigint), ($q$student_starter$q$, $q$generations_per_active_student$q$, 0::bigint), ($q$student_full$q$, $q$whisper_minutes$q$, 30::bigint), ($q$student_full$q$, $q$workouts$q$, 8::bigint), ($q$student_full$q$, $q$diets$q$, 8::bigint), ($q$student_full$q$, $q$interactions$q$, 100::bigint), ($q$student_full$q$, $q$generations_per_active_student$q$, 0::bigint), ($q$student_pro$q$, $q$whisper_minutes$q$, 0::bigint), ($q$student_pro$q$, $q$workouts$q$, 0::bigint), ($q$student_pro$q$, $q$diets$q$, 0::bigint), ($q$student_pro$q$, $q$interactions$q$, 0::bigint), ($q$student_pro$q$, $q$generations_per_active_student$q$, 0::bigint), ($q$professional_starter$q$, $q$workouts$q$, 100::bigint), ($q$professional_starter$q$, $q$diets$q$, 100::bigint), ($q$professional_starter$q$, $q$interactions$q$, 0::bigint), ($q$professional_starter$q$, $q$generations_per_active_student$q$, 10::bigint), ($q$professional_growth$q$, $q$whisper_minutes$q$, 600::bigint), ($q$professional_growth$q$, $q$workouts$q$, 250::bigint), ($q$professional_growth$q$, $q$diets$q$, 250::bigint), ($q$professional_growth$q$, $q$interactions$q$, 0::bigint), ($q$professional_growth$q$, $q$generations_per_active_student$q$, 20::bigint), ($q$professional_top$q$, $q$whisper_minutes$q$, 1200::bigint), ($q$professional_top$q$, $q$workouts$q$, 500::bigint), ($q$professional_top$q$, $q$diets$q$, 500::bigint), ($q$professional_top$q$, $q$interactions$q$, 0::bigint), ($q$professional_top$q$, $q$generations_per_active_student$q$, 50::bigint)) q(code, quota_key, limit_units) on q.code = p.code;

 insert into billing_plan_quotas (plan_id, quota_key, bucket, limit_units) select p.id, q.quota_key, $q$trial$q$::billing_quota_bucket, q.limit_units from billing_plans p join (values ($q$student_full$q$, $q$whisper_minutes$q$, 10::bigint), ($q$student_full$q$, $q$workouts$q$, 2::bigint), ($q$student_full$q$, $q$diets$q$, 2::bigint), ($q$student_full$q$, $q$interactions$q$, 25::bigint), ($q$student_full$q$, $q$generations_per_active_student$q$, 0::bigint), ($q$professional_top$q$, $q$whisper_minutes$q$, 100::bigint), ($q$professional_top$q$, $q$workouts$q$, 20::bigint), ($q$professional_top$q$, $q$diets$q$, 20::bigint), ($q$professional_top$q$, $q$interactions$q$, 0::bigint), ($q$professional_top$q$, $q$generations_per_active_student$q$, 5::bigint)) q(code, quota_key, limit_units) on q.code = p.code;

 create table billing_usage_periods (id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references billing_plans (id) on delete restrict,
  trial_id uuid references billing_trials (id) on delete set null,
  student_id uuid references students (id) on delete cascade,
  coach_id uuid references coaches (id) on delete cascade,
  source billing_period_source not null,
  timezone text not null default $q$America/Sao_Paulo$q$ check (timezone = $q$America/Sao_Paulo$q$),
  cycle_anchor_day smallint not null default 1 check (cycle_anchor_day between 1 and 28),
  period_start timestamptz not null,
  period_end timestamptz not null,
  created_at timestamptz not null default now(),
  constraint billing_usage_periods_one_owner check ((student_id is not null) <> (coach_id is not null)),
  constraint billing_usage_periods_period check (period_end > period_start),
  constraint billing_usage_periods_source check ((source = $q$trial$q$ and trial_id is not null) or (source = $q$monthly$q$ and trial_id is null)
);

 create unique index billing_usage_periods_student_cycle on billing_usage_periods (student_id, period_start, source) where student_id is not null;

 create unique index billing_usage_periods_coach_cycle on billing_usage_periods (coach_id, period_start, source) where coach_id is not null;

 create table billing_usage_reservations (id uuid primary key default gen_random_uuid(),
  period_id uuid not null references billing_usage_periods (id) on delete cascade,
  student_id uuid references students (id) on delete cascade,
  quota_key text not null references billing_quota_definitions (quota_key) on delete restrict,
  units_reserved bigint not null check (units_reserved > 0),
  idempotency_key text not null unique,
  status billing_reservation_status not null default $q$reserved$q$,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint billing_usage_reservations_idempotency check (length(idempotency_key) between 8 and 200)
);

 create index billing_usage_reservations_period_quota on billing_usage_reservations (period_id, quota_key, status);

 create table billing_usage_confirmations (id uuid primary key default gen_random_uuid(), reservation_id uuid not null unique references billing_usage_reservations (id) on delete restrict, idempotency_key text not null unique, units_confirmed bigint not null check (units_confirmed > 0), confirmed_at timestamptz not null default now(), constraint billing_usage_confirmations_idempotency check (length(idempotency_key) between 8 and 200));


create table billing_coupon_campaigns (id uuid primary key default gen_random_uuid(), code text not null unique check (code = upper(code)), name text not null, percentage smallint not null check (percentage in (5, 10, 15)), starts_at timestamptz not null default now(), ends_at timestamptz, max_redemptions integer not null check (max_redemptions > 0), stacking_allowed boolean not null default false check (not stacking_allowed), active boolean not null default true, created_at timestamptz not null default now(), constraint billing_coupon_campaigns_period check (ends_at is null or ends_at > starts_at));

 create table billing_coupons (id uuid primary key default gen_random_uuid(), campaign_id uuid not null references billing_coupon_campaigns (id) on delete restrict, code text not null unique check (code = upper(code) and length(code) between 4 and 80), percentage smallint not null check (percentage in (5, 10, 15)), assigned_student_id uuid references students (id) on delete cascade, assigned_coach_id uuid references coaches (id) on delete cascade, expires_at timestamptz, max_redemptions integer not null default 1 check (max_redemptions > 0), used_count integer not null default 0 check (used_count >= 0 and used_count <= max_redemptions), stacking_allowed boolean not null default false check (not stacking_allowed), active boolean not null default true, created_at timestamptz not null default now(), constraint billing_coupons_one_assignee check ((assigned_student_id is not null)::integer + (assigned_coach_id is not null)::integer <= 1), constraint billing_coupons_percentage_matches_campaign check (percentage in (5, 10, 15)));

 create index billing_coupons_campaign_idx on billing_coupons (campaign_id, active);

 create table billing_coupon_redemptions (id uuid primary key default gen_random_uuid(), coupon_id uuid not null references billing_coupons (id) on delete restrict, student_id uuid references students (id) on delete set null, coach_id uuid references coaches (id) on delete set null, order_id text not null, idempotency_key text not null unique, gross_amount_cents integer not null check (gross_amount_cents >= 0), discount_cents integer not null check (discount_cents >= 0 and discount_cents <= gross_amount_cents), net_amount_cents integer not null check (net_amount_cents = gross_amount_cents - discount_cents), commission_base_cents integer not null check (commission_base_cents = net_amount_cents), redeemed_at timestamptz not null default now(), constraint billing_coupon_redemptions_one_owner check ((student_id is not null) <> (coach_id is not null)), unique (order_id));

 create unique index billing_coupon_redemptions_student_once on billing_coupon_redemptions (coupon_id, student_id) where student_id is not null;

 create unique index billing_coupon_redemptions_coach_once on billing_coupon_redemptions (coupon_id, coach_id) where coach_id is not null;

 comment on table billing_coupon_redemptions is $q$One redemption per order prevents stacking; campaign and coupon counters are updated by a transactional repository, not by pure policy code.$q$;

 alter table billing_plans enable row level security;

 alter table billing_capabilities enable row level security;

 alter table billing_plan_capabilities enable row level security;

 alter table billing_quota_definitions enable row level security;

 alter table billing_plan_quotas enable row level security;

 alter table billing_plan_benefits enable row level security;

 alter table billing_pro_links enable row level security;

 alter table billing_entitlements enable row level security;

 alter table billing_trials enable row level security;

 alter table billing_usage_periods enable row level security;

 alter table billing_usage_reservations enable row level security;

 alter table billing_usage_confirmations enable row level security;

 alter table billing_coupon_campaigns enable row level security;

 alter table billing_coupons enable row level security;

 alter table billing_coupon_redemptions enable row level security;

 comment on table billing_usage_reservations is $q$Reservations are not atomic in application code; repository implementation must use a database transaction or RPC with row locks and the idempotency key.$q$;

 comment on table billing_trials is $q$Trial is seven days, no card and no automatic renewal; one grant is enforced by identity_key and owner partial indexes.$q$;

 comment on table billing_plan_quotas is $q$Monthly quotas are cycle-anchored, timezone America/Sao_Paulo, no rollover, and soft warning is 80 percent while hard limit is 100 percent. Trial rows use bucket trial and are a separate budget.$q$;

 comment on table billing_pro_links is $q$PRO is an explicit student-professional link. Published content requires active link, active consent and content_access_enabled; PRO never grants AI or Whisper.$q$;

 /* Intentionally no policies are created for these tables. Supabase service_role bypasses RLS;

 anon/authenticated have no access by default. */













-- Review hardening: all invariants are server-side and fail closed.
alter table billing_plans
  add constraint billing_plans_audience_code check (
    (audience = 'student' and code like 'student_%')
    or (audience = 'professional' and code like 'professional_%')
  );



alter table billing_entitlements add column trial_id uuid references billing_trials (id) on delete set null;


alter table billing_entitlements
  add constraint billing_entitlements_trial_source
  check ((source = 'trial') = (trial_id is not null));



alter table billing_usage_reservations
  add constraint billing_usage_reservations_positive check (units_reserved > 0);



alter table billing_coupon_campaigns
  add column used_count integer not null default 0;


alter table billing_coupon_campaigns
  add constraint billing_coupon_campaigns_used_count check (used_count >= 0 and used_count <= max_redemptions);



alter table billing_coupons add column starts_at timestamptz;


alter table billing_coupons add column used_count integer not null default 0;


alter table billing_coupons
  add constraint billing_coupons_used_count check (used_count >= 0 and used_count <= max_redemptions);


alter table billing_coupons
  add constraint billing_coupons_period check (expires_at is null or starts_at is null or expires_at > starts_at);



comment on table billing_usage_reservations is
  'Reservations are locked and counted by SQL transactions;

 application-side sums are not authoritative.';


comment on table billing_coupon_redemptions is
  'Campaign and coupon counters are incremented atomically after a validated insert under row locks.';




-- Fail-closed owner, audience, trial and PRO invariants.
create or replace function billing_validate_pro_link_owner()
returns trigger language plpgsql as $fn$
declare
  linked_coach uuid;
begin
  if new.status = 'active' and new.consent_status = 'active' then
    select s.coach_id into linked_coach from students s where s.id = new.student_id;
    if not found or linked_coach is null or linked_coach is distinct from new.coach_id then
      raise exception 'Active PRO link must match an existing student ownership link';
    end if;
    if new.content_access_enabled is distinct from true then
      raise exception 'Active PRO link must keep content access enabled';
    end if;
  end if;
  return new;
end;
$fn$;



create or replace function billing_validate_trial_plan()
returns trigger language plpgsql as $fn$
declare
  plan_audience billing_audience;
  plan_trial_eligible boolean;
  plan_trial_days integer;
begin
  select p.audience, p.trial_eligible, p.trial_days
    into plan_audience, plan_trial_eligible, plan_trial_days
  from billing_plans p where p.id = new.plan_id;
  if not found then raise exception 'Trial plan does not exist'; end if;
  if not exists (select 1 from billing_plans p where p.id = new.plan_id and p.active) then
    raise exception 'Trial plan must be active';
  end if;
  if plan_trial_eligible is distinct from true or plan_trial_days <> 7 then
    raise exception 'Only active seven-day trial eligible plans can grant a trial';
  end if;
  if (new.student_id is null) = (new.coach_id is null) then
    raise exception 'Trial must have exactly one owner';
  end if;
  if plan_audience = 'student' and (new.student_id is null or new.coach_id is not null) then
    raise exception 'Student trial requires a student owner';
  end if;
  if plan_audience = 'professional' and (new.coach_id is null or new.student_id is not null) then
    raise exception 'Professional trial requires a coach owner';
  end if;
  return new;
end;
$fn$;



create or replace function billing_validate_entitlement_invariants()
returns trigger language plpgsql as $fn$
declare
  plan_audience billing_audience;
  plan_code text;
  plan_active boolean;
  link_student uuid;
  link_coach uuid;
  link_status billing_pro_link_status;
  link_consent billing_consent_status;
  link_content boolean;
  trial_plan uuid;
  trial_student uuid;
  trial_coach uuid;
  trial_status billing_trial_status;
begin
  select p.audience, p.code, p.active into plan_audience, plan_code, plan_active
  from billing_plans p where p.id = new.plan_id;
  if not found then raise exception 'Entitlement plan does not exist'; end if;
  if plan_audience = 'student' and (new.student_id is null or new.coach_id is not null) then
    raise exception 'Student entitlement requires only a student owner';
  end if;
  if plan_audience = 'professional' and (new.coach_id is null or new.student_id is not null) then
    raise exception 'Professional entitlement requires only a coach owner';
  end if;
  if new.status in ('trialing', 'active', 'past_due') and plan_active is distinct from true then
    raise exception 'Active entitlement requires an active plan';
  end if;

  if new.source = 'pro_invite' then
    if plan_code <> 'student_pro' or new.student_id is null or new.coach_id is not null or new.pro_link_id is null then
      raise exception 'PRO entitlement requires the student PRO plan and a student owner';
    end if;
    select l.student_id, l.coach_id, l.status, l.consent_status, l.content_access_enabled
      into link_student, link_coach, link_status, link_consent, link_content
    from billing_pro_links l where l.id = new.pro_link_id;
    if not found or link_student is distinct from new.student_id
       or link_status is distinct from 'active' or link_consent is distinct from 'active'
       or link_content is distinct from true then
      raise exception 'PRO entitlement link is missing, inactive or inconsistent';
    end if;
  elsif new.pro_link_id is not null then
    raise exception 'Only pro_invite entitlements may reference a PRO link';
  end if;

  if new.source = 'trial' then
    select t.plan_id, t.student_id, t.coach_id, t.status
      into trial_plan, trial_student, trial_coach, trial_status
    from billing_trials t where t.id = new.trial_id;
    if not found or trial_plan is distinct from new.plan_id
       or trial_student is distinct from new.student_id or trial_coach is distinct from new.coach_id
       or trial_status in ('expired', 'canceled') then
      raise exception 'Trial entitlement must reference the same eligible plan and owner';
    end if;
  elsif new.trial_id is not null then
    raise exception 'Only trial entitlements may reference a trial';
  end if;
  return new;
end;
$fn$;



create trigger billing_entitlement_invariant_trigger
before insert or update of plan_id, student_id, coach_id, pro_link_id, trial_id, status, source
on billing_entitlements for each row execute function billing_validate_entitlement_invariants();




-- Scope validation and confirmation bounds.
create or replace function billing_validate_reservation_student_scope()
returns trigger language plpgsql as $fn$
declare
  period_student uuid; period_coach uuid; quota_scope billing_quota_scope; student_coach uuid;
begin
  select u.student_id, u.coach_id into period_student, period_coach from billing_usage_periods u where u.id = new.period_id;
  if not found then raise exception 'Reservation period does not exist'; end if;
  select q.scope into quota_scope from billing_quota_definitions q where q.quota_key = new.quota_key;
  if not found then raise exception 'Reservation quota does not exist'; end if;
  if quota_scope = 'active_student' and new.student_id is null then raise exception 'Per-student quota reservations require student_id'; end if;
  if quota_scope = 'owner' and new.student_id is not null then raise exception 'Owner quota reservations cannot carry student_id'; end if;
  if period_student is not null and period_student is distinct from new.student_id then raise exception 'Reservation student does not match usage owner'; end if;
  if period_coach is not null then
    if new.student_id is null then raise exception 'Professional per-student reservation requires student_id'; end if;
    select s.coach_id into student_coach from students s where s.id = new.student_id;
    if not found or student_coach is distinct from period_coach then raise exception 'Reservation student is outside professional ownership'; end if;
  end if;
  return new;
end;
$fn$;



create or replace function billing_validate_confirmation_units()
returns trigger language plpgsql as $fn$
declare reserved_units bigint;
begin
  select r.units_reserved into reserved_units from billing_usage_reservations r where r.id = new.reservation_id;
  if not found then raise exception 'Reservation does not exist'; end if;
  if new.units_confirmed > reserved_units then raise exception 'Confirmation units cannot exceed reservation units'; end if;
  return new;
end;
$fn$;



create trigger billing_confirmation_units_trigger
before insert or update of reservation_id, units_confirmed on billing_usage_confirmations
for each row execute function billing_validate_confirmation_units();



create or replace function billing_reserve_usage(
  p_period_id uuid, p_quota_key text, p_units bigint, p_idempotency_key text,
  p_student_id uuid default null, p_expires_at timestamptz default null
)
returns table (reservation_id uuid, reservation_status billing_reservation_status, units_reserved bigint)
language plpgsql security definer set search_path = public as $fn$
declare
  period_plan uuid; period_source billing_period_source; period_student uuid; period_coach uuid;
  period_start timestamptz; period_end timestamptz; quota_scope billing_quota_scope; quota_limit bigint;
  consumed bigint; existing billing_usage_reservations%rowtype; effective_expiry timestamptz;
begin
  if p_units is null or p_units <= 0 then raise exception 'Reservation units must be positive'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then raise exception 'Reservation idempotency key is invalid'; end if;
  select r.* into existing from billing_usage_reservations r where r.idempotency_key = p_idempotency_key for update;
  if found then
    if existing.period_id is distinct from p_period_id or existing.quota_key is distinct from p_quota_key
       or existing.units_reserved is distinct from p_units or existing.student_id is distinct from p_student_id then
      raise exception 'Reservation idempotency key was reused with different input';
    end if;
    return query select existing.id, existing.status, existing.units_reserved; return;
  end if;
  select u.plan_id, u.source, u.student_id, u.coach_id, u.period_start, u.period_end
    into period_plan, period_source, period_student, period_coach, period_start, period_end
  from billing_usage_periods u where u.id = p_period_id for update;
  if not found then raise exception 'Usage period does not exist'; end if;
  if now() < period_start or now() >= period_end then raise exception 'Usage period is not active'; end if;
  select q.scope into quota_scope from billing_quota_definitions q where q.quota_key = p_quota_key;
  if not found then raise exception 'Quota definition does not exist'; end if;
  if quota_scope = 'active_student' and p_student_id is null then raise exception 'Per-student quota requires student_id'; end if;
  if quota_scope = 'owner' and p_student_id is not null then raise exception 'Owner quota cannot use student_id'; end if;
  if period_student is not null and period_student is distinct from p_student_id then raise exception 'Reservation student does not match period owner'; end if;
  if period_coach is not null and p_student_id is null then raise exception 'Professional per-student quota requires student_id'; end if;
  select pq.limit_units into quota_limit from billing_plan_quotas pq
  where pq.plan_id = period_plan and pq.quota_key = p_quota_key
    and pq.bucket = case when period_source = 'trial' then 'trial'::billing_quota_bucket else 'monthly'::billing_quota_bucket end;
  if not found then raise exception 'Quota is not configured for this plan and period source'; end if;
  select coalesce(sum(case when r.status = 'reserved' then r.units_reserved when r.status = 'confirmed' then coalesce(c.units_confirmed, 0) else 0 end), 0) into consumed
  from billing_usage_reservations r left join billing_usage_confirmations c on c.reservation_id = r.id
  where r.period_id = p_period_id and r.quota_key = p_quota_key;
  if consumed > quota_limit - p_units then raise exception 'Quota hard limit exceeded'; end if;
  effective_expiry := least(period_end, coalesce(p_expires_at, now() + interval '15 minutes'));
  insert into billing_usage_reservations (period_id, student_id, quota_key, units_reserved, idempotency_key, expires_at)
  values (p_period_id, p_student_id, p_quota_key, p_units, p_idempotency_key, effective_expiry)
  returning id, status, units_reserved into reservation_id, reservation_status, units_reserved;
  return next;
end;
$fn$;



create or replace function billing_confirm_usage(p_reservation_id uuid, p_units bigint, p_idempotency_key text)
returns table (reservation_id uuid, confirmation_id uuid, units_confirmed bigint)
language plpgsql security definer set search_path = public as $fn$
declare r billing_usage_reservations%rowtype; c billing_usage_confirmations%rowtype;
begin
  if p_units is null or p_units <= 0 then raise exception 'Confirmation units must be positive'; end if;
  select x.* into r from billing_usage_reservations x where x.id = p_reservation_id for update;
  if not found then raise exception 'Reservation does not exist'; end if;
  select x.* into c from billing_usage_confirmations x where x.reservation_id = p_reservation_id for update;
  if found then
    if c.idempotency_key is distinct from p_idempotency_key or c.units_confirmed is distinct from p_units then raise exception 'Confirmation idempotency key was reused with different input'; end if;
    return query select p_reservation_id, c.id, c.units_confirmed; return;
  end if;
  if r.status is distinct from 'reserved' then raise exception 'Only a reserved operation can be confirmed'; end if;
  if p_units > r.units_reserved then raise exception 'Confirmation exceeds reservation'; end if;
  insert into billing_usage_confirmations (reservation_id, idempotency_key, units_confirmed) values (p_reservation_id, p_idempotency_key, p_units) returning id, units_confirmed into confirmation_id, units_confirmed;
  update billing_usage_reservations set status = 'confirmed', updated_at = now() where id = p_reservation_id;
  reservation_id := p_reservation_id; return next;
end;
$fn$;



create or replace function billing_release_usage(p_reservation_id uuid)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  update billing_usage_reservations set status = 'released', updated_at = now() where id = p_reservation_id and status = 'reserved';
end;
$fn$;



comment on function billing_reserve_usage(uuid, text, bigint, text, uuid, timestamptz) is
  'Locks the usage period, applies scope/source limits, and makes idempotent reservation before a provider call.';


comment on function billing_confirm_usage(uuid, bigint, text) is
  'Confirms only a reserved operation and rejects confirmation units greater than reserved units.';




-- Campaign windows, cross-role ownership and atomic redemption counters.
create or replace function billing_validate_coupon_campaign()
returns trigger language plpgsql as $fn$
declare campaign_percentage smallint;
begin
  select c.percentage into campaign_percentage from billing_coupon_campaigns c where c.id = new.campaign_id;
  if not found then raise exception 'Coupon campaign does not exist'; end if;
  if campaign_percentage is distinct from new.percentage then raise exception 'Coupon percentage must match its campaign'; end if;
  return new;
end;
$fn$;



create or replace function billing_validate_campaign_percentage_update()
returns trigger language plpgsql as $fn$
begin
  if new.percentage is distinct from old.percentage
     and exists (select 1 from billing_coupons c where c.campaign_id = old.id and c.percentage is distinct from new.percentage) then
    raise exception 'Campaign percentage cannot diverge from existing coupons';
  end if;
  return new;
end;
$fn$;



create trigger billing_campaign_percentage_update_trigger
before update of percentage on billing_coupon_campaigns
for each row execute function billing_validate_campaign_percentage_update();



create or replace function billing_validate_coupon_redemption()
returns trigger language plpgsql as $fn$
declare
  campaign_id_value uuid; campaign_percentage smallint; campaign_starts timestamptz; campaign_ends timestamptz; campaign_active boolean;
  coupon_starts timestamptz; coupon_expires timestamptz; coupon_active boolean; assigned_student uuid; assigned_coach uuid; expected_discount bigint;
begin
  select cp.campaign_id, cp.starts_at, cp.expires_at, cp.active, cp.assigned_student_id, cp.assigned_coach_id
    into campaign_id_value, coupon_starts, coupon_expires, coupon_active, assigned_student, assigned_coach
  from billing_coupons cp where cp.id = new.coupon_id;
  if not found then raise exception 'Coupon does not exist'; end if;
  select c.percentage, c.starts_at, c.ends_at, c.active
    into campaign_percentage, campaign_starts, campaign_ends, campaign_active
  from billing_coupon_campaigns c where c.id = campaign_id_value;
  if not found then raise exception 'Coupon campaign does not exist'; end if;
  if coupon_active is distinct from true or campaign_active is distinct from true then raise exception 'Coupon campaign is inactive'; end if;
  if campaign_starts > new.redeemed_at or (campaign_ends is not null and campaign_ends <= new.redeemed_at) then raise exception 'Coupon campaign is outside its redemption window'; end if;
  if (coupon_starts is not null and coupon_starts > new.redeemed_at) or (coupon_expires is not null and coupon_expires <= new.redeemed_at) then raise exception 'Coupon is outside its redemption window'; end if;
  if assigned_student is not null and (new.student_id is null or assigned_student is distinct from new.student_id) then raise exception 'Student-assigned coupon requires the same student owner'; end if;
  if assigned_coach is not null and (new.coach_id is null or assigned_coach is distinct from new.coach_id) then raise exception 'Professional-assigned coupon requires the same coach owner'; end if;
  expected_discount := (new.gross_amount_cents::bigint * campaign_percentage + 50) / 100;
  if new.discount_cents::bigint is distinct from expected_discount then raise exception 'Coupon discount does not match its campaign percentage'; end if;
  return new;
end;
$fn$;



create or replace function billing_increment_coupon_counters()
returns trigger language plpgsql as $fn$
declare campaign_id_value uuid; campaign_max integer; campaign_used integer; coupon_max integer; coupon_used integer;
begin
  select cp.campaign_id, cp.max_redemptions, cp.used_count into campaign_id_value, coupon_max, coupon_used
  from billing_coupons cp where cp.id = new.coupon_id for update;
  select c.max_redemptions, c.used_count into campaign_max, campaign_used
  from billing_coupon_campaigns c where c.id = campaign_id_value for update;
  if campaign_used >= campaign_max then raise exception 'Campaign redemption limit exhausted'; end if;
  if coupon_used >= coupon_max then raise exception 'Coupon redemption limit exhausted'; end if;
  update billing_coupon_campaigns set used_count = used_count + 1 where id = campaign_id_value;
  update billing_coupons set used_count = used_count + 1 where id = new.coupon_id;
  return new;
end;
$fn$;



create trigger billing_coupon_counter_trigger
after insert on billing_coupon_redemptions
for each row execute function billing_increment_coupon_counters();



create or replace function billing_redeem_coupon(
  p_coupon_id uuid, p_student_id uuid, p_coach_id uuid, p_order_id text, p_idempotency_key text,
  p_gross_amount_cents integer, p_discount_cents integer, p_redeemed_at timestamptz default now()
)
returns table (redemption_id uuid)
language plpgsql security definer set search_path = public as $fn$
declare existing_id uuid;
begin
  if (p_student_id is null) = (p_coach_id is null) then raise exception 'Redemption requires exactly one owner'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then raise exception 'Coupon idempotency key is invalid'; end if;
  select r.id into existing_id from billing_coupon_redemptions r where r.idempotency_key = p_idempotency_key;
  if found then return query select existing_id; return; end if;
  insert into billing_coupon_redemptions (coupon_id, student_id, coach_id, order_id, idempotency_key, gross_amount_cents, discount_cents, net_amount_cents, commission_base_cents, redeemed_at)
  values (p_coupon_id, p_student_id, p_coach_id, p_order_id, p_idempotency_key, p_gross_amount_cents, p_discount_cents, p_gross_amount_cents - p_discount_cents, p_gross_amount_cents - p_discount_cents, p_redeemed_at)
  returning id into redemption_id;
  return next;
end;
$fn$;



comment on function billing_redeem_coupon(uuid, uuid, uuid, text, text, integer, integer, timestamptz) is
  'Validates campaign window/percentage/owner and increments campaign and coupon counters atomically;

 idempotency is database-enforced.';




-- Single server-side provider gate: entitlement, audience, ownership, PRO ban and reservation.
create or replace function billing_authorize_usage(
  p_student_id uuid, p_coach_id uuid, p_capability text, p_quota_key text, p_units bigint, p_operation_id text
)
returns table (reservation_id uuid, period_id uuid, plan_code text, is_pro boolean)
language plpgsql security definer set search_path = public as $fn$
declare
  entitlement_plan uuid; entitlement_source billing_entitlement_source; entitlement_trial uuid;
  entitlement_start timestamptz; entitlement_end timestamptz; plan_code_value text; plan_audience billing_audience;
  plan_capable boolean; usage_source billing_period_source; usage_start timestamptz; usage_end timestamptz; usage_period uuid;
  operation_key text; reserved_id uuid;
begin
  if p_student_id is null and p_coach_id is null then raise exception 'Billing owner is required'; end if;
  if p_coach_id is not null and p_student_id is null then raise exception 'Professional usage requires student_id'; end if;
  if p_operation_id is null or length(p_operation_id) = 0 then raise exception 'Billing operation id is required'; end if;
  if p_units is null or p_units <= 0 then raise exception 'Billing units must be positive'; end if;
  select e.plan_id, e.source, e.trial_id, e.starts_at, e.ends_at, p.code, p.audience
    into entitlement_plan, entitlement_source, entitlement_trial, entitlement_start, entitlement_end, plan_code_value, plan_audience
  from billing_entitlements e join billing_plans p on p.id = e.plan_id and p.active
  where e.status in ('trialing', 'active', 'past_due')
    and ((p_coach_id is not null and e.coach_id = p_coach_id) or (p_coach_id is null and e.student_id = p_student_id))
  order by e.updated_at desc limit 1;
  if not found then raise exception 'No active billing entitlement'; end if;
  if p_coach_id is null and plan_audience is distinct from 'student' then raise exception 'Student owner cannot use a professional plan'; end if;
  if p_coach_id is not null and plan_audience is distinct from 'professional' then raise exception 'Professional owner cannot use a student plan'; end if;
  if p_coach_id is not null then
    if not exists (select 1 from students s where s.id = p_student_id and s.coach_id = p_coach_id) then raise exception 'Student is outside professional ownership'; end if;
    if p_quota_key <> 'generations_per_active_student' then raise exception 'Professional usage must use per-student quota'; end if;
  elsif p_quota_key not in ('diets', 'workouts', 'interactions', 'whisper_minutes') then
    raise exception 'Student quota key is invalid';
  end if;
  if plan_code_value = 'student_pro' then raise exception 'PRO plan is not allowed to use AI or Whisper'; end if;
  select exists (select 1 from billing_plan_capabilities pc where pc.plan_id = entitlement_plan and pc.capability_code = p_capability and pc.enabled) into plan_capable;
  if plan_capable is distinct from true then raise exception 'Capability is not enabled for this entitlement'; end if;

  if entitlement_source = 'trial' then
    usage_source := 'trial'; usage_start := entitlement_start; usage_end := coalesce(entitlement_end, now() + interval '7 days');
  else
    usage_source := 'monthly';
    usage_start := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
    usage_end := (date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '1 month') at time zone 'America/Sao_Paulo';
  end if;
  if p_coach_id is null then
    insert into billing_usage_periods (plan_id, trial_id, student_id, source, period_start, period_end)
    values (entitlement_plan, entitlement_trial, p_student_id, usage_source, usage_start, usage_end)
    on conflict (student_id, period_start, source) where student_id is not null do nothing;
    select u.id into usage_period from billing_usage_periods u where u.student_id = p_student_id and u.period_start = usage_start and u.source = usage_source;
  else
    insert into billing_usage_periods (plan_id, trial_id, coach_id, source, period_start, period_end)
    values (entitlement_plan, entitlement_trial, p_coach_id, usage_source, usage_start, usage_end)
    on conflict (coach_id, period_start, source) where coach_id is not null do nothing;
    select u.id into usage_period from billing_usage_periods u where u.coach_id = p_coach_id and u.period_start = usage_start and u.source = usage_source;
  end if;
  if usage_period is null then raise exception 'Could not create billing usage period'; end if;
  operation_key := $q$billing:$q$ || p_operation_id || $q$:$q$ || p_capability || $q$:$q$ || p_quota_key;
  select x.reservation_id into reserved_id from billing_reserve_usage(usage_period, p_quota_key, p_units, operation_key, case when p_coach_id is not null then p_student_id else null end) x;
  reservation_id := reserved_id; period_id := usage_period; plan_code := plan_code_value; is_pro := false; return next;
end;
$fn$;



comment on function billing_authorize_usage(uuid, uuid, text, text, bigint, text) is
  'Server-side provider gate. It rejects inactive/mismatched audience, ownership violations and student PRO before atomically reserving quota.';




-- SECURITY DEFINER is intentionally not callable by anon/authenticated.
revoke execute on function billing_reserve_usage(uuid, text, bigint, text, uuid, timestamptz) from public;


revoke execute on function billing_confirm_usage(uuid, bigint, text) from public;


revoke execute on function billing_release_usage(uuid) from public;


revoke execute on function billing_redeem_coupon(uuid, uuid, uuid, text, text, integer, integer, timestamptz) from public;


revoke execute on function billing_authorize_usage(uuid, uuid, text, text, bigint, text) from public;



do $fn$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function billing_reserve_usage(uuid, text, bigint, text, uuid, timestamptz) to service_role;
    grant execute on function billing_confirm_usage(uuid, bigint, text) to service_role;
    grant execute on function billing_release_usage(uuid) to service_role;
    grant execute on function billing_redeem_coupon(uuid, uuid, uuid, text, text, integer, integer, timestamptz) to service_role;
    grant execute on function billing_authorize_usage(uuid, uuid, text, text, bigint, text) to service_role;
  end if;
end;
$fn$;




-- Replace the original nullable comparison trigger as well; the final trigger path is fail closed.
create or replace function billing_validate_coupon_redemption_owner()
returns trigger language plpgsql as $fn$
declare assigned_student uuid; assigned_coach uuid;
begin
  select c.assigned_student_id, c.assigned_coach_id into assigned_student, assigned_coach
  from billing_coupons c where c.id = new.coupon_id;
  if not found then raise exception 'Coupon does not exist'; end if;
  if assigned_student is not null and (new.student_id is null or assigned_student is distinct from new.student_id) then
    raise exception 'Student-assigned coupon requires the same student owner';
  end if;
  if assigned_coach is not null and (new.coach_id is null or assigned_coach is distinct from new.coach_id) then
    raise exception 'Professional-assigned coupon requires the same coach owner';
  end if;
  return new;
end;
$fn$;


create or replace function billing_validate_usage_period_owner()
returns trigger language plpgsql as $fn$
declare plan_audience billing_audience; trial_plan uuid; trial_student uuid; trial_coach uuid;
begin
  select p.audience into plan_audience from billing_plans p where p.id = new.plan_id and p.active;
  if not found then raise exception 'Usage period requires an active plan'; end if;
  if plan_audience = 'student' and (new.student_id is null or new.coach_id is not null) then raise exception 'Student usage period requires a student owner'; end if;
  if plan_audience = 'professional' and (new.coach_id is null or new.student_id is not null) then raise exception 'Professional usage period requires a coach owner'; end if;
  if new.source = 'trial' then
    select t.plan_id, t.student_id, t.coach_id into trial_plan, trial_student, trial_coach
    from billing_trials t where t.id = new.trial_id and t.status in ('granted', 'active');
    if not found or trial_plan is distinct from new.plan_id or trial_student is distinct from new.student_id or trial_coach is distinct from new.coach_id then
      raise exception 'Trial usage period does not match its trial';
    end if;
  end if;
  return new;
end;
$fn$;

create trigger billing_usage_period_owner_trigger
before insert or update of plan_id, trial_id, student_id, coach_id, source on billing_usage_periods
for each row execute function billing_validate_usage_period_owner();


-- Disambiguated confirmation output keeps the SQL column and PL/pgSQL output names separate.
create or replace function billing_confirm_usage(p_reservation_id uuid, p_units bigint, p_idempotency_key text)
returns table (reservation_id uuid, confirmation_id uuid, units_confirmed bigint)
language plpgsql security definer set search_path = public as $fn$
declare r billing_usage_reservations%rowtype; c billing_usage_confirmations%rowtype; confirmed_value bigint;
begin
  if p_units is null or p_units <= 0 then raise exception 'Confirmation units must be positive'; end if;
  select x.* into r from billing_usage_reservations x where x.id = p_reservation_id for update;
  if not found then raise exception 'Reservation does not exist'; end if;
  select x.* into c from billing_usage_confirmations x where x.reservation_id = p_reservation_id for update;
  if found then
    if c.idempotency_key is distinct from p_idempotency_key or c.units_confirmed is distinct from p_units then raise exception 'Confirmation idempotency key was reused with different input'; end if;
    return query select p_reservation_id, c.id, c.units_confirmed; return;
  end if;
  if r.status is distinct from 'reserved' then raise exception 'Only a reserved operation can be confirmed'; end if;
  if p_units > r.units_reserved then raise exception 'Confirmation exceeds reservation'; end if;
  insert into billing_usage_confirmations (reservation_id, idempotency_key, units_confirmed) values (p_reservation_id, p_idempotency_key, p_units) returning id, billing_usage_confirmations.units_confirmed into confirmation_id, confirmed_value;
  update billing_usage_reservations set status = 'confirmed', updated_at = now() where id = p_reservation_id;
  reservation_id := p_reservation_id; units_confirmed := confirmed_value; return next;
end;
$fn$;


-- Final trigger bindings use only the hardened implementations above.
create trigger billing_coupon_campaign_percentage_trigger
before insert or update of campaign_id, percentage on billing_coupons
for each row execute function billing_validate_coupon_campaign();

create trigger billing_trial_plan_trigger
before insert or update of plan_id, student_id, coach_id on billing_trials
for each row execute function billing_validate_trial_plan();

create trigger billing_pro_link_owner_trigger
before insert or update of status, consent_status, content_access_enabled, student_id, coach_id on billing_pro_links
for each row execute function billing_validate_pro_link_owner();

create trigger billing_reservation_student_scope_trigger
before insert or update of period_id, quota_key, student_id on billing_usage_reservations
for each row execute function billing_validate_reservation_student_scope();

create trigger billing_coupon_redemption_validation_trigger
before insert or update of coupon_id, student_id, coach_id, gross_amount_cents, discount_cents, redeemed_at on billing_coupon_redemptions
for each row execute function billing_validate_coupon_redemption();

-- Final billing hardening: temporal validity, explicit provider results and fail-closed transitions.
alter table billing_usage_reservations add column provider_result jsonb;
alter table billing_usage_reservations add constraint billing_usage_reservations_expiry_required check (expires_at is not null);
create index billing_usage_reservations_expiry_idx on billing_usage_reservations (period_id, quota_key, status, expires_at);

create or replace function billing_validate_trial_plan()
returns trigger language plpgsql as $fn$
declare
  plan_audience billing_audience; plan_trial_eligible boolean; plan_trial_days integer;
begin
  select p.audience, p.trial_eligible, p.trial_days into plan_audience, plan_trial_eligible, plan_trial_days from billing_plans p where p.id = new.plan_id;
  if not found then raise exception $q$Trial plan does not exist$q$; end if;
  if not exists (select 1 from billing_plans p where p.id = new.plan_id and p.active) then raise exception $q$Trial plan must be active$q$; end if;
  if plan_trial_eligible is distinct from true or plan_trial_days is distinct from 7 then raise exception $q$Only active seven-day trial eligible plans can grant a trial$q$; end if;
  if (new.student_id is null) = (new.coach_id is null) then raise exception $q$Trial must have exactly one owner$q$; end if;
  if new.ends_at is null or not (new.ends_at > new.starts_at) then raise exception $q$Trial dates are invalid$q$; end if;
  if new.status = $q$active$q$ and (new.starts_at > now() or not (new.ends_at > now())) then raise exception $q$Active trial must be inside its validity window$q$; end if;
  if new.status = $q$expired$q$ and new.ends_at > now() then raise exception $q$Expired trial cannot end in the future$q$; end if;
  if plan_audience = $q$student$q$ and (new.student_id is null or new.coach_id is not null) then raise exception $q$Student trial requires a student owner$q$; end if;
  if plan_audience = $q$professional$q$ and (new.coach_id is null or new.student_id is not null) then raise exception $q$Professional trial requires a coach owner$q$; end if;
  return new;
end;
$fn$;

create or replace function billing_validate_entitlement_invariants()
returns trigger language plpgsql as $fn$
declare
  plan_audience billing_audience; plan_code text; plan_active boolean;
  link_student uuid; link_coach uuid; link_status billing_pro_link_status; link_consent billing_consent_status; link_content boolean;
  trial_plan uuid; trial_student uuid; trial_coach uuid; trial_status billing_trial_status; trial_start timestamptz; trial_end timestamptz;
begin
  select p.audience, p.code, p.active into plan_audience, plan_code, plan_active from billing_plans p where p.id = new.plan_id;
  if not found then raise exception $q$Entitlement plan does not exist$q$; end if;
  if plan_audience = $q$student$q$ and (new.student_id is null or new.coach_id is not null) then raise exception $q$Student entitlement requires only a student owner$q$; end if;
  if plan_audience = $q$professional$q$ and (new.coach_id is null or new.student_id is not null) then raise exception $q$Professional entitlement requires only a coach owner$q$; end if;
  if new.status in ($q$trialing$q$, $q$active$q$, $q$past_due$q$, $q$paused$q$) then
    if plan_active is distinct from true then raise exception $q$Active entitlement requires an active plan$q$; end if;
    if new.starts_at > now() or (new.ends_at is not null and not (new.ends_at > now())) then raise exception $q$Active entitlement is outside its validity window$q$; end if;
  elsif new.status = $q$expired$q$ and (new.ends_at is null or new.ends_at > now()) then
    raise exception $q$Expired entitlement requires an ended period$q$;
  elsif new.status = $q$canceled$q$ and new.ends_at is null then
    raise exception $q$Canceled entitlement requires an end date$q$;
  end if;
  if new.source = $q$pro_invite$q$ then
    if plan_code is distinct from $q$student_pro$q$ or new.student_id is null or new.coach_id is not null or new.pro_link_id is null then raise exception $q$PRO entitlement requires the student PRO plan and a student owner$q$; end if;
    select l.student_id, l.coach_id, l.status, l.consent_status, l.content_access_enabled into link_student, link_coach, link_status, link_consent, link_content from billing_pro_links l where l.id = new.pro_link_id;
    if not found or link_student is distinct from new.student_id or link_status is distinct from $q$active$q$ or link_consent is distinct from $q$active$q$ or link_content is distinct from true then raise exception $q$PRO entitlement link is missing, inactive or inconsistent$q$; end if;
  elsif new.pro_link_id is not null then raise exception $q$Only pro_invite entitlements may reference a PRO link$q$; end if;
  if new.source = $q$trial$q$ then
    if new.trial_id is null or new.ends_at is null then raise exception $q$Trial entitlement requires a bounded trial$q$; end if;
    select t.plan_id, t.student_id, t.coach_id, t.status, t.starts_at, t.ends_at into trial_plan, trial_student, trial_coach, trial_status, trial_start, trial_end from billing_trials t where t.id = new.trial_id;
    if not found or trial_plan is distinct from new.plan_id or trial_student is distinct from new.student_id or trial_coach is distinct from new.coach_id or trial_start is distinct from new.starts_at or trial_end is distinct from new.ends_at then raise exception $q$Trial entitlement must reference the same eligible plan, owner and dates$q$; end if;
    if trial_status in ($q$expired$q$, $q$canceled$q$) and new.status in ($q$trialing$q$, $q$active$q$, $q$past_due$q$, $q$paused$q$) then raise exception $q$Expired or canceled trial cannot authorize an active entitlement$q$; end if;
    if new.status = $q$trialing$q$ and trial_status not in ($q$granted$q$, $q$active$q$) then raise exception $q$Trialing entitlement requires a granted or active trial$q$; end if;
  elsif new.trial_id is not null then raise exception $q$Only trial entitlements may reference a trial$q$; end if;
  return new;
end;
$fn$;

drop trigger if exists billing_entitlement_invariant_trigger on billing_entitlements;
create trigger billing_entitlement_invariant_trigger before insert or update of plan_id, student_id, coach_id, pro_link_id, trial_id, status, source, starts_at, ends_at on billing_entitlements for each row execute function billing_validate_entitlement_invariants();
drop trigger if exists billing_trial_plan_trigger on billing_trials;
create trigger billing_trial_plan_trigger before insert or update of plan_id, student_id, coach_id, status, starts_at, ends_at on billing_trials for each row execute function billing_validate_trial_plan();

-- Reservations expire before quota accounting; retries never revive an expired reservation.
drop function billing_reserve_usage(uuid, text, bigint, text, uuid, timestamptz);
create or replace function billing_reserve_usage(p_period_id uuid, p_quota_key text, p_units bigint, p_idempotency_key text, p_student_id uuid default null, p_expires_at timestamptz default null)
returns table (reservation_id uuid, reservation_status billing_reservation_status, units_reserved bigint, is_new boolean)
language plpgsql security definer set search_path = public as $fn$
declare
  period_plan uuid; period_source billing_period_source; period_student uuid; period_coach uuid; period_start timestamptz; period_end timestamptz;
  quota_scope billing_quota_scope; quota_limit bigint; consumed bigint; existing billing_usage_reservations%rowtype; effective_expiry timestamptz;
begin
  if p_units is null or not (p_units > 0) then raise exception $q$Reservation units must be positive$q$; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then raise exception $q$Reservation idempotency key is invalid$q$; end if;
  update billing_usage_reservations set status = $q$expired$q$, updated_at = now() where status = $q$reserved$q$ and expires_at is not null and not (expires_at > now());
  select r.* into existing from billing_usage_reservations r where r.idempotency_key = p_idempotency_key for update;
  if found then
    if existing.period_id is distinct from p_period_id or existing.quota_key is distinct from p_quota_key or existing.units_reserved is distinct from p_units or existing.student_id is distinct from p_student_id then raise exception $q$Reservation idempotency key was reused with different input$q$; end if;
    return query select existing.id, existing.status, existing.units_reserved, false; return;
  end if;
  select u.plan_id, u.source, u.student_id, u.coach_id, u.period_start, u.period_end into period_plan, period_source, period_student, period_coach, period_start, period_end from billing_usage_periods u where u.id = p_period_id for update;
  if not found then raise exception $q$Usage period does not exist$q$; end if;
  if period_start > now() or not (now() < period_end) then raise exception $q$Usage period is not active$q$; end if;
  select q.scope into quota_scope from billing_quota_definitions q where q.quota_key = p_quota_key;
  if not found then raise exception $q$Quota definition does not exist$q$; end if;
  if quota_scope = $q$active_student$q$ and p_student_id is null then raise exception $q$Per-student quota requires student_id$q$; end if;
  if quota_scope = $q$owner$q$ and p_student_id is not null then raise exception $q$Owner quota cannot use student_id$q$; end if;
  if period_student is not null and period_student is distinct from p_student_id then raise exception $q$Reservation student does not match period owner$q$; end if;
  if period_coach is not null and p_student_id is not null and not exists (select 1 from students s where s.id = p_student_id and s.coach_id = period_coach) then raise exception $q$Reservation student is outside professional ownership$q$; end if;
  select pq.limit_units into quota_limit from billing_plan_quotas pq where pq.plan_id = period_plan and pq.quota_key = p_quota_key and pq.bucket = case when period_source = $q$trial$q$ then $q$trial$q$::billing_quota_bucket else $q$monthly$q$::billing_quota_bucket end;
  if not found then raise exception $q$Quota is not configured for this plan and period source$q$; end if;
  select coalesce(sum(case when r.status = $q$reserved$q$ and r.expires_at > now() then r.units_reserved when r.status = $q$confirmed$q$ then coalesce(c.units_confirmed, 0) else 0 end), 0) into consumed from billing_usage_reservations r left join billing_usage_confirmations c on c.reservation_id = r.id where r.period_id = p_period_id and r.quota_key = p_quota_key and (quota_scope = $q$owner$q$ or r.student_id = p_student_id);
  if consumed > quota_limit - p_units then raise exception $q$Quota hard limit exceeded$q$; end if;
  effective_expiry := least(period_end, coalesce(p_expires_at, now() + interval $q$15 minutes$q$));
  if not (effective_expiry > now()) then raise exception $q$Reservation expiry must be in the future$q$; end if;
  insert into billing_usage_reservations (period_id, student_id, quota_key, units_reserved, idempotency_key, expires_at) values (p_period_id, p_student_id, p_quota_key, p_units, p_idempotency_key, effective_expiry) returning id, status, units_reserved into reservation_id, reservation_status, units_reserved;
  is_new := true; return next;
end;
$fn$;

create or replace function billing_expire_usage_reservations()
returns bigint language plpgsql security definer set search_path = public as $fn$
declare expired_count bigint;
begin
  update billing_usage_reservations set status = $q$expired$q$, updated_at = now() where status = $q$reserved$q$ and expires_at is not null and not (expires_at > now());
  get diagnostics expired_count = row_count;
  return expired_count;
end;
$fn$;

create or replace function billing_confirm_usage_with_result(p_reservation_id uuid, p_units bigint, p_idempotency_key text, p_provider_result jsonb default null)
returns table (reservation_id uuid, confirmation_id uuid, units_confirmed bigint)
language plpgsql security definer set search_path = public as $fn$
declare r billing_usage_reservations%rowtype; c billing_usage_confirmations%rowtype; confirmed_value bigint;
begin
  if p_units is null or not (p_units > 0) then raise exception $q$Confirmation units must be positive$q$; end if;
  select x.* into r from billing_usage_reservations x where x.id = p_reservation_id for update;
  if not found then raise exception $q$Reservation does not exist$q$; end if;
  select x.* into c from billing_usage_confirmations x where x.reservation_id = p_reservation_id for update;
  if found then
    if c.idempotency_key is distinct from p_idempotency_key or c.units_confirmed is distinct from p_units then raise exception $q$Confirmation idempotency key was reused with different input$q$; end if;
    return query select p_reservation_id, c.id, c.units_confirmed; return;
  end if;
  if r.status = $q$reserved$q$ and r.expires_at is not null and not (r.expires_at > now()) then
    update billing_usage_reservations set status = $q$expired$q$, updated_at = now() where id = p_reservation_id;
    raise exception $q$Reservation expired before confirmation$q$;
  end if;
  if r.status is distinct from $q$reserved$q$ then raise exception $q$Only a reserved operation can be confirmed$q$; end if;
  if p_units > r.units_reserved then raise exception $q$Confirmation exceeds reservation$q$; end if;
  insert into billing_usage_confirmations (reservation_id, idempotency_key, units_confirmed) values (p_reservation_id, p_idempotency_key, p_units) returning id, units_confirmed into confirmation_id, confirmed_value;
  update billing_usage_reservations set status = $q$confirmed$q$, provider_result = p_provider_result, updated_at = now() where id = p_reservation_id;
  reservation_id := p_reservation_id; units_confirmed := confirmed_value; return next;
end;
$fn$;

create or replace function billing_confirm_usage(p_reservation_id uuid, p_units bigint, p_idempotency_key text)
returns table (reservation_id uuid, confirmation_id uuid, units_confirmed bigint)
language plpgsql security definer set search_path = public as $fn$
begin
  return query select * from billing_confirm_usage_with_result(p_reservation_id, p_units, p_idempotency_key, null::jsonb);
end;
$fn$;

create or replace function billing_expire_usage_reservations()
returns bigint language plpgsql security definer set search_path = public as $fn$
declare expired_count bigint;
begin
  update billing_usage_reservations set status = $q$expired$q$, updated_at = now() where status = $q$reserved$q$ and expires_at is not null and not (expires_at > now());
  get diagnostics expired_count = row_count;
  return expired_count;
end;
$fn$;

-- The authorization gate is time-bound and returns reservation state/result for safe retries.
drop function billing_authorize_usage(uuid, uuid, text, text, bigint, text);
create or replace function billing_authorize_usage(p_student_id uuid, p_coach_id uuid, p_capability text, p_quota_key text, p_units bigint, p_operation_id text)
returns table (reservation_id uuid, period_id uuid, plan_code text, is_pro boolean, reservation_status billing_reservation_status, is_new boolean, provider_result jsonb)
language plpgsql security definer set search_path = public as $fn$
declare
  entitlement_plan uuid; entitlement_source billing_entitlement_source; entitlement_trial uuid; entitlement_start timestamptz; entitlement_end timestamptz; plan_code_value text; plan_audience billing_audience;
  plan_capable boolean; quota_scope billing_quota_scope; usage_source billing_period_source; usage_start timestamptz; usage_end timestamptz; usage_period uuid; operation_key text; reserved_id uuid; reserved_status billing_reservation_status; reserved_new boolean; reserved_result jsonb; reservation_student uuid; trial_status billing_trial_status;
begin
  if p_student_id is null and p_coach_id is null then raise exception $q$Billing owner is required$q$; end if;
  if p_coach_id is not null and p_student_id is null then raise exception $q$Professional usage requires student_id$q$; end if;
  if p_operation_id is null or length(p_operation_id) = 0 then raise exception $q$Billing operation id is required$q$; end if;
  if p_units is null or not (p_units > 0) then raise exception $q$Billing units must be positive$q$; end if;
  select e.plan_id, e.source, e.trial_id, e.starts_at, e.ends_at, p.code, p.audience, t.status into entitlement_plan, entitlement_source, entitlement_trial, entitlement_start, entitlement_end, plan_code_value, plan_audience, trial_status from billing_entitlements e join billing_plans p on p.id = e.plan_id and p.active left join billing_trials t on t.id = e.trial_id where e.status in ($q$trialing$q$, $q$active$q$, $q$past_due$q$, $q$paused$q$) and e.starts_at <= now() and (e.ends_at is null or e.ends_at > now()) and (e.source is distinct from $q$trial$q$ or (t.status in ($q$granted$q$, $q$active$q$) and t.starts_at <= now() and t.ends_at > now())) and ((p_coach_id is not null and e.coach_id = p_coach_id) or (p_coach_id is null and e.student_id = p_student_id)) order by e.updated_at desc limit 1;
  if not found then raise exception $q$No active billing entitlement$q$; end if;
  if p_coach_id is null and plan_audience is distinct from $q$student$q$ then raise exception $q$Student owner cannot use a professional plan$q$; end if;
  if p_coach_id is not null and plan_audience is distinct from $q$professional$q$ then raise exception $q$Professional owner cannot use a student plan$q$; end if;
  if p_coach_id is not null and not exists (select 1 from students s where s.id = p_student_id and s.coach_id = p_coach_id) then raise exception $q$Student is outside professional ownership$q$; end if;
  if p_capability = $q$whisper$q$ and p_quota_key is distinct from $q$whisper_minutes$q$ then raise exception $q$Whisper capability requires whisper_minutes quota$q$; end if;
  if p_capability = $q$ai_generation$q$ and p_quota_key = $q$whisper_minutes$q$ then raise exception $q$AI generation cannot consume whisper_minutes quota$q$; end if;
  if plan_audience = $q$professional$q$ and p_quota_key = $q$interactions$q$ then raise exception $q$Professional plans cannot consume the student interactions quota$q$; end if;
  if plan_audience = $q$student$q$ and p_quota_key = $q$generations_per_active_student$q$ then raise exception $q$Student plans cannot consume the professional per-student quota$q$; end if;
  select q.scope into quota_scope from billing_quota_definitions q where q.quota_key = p_quota_key;
  if not found then raise exception $q$Quota definition does not exist$q$; end if;
  select exists (select 1 from billing_plan_capabilities pc where pc.plan_id = entitlement_plan and pc.capability_code = p_capability and pc.enabled) into plan_capable;
  if plan_capable is distinct from true then raise exception $q$Capability is not enabled for this entitlement$q$; end if;
  if plan_code_value = $q$student_pro$q$ then raise exception $q$PRO plan is not allowed to use AI or Whisper$q$; end if;
  if entitlement_source = $q$trial$q$ then usage_source := $q$trial$q$; usage_start := entitlement_start; usage_end := entitlement_end; else usage_source := $q$monthly$q$; usage_start := date_trunc($q$month$q$, now() at time zone $q$America/Sao_Paulo$q$) at time zone $q$America/Sao_Paulo$q$; usage_end := (date_trunc($q$month$q$, now() at time zone $q$America/Sao_Paulo$q$) + interval $q$1 month$q$) at time zone $q$America/Sao_Paulo$q$; end if;
  reservation_student := case when quota_scope = $q$active_student$q$ then p_student_id else null end;
  if p_coach_id is null then insert into billing_usage_periods (plan_id, trial_id, student_id, source, period_start, period_end) values (entitlement_plan, entitlement_trial, p_student_id, usage_source, usage_start, usage_end) on conflict (student_id, period_start, source) where student_id is not null do nothing; select u.id into usage_period from billing_usage_periods u where u.student_id = p_student_id and u.period_start = usage_start and u.source = usage_source; else insert into billing_usage_periods (plan_id, trial_id, coach_id, source, period_start, period_end) values (entitlement_plan, entitlement_trial, p_coach_id, usage_source, usage_start, usage_end) on conflict (coach_id, period_start, source) where coach_id is not null do nothing; select u.id into usage_period from billing_usage_periods u where u.coach_id = p_coach_id and u.period_start = usage_start and u.source = usage_source; end if;
  if usage_period is null then raise exception $q$Could not create billing usage period$q$; end if;
  operation_key := $q$billing:$q$ || p_operation_id || $q$:$q$ || p_capability || $q$:$q$ || p_quota_key;
  select x.reservation_id, x.reservation_status, x.is_new, x.provider_result into reserved_id, reserved_status, reserved_new, reserved_result from billing_reserve_usage(usage_period, p_quota_key, p_units, operation_key, reservation_student) x;
  reservation_id := reserved_id; period_id := usage_period; plan_code := plan_code_value; is_pro := false; reservation_status := reserved_status; is_new := reserved_new; provider_result := reserved_result; return next;
end;
$fn$;

revoke execute on function billing_authorize_usage(uuid, uuid, text, text, bigint, text) from public;
revoke execute on function billing_confirm_usage_with_result(uuid, bigint, text, jsonb) from public;
revoke execute on function billing_expire_usage_reservations() from public;
do $fn$ begin if exists (select 1 from pg_roles where rolname = $q$service_role$q$) then grant execute on function billing_authorize_usage(uuid, uuid, text, text, bigint, text) to service_role; grant execute on function billing_reserve_usage(uuid, text, bigint, text, uuid, timestamptz) to service_role; grant execute on function billing_confirm_usage(uuid, bigint, text) to service_role; grant execute on function billing_confirm_usage_with_result(uuid, bigint, text, jsonb) to service_role; grant execute on function billing_release_usage(uuid) to service_role; grant execute on function billing_expire_usage_reservations() to service_role; end if; end; $fn$;

-- Coupon idempotency binds every immutable redemption input, including campaign and percentage.
create or replace function billing_redeem_coupon(p_coupon_id uuid, p_campaign_id uuid, p_student_id uuid, p_coach_id uuid, p_order_id text, p_idempotency_key text, p_gross_amount_cents integer, p_discount_cents integer, p_percentage smallint, p_redeemed_at timestamptz default now())
returns table (redemption_id uuid)
language plpgsql security definer set search_path = public as $fn$
declare existing_id uuid; existing_coupon uuid; existing_campaign uuid; existing_student uuid; existing_coach uuid; existing_order text; existing_gross integer; existing_discount integer; existing_percentage smallint; coupon_campaign uuid; coupon_percentage smallint;
begin
  if (p_student_id is null) = (p_coach_id is null) then raise exception $q$Redemption requires exactly one owner$q$; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then raise exception $q$Coupon idempotency key is invalid$q$; end if;
  select c.campaign_id, c.percentage into coupon_campaign, coupon_percentage from billing_coupons c where c.id = p_coupon_id;
  if not found then raise exception $q$Coupon does not exist$q$; end if;
  if coupon_campaign is distinct from p_campaign_id or coupon_percentage is distinct from p_percentage then raise exception $q$Coupon payload does not match the coupon$q$; end if;
  select r.id, r.coupon_id, cp.campaign_id, r.student_id, r.coach_id, r.order_id, r.gross_amount_cents, r.discount_cents, cp.percentage into existing_id, existing_coupon, existing_campaign, existing_student, existing_coach, existing_order, existing_gross, existing_discount, existing_percentage from billing_coupon_redemptions r join billing_coupons cp on cp.id = r.coupon_id where r.idempotency_key = p_idempotency_key for update;
  if found then
    if existing_coupon is distinct from p_coupon_id or existing_campaign is distinct from p_campaign_id or existing_student is distinct from p_student_id or existing_coach is distinct from p_coach_id or existing_order is distinct from p_order_id or existing_gross is distinct from p_gross_amount_cents or existing_discount is distinct from p_discount_cents or existing_percentage is distinct from p_percentage then raise exception $q$Coupon idempotency conflict: immutable payload mismatch$q$; end if;
    return query select existing_id; return;
  end if;
  if exists (select 1 from billing_coupon_redemptions r where r.order_id = p_order_id) then raise exception $q$Coupon stacking is not allowed$q$; end if;
  insert into billing_coupon_redemptions (coupon_id, student_id, coach_id, order_id, idempotency_key, gross_amount_cents, discount_cents, net_amount_cents, commission_base_cents, redeemed_at) values (p_coupon_id, p_student_id, p_coach_id, p_order_id, p_idempotency_key, p_gross_amount_cents, p_discount_cents, p_gross_amount_cents - p_discount_cents, p_gross_amount_cents - p_discount_cents, p_redeemed_at) returning id into redemption_id;
  return next;
end;
$fn$;

create or replace function billing_redeem_coupon(p_coupon_id uuid, p_student_id uuid, p_coach_id uuid, p_order_id text, p_idempotency_key text, p_gross_amount_cents integer, p_discount_cents integer, p_redeemed_at timestamptz default now())
returns table (redemption_id uuid)
language plpgsql security definer set search_path = public as $fn$
declare campaign_id_value uuid; percentage_value smallint;
begin
  select c.campaign_id, c.percentage into campaign_id_value, percentage_value from billing_coupons c where c.id = p_coupon_id;
  if not found then raise exception $q$Coupon does not exist$q$; end if;
  return query select * from billing_redeem_coupon(p_coupon_id, campaign_id_value, p_student_id, p_coach_id, p_order_id, p_idempotency_key, p_gross_amount_cents, p_discount_cents, percentage_value, p_redeemed_at);
end;
$fn$;

revoke execute on function billing_redeem_coupon(uuid, uuid, uuid, uuid, text, text, integer, integer, smallint, timestamptz) from public;

-- Legacy subscription projection: additive, deterministic and safe for webhook retries.
create or replace function billing_sync_legacy_subscription(p_subscription_id uuid)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare
  s record; mapped_plan uuid; mapped_code text; effective_status billing_entitlement_status; effective_start timestamptz; effective_end timestamptz; entitlement_id uuid;
begin
  select sub.id, sub.student_id, sub.coach_id, sub.status, sub.current_period_start, sub.current_period_end, sub.trial_ends_at, sub.canceled_at, sub.created_at, p.code as product_code into s from subscriptions sub left join products p on p.id = sub.product_id where sub.id = p_subscription_id;
  if not found then raise exception $q$Legacy subscription does not exist$q$; end if;
  mapped_code := case s.product_code when $q$student_basic$q$ then $q$student_starter$q$ when $q$student_ai$q$ then $q$student_full$q$ when $q$coach_starter$q$ then $q$professional_starter$q$ when $q$coach_pro$q$ then $q$professional_top$q$ else null end;
  if mapped_code is null then return null; end if;
  select p.id into mapped_plan from billing_plans p where p.code = mapped_code and p.active;
  if not found then raise exception $q$Legacy subscription product has no billing plan mapping$q$; end if;
  if (s.student_id is null) = (s.coach_id is null) then raise exception $q$Legacy subscription must have exactly one owner$q$; end if;
  effective_start := coalesce(s.current_period_start, s.created_at, now());
  effective_end := coalesce(s.current_period_end, s.trial_ends_at, s.canceled_at);
  effective_status := case when s.status in ($q$active$q$, $q$past_due$q$, $q$trialing$q$) and (effective_end is null or effective_end > now()) then case when s.status = $q$trialing$q$ then $q$trialing$q$::billing_entitlement_status when s.status = $q$past_due$q$ then $q$past_due$q$::billing_entitlement_status else $q$active$q$::billing_entitlement_status end when s.status in ($q$canceled$q$, $q$unpaid$q$) then $q$canceled$q$::billing_entitlement_status else $q$expired$q$::billing_entitlement_status end;
  if effective_status in ($q$canceled$q$, $q$expired$q$) and effective_end is null then effective_end := now(); end if;
  select e.id into entitlement_id from billing_entitlements e where e.source in ($q$purchase$q$, $q$trial$q$) and ((s.student_id is not null and e.student_id = s.student_id) or (s.coach_id is not null and e.coach_id = s.coach_id)) order by e.updated_at desc limit 1 for update;
  if entitlement_id is null then
    insert into billing_entitlements (plan_id, student_id, coach_id, status, source, starts_at, ends_at) values (mapped_plan, s.student_id, s.coach_id, effective_status, $q$purchase$q$, effective_start, effective_end) returning id into entitlement_id;
  else
    update billing_entitlements set plan_id = mapped_plan, student_id = s.student_id, coach_id = s.coach_id, trial_id = null, status = effective_status, source = $q$purchase$q$, starts_at = effective_start, ends_at = effective_end, updated_at = now() where id = entitlement_id;
  end if;
  return entitlement_id;
end;
$fn$;

do $fn$ declare row_data record; begin for row_data in select id from subscriptions loop perform billing_sync_legacy_subscription(row_data.id); end loop; end; $fn$;

revoke execute on function billing_sync_legacy_subscription(uuid) from public;
do $fn$ begin if exists (select 1 from pg_roles where rolname = $q$service_role$q$) then grant execute on function billing_sync_legacy_subscription(uuid) to service_role; grant execute on function billing_redeem_coupon(uuid, uuid, uuid, uuid, text, text, integer, integer, smallint, timestamptz) to service_role; end if; end; $fn$;

-- Scope trigger mirrors the owner versus active_student quota mapping.
create or replace function billing_validate_reservation_student_scope()
returns trigger language plpgsql as $fn$
declare period_student uuid; period_coach uuid; quota_scope billing_quota_scope;
begin
  select u.student_id, u.coach_id into period_student, period_coach from billing_usage_periods u where u.id = new.period_id;
  if not found then raise exception $q$Reservation period does not exist$q$; end if;
  select q.scope into quota_scope from billing_quota_definitions q where q.quota_key = new.quota_key;
  if not found then raise exception $q$Reservation quota does not exist$q$; end if;
  if quota_scope = $q$active_student$q$ and new.student_id is null then raise exception $q$Per-student quota reservations require student_id$q$; end if;
  if quota_scope = $q$owner$q$ and new.student_id is not null then raise exception $q$Owner quota reservations cannot carry student_id$q$; end if;
  if period_student is not null and period_student is distinct from new.student_id then raise exception $q$Reservation student does not match usage owner$q$; end if;
  if period_coach is not null and quota_scope = $q$active_student$q$ and not exists (select 1 from students s where s.id = new.student_id and s.coach_id = period_coach) then raise exception $q$Reservation student is outside professional ownership$q$; end if;
  return new;
end;
$fn$;
