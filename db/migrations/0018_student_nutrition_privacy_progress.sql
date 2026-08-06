-- Sprints 6-7: nutrition, progress, private media, privacy and student sync.
-- Additive migration.  The API remains authoritative; no local SQLite table is
-- introduced and previous migrations are intentionally immutable.

create table if not exists public.student_nutrition_adherence (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  reference_date date not null,
  followed_plan boolean not null default false,
  water_liters numeric(3,1) check (water_liters between 0 and 15),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, reference_date)
);

create table if not exists public.student_nutrition_entries (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  reference_date date not null,
  meal_name text not null check (length(meal_name) between 1 and 120),
  description text not null check (length(description) between 1 and 4000),
  is_favorite boolean not null default false,
  repeated_from_date date,
  operation_id text not null check (length(operation_id) between 8 and 200),
  created_at timestamptz not null default now(),
  unique (student_id, operation_id)
);

create index if not exists student_nutrition_adherence_date_idx
  on public.student_nutrition_adherence(student_id, reference_date desc);
create index if not exists student_nutrition_entries_date_idx
  on public.student_nutrition_entries(student_id, reference_date desc, created_at desc);

create table if not exists public.student_privacy_consents (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  consent_kind text not null check (consent_kind in ('privacy', 'data_processing', 'communications', 'progress_photos', 'professional_sharing')),
  granted boolean not null,
  granted_at timestamptz,
  revoked_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (student_id, consent_kind)
);

create table if not exists public.student_progress_photos (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  storage_path text not null unique check (length(storage_path) between 8 and 500),
  captured_on date not null default current_date,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists student_progress_photos_student_idx
  on public.student_progress_photos(student_id, created_at desc)
  where deleted_at is null;

create table if not exists public.student_data_export_requests (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  student_id uuid,
  operation_id text not null check (length(operation_id) between 8 and 200),
  status text not null default 'requested' check (status in ('requested', 'processing', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (auth_user_id, operation_id)
);

create table if not exists public.student_account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique,
  operation_id text not null check (length(operation_id) between 8 and 200),
  status text not null default 'accepted' check (status in ('accepted', 'failed')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.student_nutrition_adherence enable row level security;
alter table public.student_nutrition_entries enable row level security;
alter table public.student_privacy_consents enable row level security;
alter table public.student_progress_photos enable row level security;
alter table public.student_data_export_requests enable row level security;
alter table public.student_account_deletion_requests enable row level security;

create policy student_nutrition_adherence_self on public.student_nutrition_adherence
  for all to authenticated using (student_id = public.current_student_id())
  with check (student_id = public.current_student_id());
create policy student_nutrition_entries_self on public.student_nutrition_entries
  for all to authenticated using (student_id = public.current_student_id())
  with check (student_id = public.current_student_id());
create policy student_privacy_consents_self on public.student_privacy_consents
  for all to authenticated using (student_id = public.current_student_id())
  with check (student_id = public.current_student_id());
create policy student_progress_photos_self on public.student_progress_photos
  for all to authenticated using (student_id = public.current_student_id())
  with check (student_id = public.current_student_id());
create policy student_data_exports_self on public.student_data_export_requests
  for select to authenticated using (auth_user_id = public.current_auth_uid());
create policy student_account_deletions_self on public.student_account_deletion_requests
  for select to authenticated using (auth_user_id = public.current_auth_uid());

create or replace function public.apply_student_nutrition_operation(
  p_student_id uuid,
  p_operation_id text,
  p_action text,
  p_payload jsonb,
  p_request_hash text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  auth_id uuid;
  prior student_operation_records%rowtype;
  day_value date := (p_payload->>'referenceDate')::date;
  row_value student_nutrition_adherence%rowtype;
  entry_value student_nutrition_entries%rowtype;
  copied jsonb := '[]'::jsonb;
  source_entry record;
  result jsonb;
begin
  select auth_user_id into auth_id from students where id = p_student_id;
  if auth_id is null then raise exception using errcode = '42501', message = 'student_identity_required'; end if;
  select * into prior from student_operation_records where auth_user_id = auth_id and operation_id = p_operation_id for update;
  if found then
    if prior.request_hash is distinct from p_request_hash then raise exception using errcode = '22023', message = 'operation_id_reused_with_different_payload'; end if;
    return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id));
  end if;
  insert into student_operation_records(auth_user_id, operation_id, operation_kind, request_hash, status)
    values (auth_id, p_operation_id, 'nutrition', p_request_hash, 'pending');

  if p_action in ('follow_plan', 'water') then
    insert into student_nutrition_adherence(student_id, reference_date, followed_plan, water_liters)
      values (p_student_id, day_value,
        coalesce((p_payload->>'followedPlan')::boolean, false),
        nullif(p_payload->>'waterLiters', '')::numeric)
    on conflict (student_id, reference_date) do update set
      followed_plan = case when p_action = 'follow_plan' then true else student_nutrition_adherence.followed_plan end,
      water_liters = case when p_action = 'water' then excluded.water_liters else student_nutrition_adherence.water_liters end,
      updated_at = now()
    returning * into row_value;
    result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'adherence', to_jsonb(row_value));
  elsif p_action = 'log_meal' then
    insert into student_nutrition_entries(student_id, reference_date, meal_name, description, is_favorite, operation_id)
      values (p_student_id, day_value, p_payload->>'mealName', p_payload->>'description', coalesce((p_payload->>'isFavorite')::boolean, false), p_operation_id)
      returning * into entry_value;
    result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'entry', to_jsonb(entry_value));
  elsif p_action = 'repeat_yesterday' then
    for source_entry in select * from student_nutrition_entries
      where student_id = p_student_id and reference_date = day_value - 1 order by created_at
    loop
      insert into student_nutrition_entries(student_id, reference_date, meal_name, description, is_favorite, repeated_from_date, operation_id)
        values (p_student_id, day_value, source_entry.meal_name, source_entry.description, source_entry.is_favorite, source_entry.reference_date, p_operation_id || ':' || source_entry.id)
        returning * into entry_value;
      copied := copied || jsonb_build_array(to_jsonb(entry_value));
    end loop;
    result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'entries', copied);
  else
    result := jsonb_build_object('status', 'rejected', 'operationId', p_operation_id,
      'error', jsonb_build_object('code', 'invalid_action', 'error', 'ação nutricional inválida'));
  end if;

  update student_operation_records set status = case when result->>'status' = 'accepted' then 'accepted' else 'rejected' end,
    response_body = result, error_code = result->'error'->>'code', completed_at = now()
    where auth_user_id = auth_id and operation_id = p_operation_id;
  return result;
