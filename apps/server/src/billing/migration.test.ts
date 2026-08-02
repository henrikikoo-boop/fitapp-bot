import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from 'pg';

const migrationFiles = ['0001_init.sql', '0002_rls.sql', '0003_invites.sql', '0004_billing_foundation.sql', '0005_review_hardening.sql', '0006_billing_provider_and_stripe_hardening.sql', '0007_billing_contract_and_privileges.sql'];
const migrations = migrationFiles.map(function (file) { return readFileSync(new URL('../../../../db/migrations/' + file, import.meta.url), 'utf8'); });
const migration = migrations[3]!;
const allMigrations = migrations.slice(3).join('\n');

test('billing migration is additive and fail closed', () => {
  for (const table of ['billing_plans', 'billing_usage_periods', 'billing_usage_reservations', 'billing_usage_confirmations', 'billing_coupon_campaigns', 'billing_coupon_redemptions']) assert.match(migration, new RegExp(`create table ${table}`));
  assert.doesNotMatch(allMigrations, /FOR ALL/i); assert.doesNotMatch(allMigrations, /create policy/i);
  for (const table of ['billing_plans', 'billing_pro_links', 'billing_entitlements', 'billing_trials', 'billing_usage_periods', 'billing_usage_reservations', 'billing_usage_confirmations', 'billing_coupon_campaigns', 'billing_coupons', 'billing_coupon_redemptions']) assert.match(migration, new RegExp(`alter table ${table} enable row level security`));
  assert.match(migration, /IS DISTINCT FROM/i); assert.match(migration, /if not found/);
  assert.match(migration, /billing_validate_entitlement_invariants/); assert.match(migration, /billing_validate_trial_plan/);
  assert.match(migration, /billing_authorize_usage/); assert.match(migration, /billing_reserve_usage/); assert.match(migration, /billing_confirm_usage/);
  assert.match(migration, /billing_increment_coupon_counters/); assert.match(migration, /campaign.*redemption window/i);
  assert.match(migration, /renewal_allowed boolean not null default false check \(not renewal_allowed\)/);
});

const databaseUrl = process.env.TEST_DATABASE_URL;
const realTestEnabled = Boolean(databaseUrl && process.env.BILLING_REAL_TESTS === '1');
const realTestSkip = !databaseUrl
  ? 'TEST_DATABASE_URL is not set; real PostgreSQL regression tests are skipped, not reported as passed.'
  : !realTestEnabled
    ? 'BILLING_REAL_TESTS=1 is required as an explicit safe local/staging opt-in.'
    : false;

test('real PostgreSQL billing objects expose fail-closed RPCs and RLS', { skip: realTestSkip }, async () => {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const functions = await client.query<{ signature: string | null }>(
      `select to_regprocedure('billing_authorize_usage_v2(uuid,uuid,text,text,bigint,text)')::text as signature`,
    );
    assert.equal(functions.rows[0]?.signature, 'billing_authorize_usage_v2(uuid,uuid,text,text,bigint,text)');
    const rls = await client.query<{ relrowsecurity: boolean }>(
      `select c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'billing_usage_reservations'`,
    );
    assert.equal(rls.rows[0]?.relrowsecurity, true);
    const policies = await client.query<{ count: string }>(
      `select count(*)::text as count from pg_policies where schemaname = 'public' and tablename like 'billing_%'`,
    );
    assert.equal(policies.rows[0]?.count, '0');
  } finally {
    await client.end();
  }
});

test('billing regressions remain explicit in SQL contracts', function () {
  const gt = String.fromCharCode(62);
  assert.ok(migration.includes('e.starts_at ' + String.fromCharCode(60) + '= now()'));
  assert.ok(migration.includes('e.ends_at ' + gt + ' now()'));
  assert.match(migration, /trial.*ends_at is null/i);
  assert.match(migration, /provider_result/);
  assert.match(migration, /billing_expire_usage_reservations/);
  assert.match(migration, /r.student_id = p_student_id/);
  assert.match(migration, /billing_sync_legacy_subscription/);
  assert.match(migration, /Coupon idempotency conflict/);
  assert.match(migration, /p_campaign_id uuid/);
});

test('billing contract migration covers typed RPC fields and internal privileges', function () {
  const contract = migrations[6]!;
  for (const field of ['reservation_id', 'period_id', 'plan_code', 'is_pro', 'status', 'is_new', 'provider_result', 'reconciliation_state']) assert.match(contract, new RegExp(field));
  for (const functionName of ['billing_claim_stripe_event', 'billing_mark_stripe_event_processed', 'billing_mark_stripe_event_failed', 'billing_mark_usage_reconciliation_pending', 'billing_store_provider_result', 'billing_confirm_usage_with_result', 'billing_authorize_usage', 'billing_reserve_usage', 'billing_confirm_usage', 'billing_release_usage', 'billing_expire_usage_reservations']) assert.match(contract, new RegExp(functionName));
  assert.match(contract, /revoke execute on function/i);
  assert.match(contract, /service_role/);
  assert.doesNotMatch(allMigrations, /grant execute on function.*anon/i);
  assert.doesNotMatch(allMigrations, /grant execute on function.*authenticated/i);
  assert.doesNotMatch(allMigrations, /FOR ALL/i);
});
