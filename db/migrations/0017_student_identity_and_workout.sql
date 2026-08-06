-- Sprint 3-5: identidade do aluno, onboarding e execução de treino.
-- Esta migration é aditiva. Não altera nenhuma migration anterior.
-- Rollback manual (somente após parar os clientes novos):
--   drop function if exists public.apply_student_workout_operation(uuid,text,text,jsonb,text);
--   drop function if exists public.redeem_student_invite(uuid,text,text,text);
--   drop table if exists public.workout_sets, public.workout_sessions, public.student_operation_records;
--   alter table public.students drop column if exists communications_consent_at;
--   alter table public.students drop column if exists data_processing_consent_at;
--   alter table public.students drop column if exists privacy_consent_at;
--   alter table public.students drop column if exists auth_user_id;

alter table public.students add column if not exists auth_user_id uuid;
alter table public.students add column if not exists privacy_consent_at timestamptz;
alter table public.students add column if not exists data_processing_consent_at timestamptz;
alter table public.students add column if not exists communications_consent_at timestamptz;

create unique index if not exists students_auth_user_uidx
  on public.students (auth_user_id) where auth_user_id is not null;

alter table public.invite_codes add column if not exists redeemed_by_auth_user_id uuid;
create index if not exists invite_codes_auth_user_idx
  on public.invite_codes (redeemed_by_auth_user_id) where redeemed_by_auth_user_id is not null;

-- A operation record is scoped to the authenticated student, not to a coach.
-- The payload hash prevents accidental reuse of an operation_id for another effect.
create table if not exists public.student_operation_records (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  operation_id text not null check (length(operation_id) between 8 and 200),
  operation_kind text not null check (length(operation_kind) between 1 and 80),
  request_hash text not null check (length(request_hash) between 32 and 128),
  status text not null check (status in ('pending', 'accepted', 'rejected', 'conflict')),
  response_body jsonb,
  error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (auth_user_id, operation_id)
);

create table if not exists public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  plan_id uuid not null references public.plans(id) on delete restrict,
  session_key text not null check (length(session_key) between 1 and 120),
  session_date date not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (student_id, plan_id, session_date)
);

create table if not exists public.workout_sets (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.workout_sessions(id) on delete cascade,
  exercise_index smallint not null check (exercise_index >= 0),
  set_index smallint not null check (set_index >= 0),
  weight_kg numeric(6,2) not null check (weight_kg between 0 and 1000),
  reps smallint not null check (reps between 0 and 1000),
  completed_at timestamptz not null default now(),
  operation_id text not null check (length(operation_id) between 8 and 200),
  unique (session_id, exercise_index, set_index),
  unique (operation_id)
);

create index if not exists workout_sessions_student_date_idx
  on public.workout_sessions (student_id, session_date desc);
create index if not exists workout_sets_session_idx on public.workout_sets (session_id, exercise_index, set_index);

alter table public.student_operation_records enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.workout_sets enable row level security;

-- `auth_user_id` is intentionally not a foreign key: auth.users is managed by
-- Supabase and the legacy coaches table follows the same compatibility pattern.
create or replace function public.current_student_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.students where auth_user_id = public.current_auth_uid()
$$;

create policy students_self_select on public.students
  for select to authenticated
  using (auth_user_id = public.current_auth_uid());
create policy students_self_update on public.students
  for update to authenticated
  using (auth_user_id = public.current_auth_uid())
  with check (auth_user_id = public.current_auth_uid());

create policy anamneses_of_student on public.anamneses
  for select to authenticated
  using (student_id = public.current_student_id());
create policy plans_of_student on public.plans
  for select to authenticated
  using (student_id = public.current_student_id());
create policy workout_sessions_of_student on public.workout_sessions
  for all to authenticated
  using (student_id = public.current_student_id())
  with check (student_id = public.current_student_id());
create policy workout_sets_of_student on public.workout_sets
  for all to authenticated
  using (exists (
    select 1 from public.workout_sessions ws
    where ws.id = workout_sets.session_id and ws.student_id = public.current_student_id()
  ))
  with check (exists (
    select 1 from public.workout_sessions ws
    where ws.id = workout_sets.session_id and ws.student_id = public.current_student_id()
  ));
