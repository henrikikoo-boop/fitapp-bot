-- 0041: corrige billing_authorize_usage_v2 e billing_reserve_usage_v2 —
-- ambas ainda referenciavam students.coach_id, coluna removida em
-- 0026_remove_professional_flow.sql. A checagem de "aluno pertence a este
-- coach" vive dentro da CONDIÇÃO do próprio `if`, então o Postgres precisa
-- validar a coluna ao planejar a expressão booleana inteira — mesmo quando
-- v_period_coach/p_coach_id são null e o ramo nunca dispararia em runtime, a
-- referência a uma coluna inexistente já falha no parse. Resultado prático:
-- toda chamada a billing_authorize_usage_v2 (ou seja, toda reserva de cota
-- de IA — segunda opinião, Coach IA, avaliação por foto, resumo de
-- progresso, geração de dieta/treino) lançava "column s.coach_id does not
-- exist" para 100% dos alunos, sem exceção.
--
-- A checagem de posse (coach dono de que aluno) não tem mais como ser
-- satisfeita de verdade — não existe mais relação coach↔aluno no schema — e
-- o ramo `p_coach_id is not null` só é alcançável pelo painel de coach, que
-- já está inacessível desde a Fase 2 (auth quebrada, tabela `coaches`
-- removida). Corrigir a checagem em vez de só removê-la criaria uma
-- ilusão de segurança sobre uma tabela que não existe; a opção segura é
-- remover o ramo morto, não inventar uma checagem nova.
--
-- Corpo completo reproduzido via pg_get_functiondef() da instância viva
-- antes desta correção — só os dois trechos com s.coach_id foram alterados.

