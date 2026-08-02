-- Additive hardening: retry state, quota reconciliation and legacy ordering.
alter table stripe_events add column if not exists status text not null default 'pending';
alter table stripe_events add column if not exists attempts integer not null default 0;
alter table stripe_events add column if not exists last_error text;
alter table stripe_events add column if not exists locked_at timestamptz;
alter table stripe_events add column if not exists lock_token uuid;
alter table stripe_events add column if not exists processing_started_at timestamptz;
alter table stripe_events add column if not exists next_retry_at timestamptz;
alter table stripe_events add column if not exists event_created_at timestamptz;
alter table stripe_events drop constraint if exists stripe_events_status_check;
alter table stripe_events add constraint stripe_events_status_check check  (status in  ('pending', 'processing', 'processed', 'failed' ) );
update stripe_events set status = case when processed_at is not null then 'processed' else 'pending' end where status is null;
create index if not exists stripe_events_retry_idx on stripe_events  (next_retry_at,received_at ) where status in  ('pending', 'failed' );
create index if not exists stripe_events_processing_idx on stripe_events  (locked_at ) where status = 'processing';
alter table billing_usage_reservations add column if not exists reconciliation_state text not null default 'none';
alter table billing_usage_reservations add column if not exists provider_attempts integer not null default 0;
alter table billing_usage_reservations add column if not exists last_provider_error text;
alter table billing_usage_reservations add constraint billing_usage_reservations_reconciliation_state_check check  (reconciliation_state in  ('none', 'reconciliation_pending', 'retryable' ) );
create index if not exists billing_usage_reservations_expiry_idx on billing_usage_reservations  (expires_at,id ) where status='reserved';
alter table subscriptions add column if not exists stripe_event_created_at timestamptz;
alter table subscriptions add column if not exists reconciliation_status text not null default 'resolved';
alter table subscriptions add column if not exists reconciliation_error text;
create index if not exists subscriptions_stripe_customer_idx on subscriptions  (stripe_customer_id,updated_at desc );
alter table billing_entitlements add column if not exists source_subscription_id uuid references subscriptions  (id ) on delete set null;
alter table billing_entitlements add column if not exists source_event_created_at timestamptz;
create unique index if not exists billing_entitlements_subscription_idx on billing_entitlements  (source_subscription_id ) where source_subscription_id is not null;
 

-- Claim is serialized by the event row lock; duplicate processed events are not success unless processed_at exists.
create or replace function billing_claim_stripe_event (p_event_id text,p_type text,p_payload jsonb,p_event_created_at timestamptz default null )
returns table  (claimed boolean,event_status text,claim_token uuid )
language plpgsql security definer set search_path = public as $fn$
declare e stripe_events%rowtype; token uuid;
begin
  insert into stripe_events  (id,type,payload,event_created_at,status,next_retry_at ) values  (p_event_id,p_type,p_payload,p_event_created_at,'pending',now() ) on conflict  (id ) do nothing;
  select * into e from stripe_events where id=p_event_id for update;
  if not found then raise exception 'Stripe event disappeared after insert'; end if;
  if e.processed_at is not null or e.status='processed' then return query select false,'processed',null::uuid; return; end if;
  if e.status='processing' and e.locked_at is not null and not  (e.locked_at <= now() - interval '10 minutes' ) then return query select false,e.status,null::uuid; return; end if;
  if e.next_retry_at is not null and not  (e.next_retry_at <= now() ) then return query select false,e.status,null::uuid; return; end if;
  token=gen_random_uuid();
  update stripe_events set status='processing',attempts=e.attempts+1,locked_at=now(),processing_started_at=coalesce (processing_started_at,now() ),lock_token=token,next_retry_at=null,last_error=null where id=p_event_id;
  return query select true,'processing',token;
end;
$fn$;

create or replace function billing_mark_stripe_event_processed (p_event_id text,p_claim_token uuid )
returns boolean language plpgsql security definer set search_path = public as $fn$
declare changed integer;
begin
  update stripe_events set status='processed',processed_at=now(),error=null,last_error=null,locked_at=null,lock_token=null,next_retry_at=null where id=p_event_id and status='processing' and lock_token=p_claim_token and processed_at is null;
  get diagnostics changed=row_count; if changed != 1 then raise exception 'Stripe event claim lost before commit'; end if; return true;
end;
$fn$;
 

create or replace function billing_mark_stripe_event_failed (p_event_id text,p_claim_token uuid,p_error text )
returns boolean language plpgsql security definer set search_path = public as $fn$
declare changed integer;
begin
  update stripe_events set status='failed',error=left (coalesce (p_error,'unknown failure' ),2000 ),last_error=left (coalesce (p_error,'unknown failure' ),2000 ),locked_at=null,lock_token=null,next_retry_at=now()+interval '5 minutes' where id=p_event_id and status='processing' and lock_token=p_claim_token and processed_at is null;
  get diagnostics changed=row_count; if changed != 1 then raise exception 'Stripe event claim lost while recording failure'; end if; return true;
end;
$fn$;

create or replace function billing_mark_usage_reconciliation_pending (p_reservation_id uuid,p_provider_result jsonb,p_error text )
returns boolean language plpgsql security definer set search_path = public as $fn$
declare changed integer;
begin
  update billing_usage_reservations set reconciliation_state='reconciliation_pending',provider_result=p_provider_result,provider_attempts=provider_attempts+1,last_provider_error=left (coalesce (p_error,'confirmation failed' ),2000 ),updated_at=now() where id=p_reservation_id and status='reserved';
  get diagnostics changed=row_count; if changed != 1 then raise exception 'Reservation unavailable for reconciliation'; end if; return true;
end;
$fn$;

revoke execute on function billing_claim_stripe_event (text,text,jsonb,timestamptz ) from public;
revoke execute on function billing_mark_stripe_event_processed (text,uuid ) from public;
revoke execute on function billing_mark_stripe_event_failed (text,uuid,text ) from public;
revoke execute on function billing_mark_usage_reconciliation_pending (uuid,jsonb,text ) from public;
 
