import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Stripe projection and provider migration contracts are static and additive', () => {
  const stripe = readFileSync(new URL('./stripe.ts', import.meta.url), 'utf8');
  const migration = readFileSync(new URL('../../../../db/migrations/0006_billing_provider_and_stripe_hardening.sql', import.meta.url), 'utf8');
  assert.ok(stripe.includes('billing_sync_legacy_subscription'));
  assert.ok(stripe.includes('p_event_created_at'));
  assert.ok(stripe.includes('stripe_customer_id'));
  assert.ok(stripe.includes('stripePriceId'));
  assert.ok(stripe.includes('stripe_subscription_id'));
  assert.ok(stripe.includes('payments'));
  assert.ok(migration.includes('p_subscription_id uuid, p_event_created_at timestamptz'));
  assert.ok(migration.includes('provider_succeeded'));
  assert.ok(migration.includes('billing_store_provider_result'));
  assert.ok(migration.includes('source_subscription_id'));
  assert.ok(migration.includes('Coupon redemption timestamp must be server time'));
});
