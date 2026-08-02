-- Student-owned plans use owner quotas but still carry the student_id so usage
-- remains attributable. Professional owner quotas must remain owner-scoped;
-- only professional active_student quotas carry a student_id.

create or replace function public.billing_validate_reservation_student_scope()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  period_student uuid;
  period_coach uuid;
  quota_scope billing_quota_scope;
begin
  select u.student_id, u.coach_id
  into period_student, period_coach
  from billing_usage_periods u
  where u.id = new.period_id;
  if not found then raise exception 'Reservation period does not exist'; end if;

  select q.scope into quota_scope
  from billing_quota_definitions q
  where q.quota_key = new.quota_key;
  if not found then raise exception 'Reservation quota does not exist'; end if;

  if quota_scope = 'active_student'::billing_quota_scope and new.student_id is null then
    raise exception 'Per-student quota reservations require student_id';
  end if;
  if period_student is not null and period_student is distinct from new.student_id then
    raise exception 'Reservation student does not match usage owner';
  end if;
  if period_coach is not null and quota_scope = 'owner'::billing_quota_scope
    and new.student_id is not null then
    raise exception 'Professional owner quota reservations cannot carry student_id';
  end if;
  if period_coach is not null and quota_scope = 'active_student'
    and not exists (
      select 1 from students s
      where s.id = new.student_id and s.coach_id = period_coach
    ) then
    raise exception 'Reservation student is outside professional ownership';
  end if;
  return new;
end;
$fn$;
