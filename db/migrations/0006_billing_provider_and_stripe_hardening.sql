-- Additive billing hardening. This migration is intentionally not applied by this change.
-- SECURITY DEFINER routines below lock their rows and expose only idempotent transitions.

alter table payments add column if not exists stripe_subscription_id text;
create index if not exists payments_stripe_subscription_idx on payments (stripe_subscription_id) where stripe_subscription_id is not null;
alter table billing_usage_reservations add column if not exists provider_operation_id text;

DO $$
begin
  if not exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
    where t.typname = 'billing_reservation_status' and e.enumlabel = 'provider_succeeded') then
    alter type billing_reservation_status add value 'provider_succeeded';
  end if;
end;
$$;

alter table billing_usage_reservations drop constraint if exists billing_usage_reservations_reconciliation_state_check;
alter table billing_usage_reservations add constraint billing_usage_reservations_reconciliation_state_check
  check (reconciliation_state in ('none', 'provider_succeeded', 'reconciliation_pending', 'retryable'));

-- Starter and student PRO are not Whisper-authorized. This is server-side and fail-closed.
update billing_plan_capabilities pc set enabled = false
from billing_plans p
where p.id = pc.plan_id and p.code in ('professional_starter', 'student_pro')
  and pc.capability_code = 'whisper';

-- Backfill one deterministic current entitlement per subscription. Historical rows cannot
-- win over an active one; source_subscription_id is the projection key.
with candidates as (
  select distinct on (s.id) e.id as entitlement_id, s.id as subscription_id,
         s.stripe_event_created_at
  from subscriptions s
  join billing_entitlements e
    on ((s.student_id is not null and e.student_id = s.student_id)
        or (s.coach_id is not null and e.coach_id = s.coach_id))
   and e.source in ('purchase', 'trial') and e.source_subscription_id is null
  where s.status in ('active', 'trialing', 'past_due')
    and (s.status <> 'trialing' or coalesce(s.current_period_end, s.trial_ends_at)
         > coalesce(s.current_period_start, s.created_at))
  order by s.id,
    case when e.status in ('trialing', 'active', 'past_due') then 0 else 1 end,
    coalesce(s.current_period_end, s.trial_ends_at, s.canceled_at) desc nulls last,
    s.updated_at desc, e.updated_at desc, e.id desc
)
update billing_entitlements e set source_subscription_id = c.subscription_id,
  source_event_created_at = c.stripe_event_created_at, updated_at = now()
from candidates c where e.id = c.entitlement_id
  and not exists (select 1 from billing_entitlements x where x.source_subscription_id = c.subscription_id);

create unique index if not exists billing_entitlements_source_subscription_uidx
  on billing_entitlements (source_subscription_id) where source_subscription_id is not null;
create index if not exists subscriptions_projection_order_idx
  on subscriptions (stripe_subscription_id, stripe_event_created_at desc, updated_at desc);

create or replace function billing_sync_legacy_subscription(
  p_subscription_id uuid, p_event_created_at timestamptz
)
returns uuid
language plpgsql security definer set search_path = public as $fn$
declare
  s record; mapped_plan uuid; mapped_code text; effective_status billing_entitlement_status;
  effective_start timestamptz; effective_end timestamptz; entitlement_id uuid;
  existing_event timestamptz; invalid_trial boolean := false;