create policy student_operation_records_self on public.student_operation_records
  for select to authenticated using (auth_user_id = public.current_auth_uid());

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, update on public.students to authenticated;
    grant select on public.anamneses, public.plans to authenticated;
    grant select, insert, update on public.workout_sessions, public.workout_sets to authenticated;
    grant select on public.student_operation_records to authenticated;
    grant execute on function public.current_student_id() to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.student_operation_records, public.workout_sessions, public.workout_sets to service_role;
    grant execute on function public.current_student_id() to service_role;
  end if;
end;
$$;

create or replace function public.redeem_student_invite(
  p_auth_user_id uuid,
  p_code text,
  p_operation_id text,
  p_request_hash text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  prior student_operation_records%rowtype;
  invite invite_codes%rowtype;
  student students%rowtype;
  student_exists boolean := false;
  coach_seat_limit integer;
  occupied_seats integer;
  result jsonb;
  normalized_code text;
begin
  select * into prior from student_operation_records
    where auth_user_id = p_auth_user_id and operation_id = p_operation_id for update;
  if found then
    if prior.request_hash is distinct from p_request_hash then
      raise exception using errcode = '22023', message = 'operation_id_reused_with_different_payload';
    end if;
    return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id));
  end if;
  insert into student_operation_records(auth_user_id, operation_id, operation_kind, request_hash, status)
    values (p_auth_user_id, p_operation_id, 'redeem_invite', p_request_hash, 'pending');

  normalized_code := upper(regexp_replace(trim(p_code), '[^A-Za-z0-9]', '', 'g'));
  select * into invite from invite_codes
    where code = normalized_code and kind = 'student_invite' and redeemed_at is null
    for update;
  if not found then
    result := jsonb_build_object('status', 'rejected', 'operationId', p_operation_id,
      'error', jsonb_build_object('code', 'invite_not_found', 'error', 'convite não encontrado ou expirado'));
    update student_operation_records set status = 'rejected', error_code = 'invite_not_found', response_body = result, completed_at = now()
      where auth_user_id = p_auth_user_id and operation_id = p_operation_id;
    return result;
  end if;
  if invite.expires_at < now() then
    result := jsonb_build_object('status', 'rejected', 'operationId', p_operation_id,
      'error', jsonb_build_object('code', 'invite_expired', 'error', 'convite expirado'));
    update student_operation_records set status = 'rejected', error_code = 'invite_expired', response_body = result, completed_at = now()
      where auth_user_id = p_auth_user_id and operation_id = p_operation_id;
    return result;
  end if;

  select * into student from students where auth_user_id = p_auth_user_id for update;
  student_exists := found;
  if found and student.coach_id is not null and student.coach_id <> invite.coach_id then
    result := jsonb_build_object('status', 'rejected', 'operationId', p_operation_id,
      'error', jsonb_build_object('code', 'student_already_linked', 'error', 'aluno já está vinculado a outro coach'));
    update student_operation_records set status = 'rejected', error_code = 'student_already_linked', response_body = result, completed_at = now()
      where auth_user_id = p_auth_user_id and operation_id = p_operation_id;
    return result;
  end if;
  if not found and invite.redeemed_by_student_id is not null then
    select * into student from students where id = invite.redeemed_by_student_id for update;
    student_exists := found;
    if not found or (student.auth_user_id is not null and student.auth_user_id <> p_auth_user_id) then
      result := jsonb_build_object('status', 'rejected', 'operationId', p_operation_id,
        'error', jsonb_build_object('code', 'invite_already_redeemed', 'error', 'convite já foi resgatado'));
      update student_operation_records set status = 'rejected', error_code = 'invite_already_redeemed', response_body = result, completed_at = now()
        where auth_user_id = p_auth_user_id and operation_id = p_operation_id;
      return result;
    end if;
  end if;
  if not found then
    select * into student from students where auth_user_id = p_auth_user_id for update;
    student_exists := found;
  end if;
  if not student_exists or student.coach_id is null then
    select seat_limit into coach_seat_limit from coaches where id = invite.coach_id for update;
    select count(*) into occupied_seats from students where coach_id = invite.coach_id and status in ('active', 'pending_anamnesis');
    if occupied_seats >= coalesce(coach_seat_limit, 0) then
      result := jsonb_build_object('status', 'rejected', 'operationId', p_operation_id,
        'error', jsonb_build_object('code', 'seat_limit_reached', 'error', 'limite de alunos ativos atingido'));
      update student_operation_records set status = 'rejected', error_code = 'seat_limit_reached', response_body = result, completed_at = now()
        where auth_user_id = p_auth_user_id and operation_id = p_operation_id;
      return result;
    end if;
  end if;
  if not student_exists then
    insert into students(auth_user_id, coach_id, profile, status)
      values (p_auth_user_id, invite.coach_id, 'coached', 'pending_anamnesis') returning * into student;
  elsif student.auth_user_id is null then
    update students set auth_user_id = p_auth_user_id, coach_id = invite.coach_id,
      profile = 'coached', invited_by_coach_at = now(), updated_at = now()
      where id = student.id returning * into student;
  end if;
  update invite_codes set redeemed_at = now(), redeemed_by_student_id = student.id,
    redeemed_by_auth_user_id = p_auth_user_id where id = invite.id;
  result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id,
    'studentId', student.id, 'coachId', invite.coach_id);
  update student_operation_records set status = 'accepted', response_body = result, completed_at = now()
    where auth_user_id = p_auth_user_id and operation_id = p_operation_id;
  return result;
