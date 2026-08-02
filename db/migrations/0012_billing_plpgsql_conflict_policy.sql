-- The v2 reservation function has an output column named `status` and also
-- references billing_usage_reservations.status. Recreate it with the compiler
-- directive in the function body; ALTER FUNCTION cannot change this setting
-- on the managed Supabase role.

create or replace function public.billing_reserve_usage_v2(
  p_period_id uuid,
  p_quota_key text,
  p_units bigint,
  p_idempotency_key text,
  p_student_id uuid default null,
  p_expires_at timestamptz default null
)
returns table (
  reservation_id uuid,
  period_id uuid,
  plan_code text,
  is_pro boolean,
  status public.billing_reservation_status,
  is_new boolean,
  provider_result jsonb,
  reconciliation_state text,
  units_reserved bigint
)
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_column
declare
  v_plan_code text;
  v_is_pro boolean;
  v_period_plan uuid;
  v_period_source public.billing_period_source;
  v_period_student uuid;
  v_period_coach uuid;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_scope public.billing_quota_scope;
  v_limit bigint;
  v_consumed bigint;
  v_expiry timestamptz;
  v_existing public.billing_usage_reservations%rowtype;
  v_id uuid;
  v_status public.billing_reservation_status;
  v_units bigint;
  v_provider_result jsonb;
  v_reconciliation_state text;
begin
  if p_units is null or not (p_units > 0) then
    raise exception 'Reservation units must be positive';
  end if;
  if p_idempotency_key is null or pg_catalog.length(p_idempotency_key) not between 8 and 200 then
    raise exception 'Reservation idempotency key is invalid';
  end if;

  select u.plan_id, p.code, (p.code = 'student_pro'), u.source,
    u.student_id, u.coach_id, u.period_start, u.period_end
  into v_period_plan, v_plan_code, v_is_pro, v_period_source,
    v_period_student, v_period_coach, v_period_start, v_period_end
  from public.billing_usage_periods u
  join public.billing_plans p on p.id = u.plan_id
  where u.id = p_period_id
  for update;
  if not found then raise exception 'Usage period does not exist'; end if;

  update public.billing_usage_reservations
  set status = 'expired'::public.billing_reservation_status, updated_at = pg_catalog.now()
  where billing_usage_reservations.status = 'reserved'::public.billing_reservation_status
    and expires_at is not null and not (expires_at > pg_catalog.now());

  select r.* into v_existing
  from public.billing_usage_reservations r
  where r.idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_existing.period_id is distinct from p_period_id
      or v_existing.quota_key is distinct from p_quota_key
      or v_existing.units_reserved is distinct from p_units
      or v_existing.student_id is distinct from p_student_id then
      raise exception 'Reservation idempotency key was reused with different input';
    end if;
    reservation_id := v_existing.id;
    period_id := p_period_id;
    plan_code := v_plan_code;
    is_pro := v_is_pro;
    status := v_existing.status;
    is_new := false;
    provider_result := v_existing.provider_result;
    reconciliation_state := v_existing.reconciliation_state;
    units_reserved := v_existing.units_reserved;
    return next;
    return;
  end if;

  if v_period_start > pg_catalog.now() or not (pg_catalog.now() < v_period_end) then
    raise exception 'Usage period is not active';
  end if;
  select q.scope into v_scope
  from public.billing_quota_definitions q
  where q.quota_key = p_quota_key;
  if not found then raise exception 'Quota definition does not exist'; end if;
  if v_period_student is not null and p_student_id is distinct from v_period_student then
    raise exception 'Student owner quota must retain the period student_id';
  end if;
  if v_period_coach is not null and v_scope = 'active_student'::public.billing_quota_scope
    and p_student_id is null then
    raise exception 'Professional per-student quota requires student_id';
  end if;
  if v_period_coach is not null and v_scope = 'owner'::public.billing_quota_scope
    and p_student_id is not null then
    raise exception 'Professional owner quota must use coach scope';
  end if;
  if v_period_coach is not null and p_student_id is not null
    and not exists (
      select 1 from public.students s
      where s.id = p_student_id and s.coach_id = v_period_coach
    ) then
    raise exception 'Reservation student is outside professional ownership';
  end if;

  select pq.limit_units into v_limit
  from public.billing_plan_quotas pq
  where pq.plan_id = v_period_plan
    and pq.quota_key = p_quota_key
    and pq.bucket = case
      when v_period_source = 'trial'::public.billing_period_source
        then 'trial'::public.billing_quota_bucket
      else 'monthly'::public.billing_quota_bucket
    end;
  if not found then raise exception 'Quota is not configured for this plan and period source'; end if;

  select coalesce(pg_catalog.sum(
    case
      when r.status = 'reserved'::public.billing_reservation_status
        and r.expires_at > pg_catalog.now() then r.units_reserved
      when r.status = 'confirmed'::public.billing_reservation_status
        then coalesce(c.units_confirmed, 0)
      else 0
    end
  ), 0)::bigint into v_consumed
  from public.billing_usage_reservations r
  left join public.billing_usage_confirmations c on c.reservation_id = r.id
  where r.period_id = p_period_id and r.quota_key = p_quota_key
    and (
      (v_scope = 'active_student'::public.billing_quota_scope and r.student_id = p_student_id)
      or (v_scope = 'owner'::public.billing_quota_scope and v_period_student is not null and r.student_id = v_period_student)
      or (v_scope = 'owner'::public.billing_quota_scope and v_period_coach is not null and r.student_id is null)
    );
  if v_consumed > v_limit - p_units then raise exception 'Quota hard limit exceeded'; end if;
  v_expiry := least(v_period_end, coalesce(p_expires_at, pg_catalog.now() + interval '15 minutes'));
  if not (v_expiry > pg_catalog.now()) then raise exception 'Reservation expiry must be in the future'; end if;

  insert into public.billing_usage_reservations
    (period_id, student_id, quota_key, units_reserved, idempotency_key, expires_at)
  values (p_period_id, p_student_id, p_quota_key, p_units, p_idempotency_key, v_expiry)
  returning id, status, units_reserved, provider_result, reconciliation_state
  into v_id, v_status, v_units, v_provider_result, v_reconciliation_state;
  reservation_id := v_id;
  period_id := p_period_id;
  plan_code := v_plan_code;
  is_pro := v_is_pro;
  status := v_status;
  is_new := true;
  provider_result := v_provider_result;
  reconciliation_state := v_reconciliation_state;
  units_reserved := v_units;
  return next;
end;
$fn$;