exception when unique_violation then
  select * into prior from student_operation_records where auth_user_id = auth_id and operation_id = p_operation_id;
  if found and prior.request_hash = p_request_hash then return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id)); end if;
  raise;
end;
$$;

create or replace function public.apply_student_tracking_operation(
  p_student_id uuid,
  p_operation_id text,
  p_entity text,
  p_payload jsonb,
  p_request_hash text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  auth_id uuid;
  prior student_operation_records%rowtype;
  written_checkin checkins%rowtype;
  written_measurement measurements%rowtype;
  result jsonb;
begin
  select auth_user_id into auth_id from students where id = p_student_id;
  if auth_id is null then raise exception using errcode = '42501', message = 'student_identity_required'; end if;
  select * into prior from student_operation_records where auth_user_id = auth_id and operation_id = p_operation_id for update;
  if found then
    if prior.request_hash is distinct from p_request_hash then raise exception using errcode = '22023', message = 'operation_id_reused_with_different_payload'; end if;
    return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id));
  end if;
  insert into student_operation_records(auth_user_id, operation_id, operation_kind, request_hash, status)
    values (auth_id, p_operation_id, 'tracking_' || p_entity, p_request_hash, 'pending');

  if p_entity = 'checkin' then
    if exists (select 1 from checkins where student_id = p_student_id
      and kind = coalesce(nullif(p_payload->>'kind', ''), 'weekly')::checkin_kind
      and reference_date = (p_payload->>'referenceDate')::date) then
      result := jsonb_build_object('status', 'conflict', 'operationId', p_operation_id,
        'error', jsonb_build_object('code', 'append_only_conflict', 'error', 'check-in existente não é sobrescrito'));
    else
      insert into checkins(student_id, kind, reference_date, diet_adherence_pct, workout_completed, weight_kg,
        sleep_hours, water_liters, energy_level, mood, notes)
      values (p_student_id, coalesce(nullif(p_payload->>'kind', ''), 'weekly')::checkin_kind,
        (p_payload->>'referenceDate')::date, nullif(p_payload->>'dietAdherencePct', '')::smallint,
        nullif(p_payload->>'workoutCompleted', '')::boolean, nullif(p_payload->>'weightKg', '')::numeric,
        nullif(p_payload->>'sleepHours', '')::numeric, nullif(p_payload->>'waterLiters', '')::numeric,
        nullif(p_payload->>'energyLevel', '')::smallint, nullif(p_payload->>'mood', '')::smallint,
        p_payload->>'notes') returning * into written_checkin;
      result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'checkin', to_jsonb(written_checkin));
    end if;
  elsif p_entity = 'measurement' then
    insert into measurements(student_id, measured_at, weight_kg, body_fat_pct, waist_cm, hip_cm, chest_cm, arm_cm,
      arm_left_relaxed_cm, arm_right_relaxed_cm, arm_left_contracted_cm, arm_right_contracted_cm, thigh_cm,
      thigh_left_cm, thigh_right_cm, forearm_left_cm, forearm_right_cm, calf_cm, calf_left_cm, calf_right_cm,
      neck_cm, notes, source)
    values (p_student_id, coalesce(nullif(p_payload->>'measuredAt', '')::timestamptz, now()),
      nullif(p_payload->>'weightKg', '')::numeric, nullif(p_payload->>'bodyFatPct', '')::numeric,
      nullif(p_payload->>'waistCm', '')::numeric, nullif(p_payload->>'hipCm', '')::numeric,
      nullif(p_payload->>'chestCm', '')::numeric, nullif(p_payload->>'armCm', '')::numeric,
      nullif(p_payload->>'armLeftRelaxedCm', '')::numeric, nullif(p_payload->>'armRightRelaxedCm', '')::numeric,
      nullif(p_payload->>'armLeftContractedCm', '')::numeric, nullif(p_payload->>'armRightContractedCm', '')::numeric,
      nullif(p_payload->>'thighCm', '')::numeric, nullif(p_payload->>'thighLeftCm', '')::numeric,
      nullif(p_payload->>'thighRightCm', '')::numeric, nullif(p_payload->>'forearmLeftCm', '')::numeric,
      nullif(p_payload->>'forearmRightCm', '')::numeric, nullif(p_payload->>'calfCm', '')::numeric,
      nullif(p_payload->>'calfLeftCm', '')::numeric, nullif(p_payload->>'calfRightCm', '')::numeric,
      nullif(p_payload->>'neckCm', '')::numeric, p_payload->>'notes', 'student')
    returning * into written_measurement;
    result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'measurement', to_jsonb(written_measurement));
  else
    result := jsonb_build_object('status', 'rejected', 'operationId', p_operation_id,
      'error', jsonb_build_object('code', 'unsupported_entity', 'error', 'entidade não habilitada'));
  end if;

  update student_operation_records set status = case when result->>'status' = 'accepted' then 'accepted' else result->>'status' end,
    response_body = result, error_code = result->'error'->>'code', completed_at = now()
    where auth_user_id = auth_id and operation_id = p_operation_id;
  return result;
exception when unique_violation then
  select * into prior from student_operation_records where auth_user_id = auth_id and operation_id = p_operation_id;
  if found and prior.request_hash = p_request_hash then return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id)); end if;
  raise;
end;
$$;

revoke all on function public.apply_student_nutrition_operation(uuid, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.apply_student_tracking_operation(uuid, text, text, jsonb, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update, delete on public.student_nutrition_adherence, public.student_nutrition_entries, public.student_privacy_consents, public.student_progress_photos to authenticated;
    grant select on public.student_data_export_requests, public.student_account_deletion_requests to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.student_nutrition_adherence, public.student_nutrition_entries, public.student_privacy_consents, public.student_progress_photos, public.student_data_export_requests, public.student_account_deletion_requests to service_role;
    grant execute on function public.apply_student_nutrition_operation(uuid, text, text, jsonb, text) to service_role;
    grant execute on function public.apply_student_tracking_operation(uuid, text, text, jsonb, text) to service_role;
  end if;
end;
$$;

-- Storage must remain private. Policies are intentionally omitted here because
-- the service role creates signed URLs after API ownership and consent checks.
