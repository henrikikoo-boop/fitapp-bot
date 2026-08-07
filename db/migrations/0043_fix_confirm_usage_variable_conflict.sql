-- 0043: corrige billing_confirm_usage_with_result — a função declara
-- RETURNS TABLE(reservation_id uuid, confirmation_id uuid, units_confirmed
-- bigint), o que cria três variáveis PL/pgSQL com esses nomes. A tabela
-- billing_usage_confirmations tem uma coluna real chamada reservation_id, e a
-- função consulta `where reservation_id = p_reservation_id` sem qualificar —
-- sem a diretiva #variable_conflict use_column (presente na função irmã
-- billing_reserve_usage_v2, mas ausente aqui), o Postgres não sabe se
-- "reservation_id" ali é a variável de saída ou a coluna da tabela, e recusa
-- a query com "column reference reservation_id is ambiguous" para 100% das
-- confirmações — ou seja, toda geração de IA que chegasse a esse ponto
-- (reserva OK, chamada ao provider OK) falhava no último passo, depois de já
-- ter gasto a cota e pago o provider. Bug pré-existente, mascarado até agora
-- pelos outros dois bugs de coach_id mais cedo na mesma cadeia (0041/0042).
--
-- Corpo completo reproduzido via pg_get_functiondef() da instância viva —
-- só a diretiva #variable_conflict foi adicionada, nenhuma outra linha mudou.

create or replace function public.billing_confirm_usage_with_result(
  p_reservation_id uuid,
  p_units bigint,
  p_idempotency_key text,
  p_provider_result jsonb default null::jsonb
)
returns table (reservation_id uuid, confirmation_id uuid, units_confirmed bigint)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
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
$function$;
