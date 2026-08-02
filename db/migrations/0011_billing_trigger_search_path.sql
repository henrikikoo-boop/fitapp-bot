-- Billing validation triggers use enums declared in public. Their original
-- bodies predate the hardened SECURITY DEFINER functions and did not pin the
-- search_path, so they can fail lazily when a billing RPC first inserts a row.
-- Keep the provider RPCs' empty search_path unchanged; only trigger functions
-- receive the public lookup path they require for their own enum references.

do $fn$
declare
  function_name text;
begin
  foreach function_name in array array[
    'billing_validate_pro_link_owner',
    'billing_validate_trial_plan',
    'billing_validate_entitlement_invariants',
    'billing_validate_reservation_student_scope',
    'billing_validate_confirmation_units',
    'billing_validate_coupon_campaign',
    'billing_validate_campaign_percentage_update',
    'billing_validate_coupon_redemption',
    'billing_increment_coupon_counters',
    'billing_validate_coupon_redemption_owner',
    'billing_validate_usage_period_owner'
  ] loop
    execute format('alter function public.%I() set search_path = public', function_name);
  end loop;
end;
$fn$;