begin
  select sub.id, sub.student_id, sub.coach_id, sub.status, sub.current_period_start,
    sub.current_period_end, sub.trial_ends_at, sub.canceled_at, sub.created_at,
    sub.stripe_event_created_at, p.code as product_code
  into s from subscriptions sub left join products p on p.id = sub.product_id
  where sub.id = p_subscription_id;
  if not found then raise exception 'Legacy subscription does not exist'; end if;

  if p_event_created_at is not null and s.stripe_event_created_at is not null
     and p_event_created_at < s.stripe_event_created_at then
    select e.id into entitlement_id from billing_entitlements e
    where e.source_subscription_id = p_subscription_id;
    return entitlement_id;
  end if;

  mapped_code := case s.product_code
    when 'student_basic' then 'student_starter'
    when 'student_ai' then 'student_full'
    when 'coach_starter' then 'professional_starter'
    when 'coach_pro' then 'professional_top'
    else null end;
  if mapped_code is null then return null; end if;
  select p.id into mapped_plan from billing_plans p where p.code = mapped_code and p.active;
  if not found then raise exception 'Legacy subscription product has no billing plan mapping'; end if;
  if (s.student_id is null) = (s.coach_id is null) then
    raise exception 'Legacy subscription must have exactly one owner';
  end if;

  effective_start := coalesce(s.current_period_start, s.created_at, now());
  effective_end := case when s.status = 'trialing'
    then coalesce(s.current_period_end, s.trial_ends_at)
    else coalesce(s.current_period_end, s.canceled_at) end;
  invalid_trial := s.status = 'trialing'
    and (effective_start >= now() or effective_end is null or effective_end <= effective_start or effective_end <= now());
  if invalid_trial then
    effective_start := least(effective_start, now() - interval '1 second');
    effective_end := now() - interval '1 millisecond';
  end if;

  effective_status := case
    when invalid_trial then 'expired'::billing_entitlement_status
    when s.status in ('active', 'past_due', 'trialing')
      and (effective_end is null or effective_end > now()) then
      case when s.status = 'trialing' then 'trialing'::billing_entitlement_status
           when s.status = 'past_due' then 'past_due'::billing_entitlement_status
           else 'active'::billing_entitlement_status end
    when s.status in ('canceled', 'unpaid') then 'canceled'::billing_entitlement_status
    else 'expired'::billing_entitlement_status end;
  if effective_status in ('canceled', 'expired') and effective_end is null then
    effective_end := least(effective_start + interval '1 second', now() - interval '1 millisecond');
    if effective_end <= effective_start then effective_start := effective_end - interval '1 second'; end if;
  end if;

  update subscriptions set stripe_event_created_at = case
    when p_event_created_at is null then stripe_event_created_at
    when stripe_event_created_at is null then p_event_created_at
    when p_event_created_at > stripe_event_created_at then p_event_created_at
    else stripe_event_created_at end, reconciliation_status = 'resolved', reconciliation_error = null
  where id = p_subscription_id;

  select e.id, e.source_event_created_at into entitlement_id, existing_event
  from billing_entitlements e where e.source_subscription_id = p_subscription_id for update;

  if entitlement_id is null and effective_status in ('trialing', 'active', 'past_due') then
    select e.id, e.source_event_created_at into entitlement_id, existing_event
    from billing_entitlements e
    where ((s.student_id is not null and e.student_id = s.student_id)
       or (s.coach_id is not null and e.coach_id = s.coach_id))
      and e.status in ('trialing', 'active', 'past_due')
    order by e.source_event_created_at desc nulls last, e.updated_at desc, e.id desc
    limit 1 for update;
    if entitlement_id is not null and existing_event is not null
       and p_event_created_at is not null and existing_event >= p_event_created_at then
      return entitlement_id;
    end if;
  end if;

  if entitlement_id is null then
    insert into billing_entitlements (plan_id, student_id, coach_id, status, source, starts_at, ends_at, source_subscription_id, source_event_created_at)
    values (mapped_plan, s.student_id, s.coach_id, effective_status, 'purchase', effective_start, effective_end, p_subscription_id, p_event_created_at)
    returning id into entitlement_id;
  else
    update billing_entitlements set plan_id = mapped_plan, student_id = s.student_id, coach_id = s.coach_id,
      trial_id = null, status = effective_status, source = 'purchase', starts_at = effective_start, ends_at = effective_end,
      source_subscription_id = p_subscription_id, source_event_created_at = p_event_created_at, updated_at = now()
    where id = entitlement_id;
  end if;
  return entitlement_id;
end;
$fn$;

create or replace function billing_sync_legacy_subscription(p_subscription_id uuid)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare event_version timestamptz;
begin
  select stripe_event_created_at into event_version from subscriptions where id = p_subscription_id;
  return billing_sync_legacy_subscription(p_subscription_id, coalesce(event_version, now()));
end;
$fn$;

revoke execute on function billing_sync_legacy_subscription(uuid, timestamptz) from public;
revoke execute on function billing_sync_legacy_subscription(uuid) from public;
do $fn$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function billing_sync_legacy_subscription(uuid, timestamptz) to service_role;
    grant execute on function billing_sync_legacy_subscription(uuid) to service_role;
  end if;
end; $fn$;