create or replace function public.billing_authorize_usage_v2(
  p_student_id uuid,
  p_coach_id uuid,
  p_capability text,
  p_quota_key text,
  p_units bigint,
  p_operation_id text
)
returns table (
  reservation_id uuid, period_id uuid, plan_code text, is_pro boolean,
  status billing_reservation_status, is_new boolean, provider_result jsonb,
  reconciliation_state text, units_reserved bigint
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_plan_id uuid;
  v_source public.billing_entitlement_source;
  v_trial_id uuid;
  v_entitlement_start timestamptz;
  v_entitlement_end timestamptz;
  v_plan_code text;
  v_audience public.billing_audience;
  v_trial_status public.billing_trial_status;
  v_capable boolean;
  v_scope public.billing_quota_scope;
  v_period_source public.billing_period_source;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_period_id uuid;
  v_operation_key text;
  v_reservation_student uuid;
  v_is_pro boolean;
  v_reserved_id uuid;
  v_reserved_period uuid;
  v_reserved_plan text;
  v_reserved_pro boolean;
  v_reserved_status public.billing_reservation_status;
  v_reserved_new boolean;
  v_provider_result jsonb;
  v_reconciliation_state text;
  v_reservation_units bigint;
begin
  if p_student_id is null and p_coach_id is null then raise exception 'Billing owner is required'; end if;
  if p_operation_id is null or pg_catalog.length(p_operation_id) not between 1 and 200 then
    raise exception 'Billing operation id is invalid';
  end if;
  if p_capability is null or p_quota_key is null then raise exception 'Capability and quota are required'; end if;
  if p_units is null or not (p_units > 0) then raise exception 'Billing units must be positive'; end if;

  select e.plan_id, e.source, e.trial_id, e.starts_at, e.ends_at, p.code, p.audience, t.status
  into v_plan_id, v_source, v_trial_id, v_entitlement_start, v_entitlement_end, v_plan_code, v_audience, v_trial_status
  from public.billing_entitlements e
  join public.billing_plans p on p.id = e.plan_id and p.active
  left join public.billing_trials t on t.id = e.trial_id
  where e.status in (
      'trialing'::public.billing_entitlement_status, 'active'::public.billing_entitlement_status,
      'past_due'::public.billing_entitlement_status, 'paused'::public.billing_entitlement_status
    )
    and e.starts_at <= pg_catalog.now()
    and (e.ends_at is null or e.ends_at > pg_catalog.now())
    and (
      e.source is distinct from 'trial'::public.billing_entitlement_source
      or (
        t.status in ('granted'::public.billing_trial_status, 'active'::public.billing_trial_status)
        and t.starts_at <= pg_catalog.now() and t.ends_at > pg_catalog.now()
      )
    )
    and ((p_coach_id is not null and e.coach_id = p_coach_id) or (p_coach_id is null and e.student_id = p_student_id))
  order by e.updated_at desc
  limit 1;
  if not found then raise exception 'No active billing entitlement'; end if;
  if p_coach_id is null and v_audience is distinct from 'student'::public.billing_audience then
    raise exception 'Student owner cannot use a professional plan';
  end if;
  if p_coach_id is not null and v_audience is distinct from 'professional'::public.billing_audience then
    raise exception 'Professional owner cannot use a student plan';
  end if;

  -- (0026 removeu students.coach_id; a checagem de posse coach→aluno que
  -- vivia aqui nunca mais pode ser satisfeita e o ramo p_coach_id is not
  -- null só seria alcançável pelo painel de coach, já inacessível.)

  if p_capability not in ('ai_generation', 'whisper') then raise exception 'Unsupported provider capability'; end if;
  if p_capability = 'whisper' and p_quota_key is distinct from 'whisper_minutes' then
    raise exception 'Whisper capability requires whisper_minutes quota';
  end if;
  if p_capability = 'ai_generation' and p_quota_key in ('whisper_minutes', 'interactions') then
    raise exception 'AI generation quota is incompatible';
  end if;
  select q.scope into v_scope from public.billing_quota_definitions q where q.quota_key = p_quota_key;
  if not found then raise exception 'Quota definition does not exist'; end if;
  if p_coach_id is null and v_scope = 'active_student'::public.billing_quota_scope then
    raise exception 'Student plans cannot consume professional per-student quota';
  end if;
  if p_coach_id is not null and v_scope = 'active_student'::public.billing_quota_scope and p_student_id is null then
    raise exception 'Professional per-student quota requires student_id';
  end if;
  if p_coach_id is not null and v_scope = 'owner'::public.billing_quota_scope and p_student_id is not null then
    raise exception 'Professional owner quota must use coach scope';
  end if;
  select exists (
    select 1 from public.billing_plan_capabilities pc
    where pc.plan_id = v_plan_id and pc.capability_code = p_capability and pc.enabled
  ) into v_capable;
  if v_capable is distinct from true then raise exception 'Capability is not enabled for this entitlement'; end if;
  v_is_pro := v_plan_code = 'student_pro';
  if v_is_pro then raise exception 'PRO plan is not allowed to use AI or Whisper'; end if;

  if v_source = 'trial'::public.billing_entitlement_source then
    v_period_source := 'trial'::public.billing_period_source;
    v_period_start := v_entitlement_start;
    v_period_end := v_entitlement_end;
  else
    v_period_source := 'monthly'::public.billing_period_source;
    v_period_start := pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
    v_period_end := (pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Sao_Paulo') + interval '1 month') at time zone 'America/Sao_Paulo';
  end if;
  if v_period_end is null or not (v_period_end > v_period_start) then raise exception 'Billing period is invalid'; end if;

  if p_coach_id is null then
    insert into public.billing_usage_periods (plan_id, trial_id, student_id, source, period_start, period_end)
    values (v_plan_id, v_trial_id, p_student_id, v_period_source, v_period_start, v_period_end)
    on conflict (student_id, period_start, source) where student_id is not null do nothing;
    select u.id into v_period_id from public.billing_usage_periods u
    where u.student_id = p_student_id and u.period_start = v_period_start and u.source = v_period_source;
    v_reservation_student := p_student_id;
  else
    insert into public.billing_usage_periods (plan_id, trial_id, coach_id, source, period_start, period_end)
    values (v_plan_id, v_trial_id, p_coach_id, v_period_source, v_period_start, v_period_end)
    on conflict (coach_id, period_start, source) where coach_id is not null do nothing;
    select u.id into v_period_id from public.billing_usage_periods u
    where u.coach_id = p_coach_id and u.period_start = v_period_start and u.source = v_period_source;
    v_reservation_student := case when v_scope = 'active_student'::public.billing_quota_scope then p_student_id else null end;
  end if;
  if v_period_id is null then raise exception 'Could not create billing usage period'; end if;
  v_operation_key := concat('billing:', p_operation_id, ':', p_capability, ':', p_quota_key);

  select r.reservation_id, r.period_id, r.plan_code, r.is_pro, r.status, r.is_new, r.provider_result, r.reconciliation_state, r.units_reserved
  into v_reserved_id, v_reserved_period, v_reserved_plan, v_reserved_pro, v_reserved_status, v_reserved_new, v_provider_result, v_reconciliation_state, v_reservation_units
  from public.billing_reserve_usage_v2(v_period_id, p_quota_key, p_units, v_operation_key, v_reservation_student) r;

  reservation_id := v_reserved_id;
  period_id := v_reserved_period;
  plan_code := v_reserved_plan;
  is_pro := v_reserved_pro;
  status := v_reserved_status;
  is_new := v_reserved_new;
  provider_result := v_provider_result;
  reconciliation_state := v_reconciliation_state;
  units_reserved := v_reservation_units;
  return next;
end;
$function$;

create or replace function public.billing_reserve_usage_v2(
  p_period_id uuid,
  p_quota_key text,
  p_units bigint,
  p_idempotency_key text,
  p_student_id uuid default null::uuid,
  p_expires_at timestamptz default null::timestamptz
)
returns table (
  reservation_id uuid, period_id uuid, plan_code text, is_pro boolean,
  status billing_reservation_status, is_new boolean, provider_result jsonb,
  reconciliation_state text, units_reserved bigint
)
language plpgsql
security definer
set search_path to ''
as $function$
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

  -- (0026 removeu students.coach_id; a checagem de posse coach→aluno que
  -- vivia aqui nunca mais pode ser satisfeita e o ramo v_period_coach is
  -- not null só seria alcançável pelo painel de coach, já inacessível.)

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
$function$;