exception when unique_violation then
  select * into prior from student_operation_records
    where auth_user_id = p_auth_user_id and operation_id = p_operation_id;
  if found and prior.request_hash = p_request_hash then return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id)); end if;
  raise;
end;
$$;

create or replace function public.apply_student_anamnesis_operation(
  p_student_id uuid,
  p_operation_id text,
  p_payload jsonb,
  p_request_hash text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  student_user uuid;
  prior student_operation_records%rowtype;
  current_anamnesis anamneses%rowtype;
  next_version integer;
  completed_at_value timestamptz;
  result jsonb;
  answers_value jsonb := coalesce(p_payload->'answers', '{}'::jsonb);
  student_patch_value jsonb := coalesce(p_payload->'studentPatch', '{}'::jsonb);
  columns_value jsonb := coalesce(p_payload->'anamnesisColumns', '{}'::jsonb);
begin
  select auth_user_id into student_user from students where id = p_student_id;
  if student_user is null then raise exception using errcode = '42501', message = 'student_identity_required'; end if;
  select * into prior from student_operation_records where auth_user_id = student_user and operation_id = p_operation_id for update;
  if found then
    if prior.request_hash is distinct from p_request_hash then raise exception using errcode = '22023', message = 'operation_id_reused_with_different_payload'; end if;
    return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id));
  end if;
  insert into student_operation_records(auth_user_id, operation_id, operation_kind, request_hash, status)
    values (student_user, p_operation_id, 'save_anamnesis', p_request_hash, 'pending');
  completed_at_value := case when coalesce((p_payload->>'completed')::boolean, false) then now() else null end;
  select * into current_anamnesis from anamneses where student_id = p_student_id order by version desc limit 1 for update;
  if found and current_anamnesis.completed_at is null then
    update anamneses set answers = answers_value,
      weight_kg = case when columns_value ? 'weight_kg' then (columns_value->>'weight_kg')::numeric else anamneses.weight_kg end,
      activity_level = case when columns_value ? 'activity_level' then (columns_value->>'activity_level')::activity_level else anamneses.activity_level end,
      goal = case when columns_value ? 'goal' then (columns_value->>'goal')::goal_kind else anamneses.goal end,
      training_days_per_week = case when columns_value ? 'training_days_per_week' then (columns_value->>'training_days_per_week')::smallint else anamneses.training_days_per_week end,
      has_chronic_condition = case when columns_value ? 'has_chronic_condition' then (columns_value->>'has_chronic_condition')::boolean else anamneses.has_chronic_condition end,
      chronic_conditions = case when columns_value ? 'chronic_conditions' then array(select jsonb_array_elements_text(columns_value->'chronic_conditions')) else anamneses.chronic_conditions end,
      takes_medication = case when columns_value ? 'takes_medication' then (columns_value->>'takes_medication')::boolean else anamneses.takes_medication end,
      medications = case when columns_value ? 'medications' then array(select jsonb_array_elements_text(columns_value->'medications')) else anamneses.medications end,
      food_allergies = case when columns_value ? 'food_allergies' then array(select jsonb_array_elements_text(columns_value->'food_allergies')) else anamneses.food_allergies end,
      dietary_restrictions = case when columns_value ? 'dietary_restrictions' then array(select jsonb_array_elements_text(columns_value->'dietary_restrictions')) else anamneses.dietary_restrictions end,
      injuries = case when columns_value ? 'injuries' then array(select jsonb_array_elements_text(columns_value->'injuries')) else anamneses.injuries end,
      is_pregnant_or_breastfeeding = case when columns_value ? 'is_pregnant_or_breastfeeding' then (columns_value->>'is_pregnant_or_breastfeeding')::boolean else anamneses.is_pregnant_or_breastfeeding end,
      has_eating_disorder_history = case when columns_value ? 'has_eating_disorder_history' then (columns_value->>'has_eating_disorder_history')::boolean else anamneses.has_eating_disorder_history end,
      completed_at = completed_at_value, updated_at = now()
      where id = current_anamnesis.id returning * into current_anamnesis;
  else
    select coalesce(max(version), 0) + 1 into next_version from anamneses where student_id = p_student_id;
    insert into anamneses(student_id, version, answers, weight_kg, activity_level, goal, training_days_per_week,
      has_chronic_condition, chronic_conditions, takes_medication, medications, food_allergies,
      dietary_restrictions, injuries, is_pregnant_or_breastfeeding, has_eating_disorder_history, completed_at)
    values (p_student_id, next_version, answers_value,
      nullif(columns_value->>'weight_kg', '')::numeric, nullif(columns_value->>'activity_level', '')::activity_level,
      nullif(columns_value->>'goal', '')::goal_kind, nullif(columns_value->>'training_days_per_week', '')::smallint,
      coalesce((columns_value->>'has_chronic_condition')::boolean, false), coalesce(array(select jsonb_array_elements_text(columns_value->'chronic_conditions')), '{}'),
      coalesce((columns_value->>'takes_medication')::boolean, false), coalesce(array(select jsonb_array_elements_text(columns_value->'medications')), '{}'),
      coalesce(array(select jsonb_array_elements_text(columns_value->'food_allergies')), '{}'), coalesce(array(select jsonb_array_elements_text(columns_value->'dietary_restrictions')), '{}'),
      coalesce(array(select jsonb_array_elements_text(columns_value->'injuries')), '{}'), coalesce((columns_value->>'is_pregnant_or_breastfeeding')::boolean, false),
      coalesce((columns_value->>'has_eating_disorder_history')::boolean, false), completed_at_value)
      returning * into current_anamnesis;
  end if;
  update students set
    full_name = case when student_patch_value ? 'full_name' then student_patch_value->>'full_name' else students.full_name end,
    birth_date = case when student_patch_value ? 'birth_date' then (student_patch_value->>'birth_date')::date else students.birth_date end,
    sex = case when student_patch_value ? 'sex' then (student_patch_value->>'sex')::biological_sex else students.sex end,
    height_cm = case when student_patch_value ? 'height_cm' then (student_patch_value->>'height_cm')::numeric else students.height_cm end,
    status = case when completed_at_value is not null then 'active' else status end, updated_at = now()
    where id = p_student_id;
  result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'anamnesisId', current_anamnesis.id);
  update student_operation_records set status = 'accepted', response_body = result, completed_at = now()
    where auth_user_id = student_user and operation_id = p_operation_id;
  return result;