-- Provider results are persisted before quota confirmation. The operation prefix binds the result to the request.
create or replace function billing_store_provider_result(p_reservation_id uuid, p_operation_id text, p_provider_result jsonb)
returns boolean language plpgsql security definer set search_path = public as $fn$
declare r billing_usage_reservations%rowtype;
begin
  if p_operation_id is null or length(p_operation_id) not between 1 and 200 then raise exception 'Provider operation id is invalid'; end if;
  if p_provider_result is null then raise exception 'Provider result is required'; end if;
  select * into r from billing_usage_reservations where id = p_reservation_id for update;
  if not found then raise exception 'Reservation does not exist'; end if;
  if position(('billing:' || p_operation_id || ':') in r.idempotency_key) <> 1 then raise exception 'Provider operation does not match reservation'; end if;
  if r.status in ('provider_succeeded', 'confirmed') then
    if r.provider_result is distinct from p_provider_result then raise exception 'Provider result idempotency conflict'; end if;
    return true;
  end if;
  if r.status is distinct from 'reserved' then raise exception 'Reservation cannot store provider result'; end if;
  update billing_usage_reservations set provider_result = p_provider_result, provider_operation_id = p_operation_id,
    status = 'provider_succeeded', reconciliation_state = 'provider_succeeded', provider_attempts = provider_attempts + 1,
    last_provider_error = null, updated_at = now() where id = p_reservation_id;
  return true;
end;
$fn$;

create or replace function billing_confirm_usage_with_result(p_reservation_id uuid, p_units bigint, p_idempotency_key text, p_provider_result jsonb default null)
returns table (reservation_id uuid, confirmation_id uuid, units_confirmed bigint)
language plpgsql security definer set search_path = public as $fn$
declare r billing_usage_reservations%rowtype; c billing_usage_confirmations%rowtype; confirmed_value bigint;
begin
  if p_units is null or p_units <= 0 then raise exception 'Confirmation units must be positive'; end if;
  select * into r from billing_usage_reservations where id = p_reservation_id for update;
  if not found then raise exception 'Reservation does not exist'; end if;
  select * into c from billing_usage_confirmations where reservation_id = p_reservation_id for update;
  if found then
    if c.idempotency_key is distinct from p_idempotency_key or c.units_confirmed is distinct from p_units then raise exception 'Confirmation idempotency key was reused with different input'; end if;
    if p_provider_result is not null and r.provider_result is distinct from p_provider_result then raise exception 'Provider result idempotency conflict'; end if;
    return query select p_reservation_id, c.id, c.units_confirmed; return;
  end if;
  if r.status not in ('reserved', 'provider_succeeded') then raise exception 'Only a reserved or provider-succeeded operation can be confirmed'; end if;
  if r.status = 'provider_succeeded' and r.provider_result is null then raise exception 'Provider-succeeded operation has no persisted result'; end if;
  if r.status = 'reserved' and p_provider_result is null then raise exception 'Provider result must be stored before confirmation'; end if;
  if p_provider_result is not null and r.provider_result is not null and r.provider_result is distinct from p_provider_result then raise exception 'Provider result idempotency conflict'; end if;
  if p_units > r.units_reserved then raise exception 'Confirmation exceeds reservation'; end if;
  insert into billing_usage_confirmations (reservation_id, idempotency_key, units_confirmed) values (p_reservation_id, p_idempotency_key, p_units) returning id, units_confirmed into confirmation_id, confirmed_value;
  update billing_usage_reservations set status = 'confirmed', reconciliation_state = 'none', provider_result = coalesce(provider_result, p_provider_result), updated_at = now() where id = p_reservation_id;
  reservation_id := p_reservation_id; units_confirmed := confirmed_value; return next;
end;
$fn$;

revoke execute on function billing_store_provider_result(uuid, text, jsonb) from public;
do $fn$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function billing_store_provider_result(uuid, text, jsonb) to service_role; end if;
end; $fn$;
comment on function billing_store_provider_result(uuid, text, jsonb) is 'Stores a non-null provider result idempotently before quota confirmation; SECURITY DEFINER is restricted to service_role.';

-- Redemption time is server-owned; near-time client values are normalized and stale/future values rejected.
create or replace function billing_validate_coupon_redemption()
returns trigger language plpgsql as $fn$
declare campaign_id_value uuid; campaign_percentage smallint; campaign_starts timestamptz; campaign_ends timestamptz; campaign_active boolean;
  coupon_starts timestamptz; coupon_expires timestamptz; coupon_active boolean; assigned_student uuid; assigned_coach uuid; expected_discount bigint;
begin
  if new.redeemed_at is not null and abs(extract(epoch from (new.redeemed_at - now()))) > 5 then
    raise exception 'Coupon redemption timestamp must be server time';
  end if;
  new.redeemed_at := now();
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
