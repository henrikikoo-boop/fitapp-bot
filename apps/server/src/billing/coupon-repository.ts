import { db } from '../lib/db.js';

export interface CouponRedemptionInput {
  readonly couponId: string; readonly campaignId: string; readonly studentId?: string; readonly coachId?: string; readonly orderId: string; readonly idempotencyKey: string;
  readonly grossAmountCents: number; readonly discountCents: number; readonly percentage: number; readonly redeemedAt?: string;
}

export async function redeemCoupon(input: CouponRedemptionInput): Promise<string> {
  const result = await db.rpc('billing_redeem_coupon', {
    p_coupon_id: input.couponId, p_campaign_id: input.campaignId, p_student_id: input.studentId ?? null, p_coach_id: input.coachId ?? null,
    p_order_id: input.orderId, p_idempotency_key: input.idempotencyKey, p_gross_amount_cents: input.grossAmountCents,
    p_discount_cents: input.discountCents, p_percentage: input.percentage,
  });
  if (result.error) {
    const error = result.error as { message?: string; code?: string };
    throw new Error(`coupon redemption failed: ${error.code ?? ''} ${error.message ?? String(result.error)}`.trim());
  }
  const row = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!row || typeof row !== 'object' || !('redemption_id' in row)) throw new Error('coupon redemption returned no id');
  return String((row as { redemption_id: string }).redemption_id);
}

export const COUPON_REPOSITORY_CONTRACT = 'Coupon writes are exclusively delegated to billing_redeem_coupon; UI validation is informative only.';