exception when unique_violation then
  select * into prior from student_operation_records where auth_user_id = student_user and operation_id = p_operation_id;
  if found and prior.request_hash = p_request_hash then return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id)); end if;
  raise;
end;
$$;

create or replace function public.apply_student_workout_operation(
  p_student_id uuid,
  p_operation_id text,
  p_action text,
  p_payload jsonb,
  p_request_hash text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  student_user uuid;
  prior student_operation_records%rowtype;
  session_row workout_sessions%rowtype;
  set_row workout_sets%rowtype;
  plan_row plans%rowtype;
  result jsonb;
begin
  select auth_user_id into student_user from students where id = p_student_id;
  if student_user is null then raise exception using errcode = '42501', message = 'student_identity_required'; end if;
  select * into prior from student_operation_records
    where auth_user_id = student_user and operation_id = p_operation_id for update;
  if found then
    if prior.request_hash is distinct from p_request_hash then raise exception using errcode = '22023', message = 'operation_id_reused_with_different_payload'; end if;
    return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id));
  end if;
  insert into student_operation_records(auth_user_id, operation_id, operation_kind, request_hash, status)
    values (student_user, p_operation_id, 'workout_' || p_action, p_request_hash, 'pending');
  if p_action = 'start' then
    select * into plan_row from plans where id = (p_payload->>'planId')::uuid
      and student_id = p_student_id and kind = 'workout' and status = 'active';
    if not found then raise exception using errcode = '42501', message = 'workout_plan_not_found'; end if;
    insert into workout_sessions(student_id, plan_id, session_key, session_date)
      values (p_student_id, plan_row.id, left(p_payload->>'sessionKey', 120), (p_payload->>'sessionDate')::date)
      on conflict (student_id, plan_id, session_date) do update set session_key = excluded.session_key
      returning * into session_row;
    result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'session', to_jsonb(session_row));
  elsif p_action = 'set' then
    select * into session_row from workout_sessions where id = (p_payload->>'sessionId')::uuid and student_id = p_student_id for update;
    if not found or session_row.status = 'completed' then raise exception using errcode = '42501', message = 'workout_session_not_found'; end if;
    insert into workout_sets(session_id, exercise_index, set_index, weight_kg, reps, operation_id)
      values (session_row.id, (p_payload->>'exerciseIndex')::smallint, (p_payload->>'setIndex')::smallint,
        (p_payload->>'weightKg')::numeric, (p_payload->>'reps')::smallint, p_operation_id)
      on conflict (session_id, exercise_index, set_index) do update set
        weight_kg = excluded.weight_kg, reps = excluded.reps, completed_at = now(), operation_id = excluded.operation_id
      returning * into set_row;
    result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'set', to_jsonb(set_row));
  elsif p_action = 'complete' then
    update workout_sessions set status = 'completed', completed_at = coalesce(completed_at, now())
      where id = (p_payload->>'sessionId')::uuid and student_id = p_student_id returning * into session_row;
    if not found then raise exception using errcode = '42501', message = 'workout_session_not_found'; end if;
    result := jsonb_build_object('status', 'accepted', 'operationId', p_operation_id, 'session', to_jsonb(session_row));
  else
    raise exception using errcode = '22023', message = 'invalid_workout_action';
  end if;
  update student_operation_records set status = 'accepted', response_body = result, completed_at = now()
    where auth_user_id = student_user and operation_id = p_operation_id;
  return result;
exception when unique_violation then
  select * into prior from student_operation_records where auth_user_id = student_user and operation_id = p_operation_id;
  if found and prior.request_hash = p_request_hash then return coalesce(prior.response_body, jsonb_build_object('status', prior.status, 'operationId', p_operation_id)); end if;
  raise;
end;
$$;

revoke all on function public.redeem_student_invite(uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.apply_student_anamnesis_operation(uuid,text,jsonb,text) from public, anon, authenticated;
revoke all on function public.apply_student_workout_operation(uuid,text,text,jsonb,text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.redeem_student_invite(uuid,text,text,text) to service_role;
    grant execute on function public.apply_student_anamnesis_operation(uuid,text,jsonb,text) to service_role;
    grant execute on function public.apply_student_workout_operation(uuid,text,text,jsonb,text) to service_role;
  end if;
end;
$$;
