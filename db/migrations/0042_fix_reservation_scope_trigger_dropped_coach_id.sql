-- 0042: corrige billing_validate_reservation_student_scope() — o trigger
-- BEFORE INSERT/UPDATE em billing_usage_reservations (disparado por
-- billing_reserve_usage_v2 a cada reserva de cota) ainda referenciava
-- students.coach_id, coluna removida em 0026_remove_professional_flow.sql.
--
-- A 0041 corrigiu billing_authorize_usage_v2 e billing_reserve_usage_v2
-- diretamente, mas não este trigger — ele é quem de fato quebrava a query,
-- porque dispara no INSERT feito dentro de billing_reserve_usage_v2. Mesmo
-- raciocínio da 0041 se aplica: a condição `period_coach is not null` só
-- seria alcançável pelo painel de coach (já inacessível desde a Fase 2), e a
-- referência à coluna inexistente falha no parse independente disso.
--
-- Corpo completo reproduzido via pg_get_functiondef() da instância viva;
-- só o bloco com `students s` / `s.coach_id` foi removido.

create or replace function public.billing_validate_reservation_student_scope()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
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
  -- (0026 removeu students.coach_id; a checagem de posse coach→aluno que
  -- vivia aqui nunca mais pode ser satisfeita e o ramo period_coach is not
  -- null só seria alcançável pelo painel de coach, já inacessível.)
  return new;
end;
$function$;
