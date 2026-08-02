export const ALLOWED_COUPON_PERCENTAGES = [5, 10, 15] as const;
export type CouponPercentage = typeof ALLOWED_COUPON_PERCENTAGES[number];
export type CouponOwner = { readonly role: 'student' | 'professional'; readonly id: string };

export interface CouponDefinition {
  readonly code: string; readonly percentage: number; readonly active: boolean; readonly startsAt?: string; readonly expiresAt?: string;
  readonly maxRedemptions: number; readonly usedRedemptions: number; readonly assignedTo?: CouponOwner; readonly stackingAllowed: boolean;
  readonly campaignActive?: boolean; readonly campaignStartsAt?: string; readonly campaignEndsAt?: string;
  readonly campaignMaxRedemptions?: number; readonly campaignUsedRedemptions?: number;
}
export interface CouponValidationContext { readonly now?: Date; readonly owner?: CouponOwner; readonly alreadyAppliedCount?: number; }
export type CouponInvalidReason = 'invalid_code' | 'invalid_percentage' | 'inactive' | 'not_started' | 'expired' | 'campaign_not_started' | 'campaign_expired' | 'usage_exhausted' | 'campaign_usage_exhausted' | 'wrong_assignee' | 'stacking_not_allowed';
export type CouponValidation = { readonly valid: true; readonly normalizedCode: string; readonly percentage: CouponPercentage } | { readonly valid: false; readonly reason: CouponInvalidReason };
export interface CouponAmount { readonly grossAmountCents: number; readonly discountCents: number; readonly netAmountCents: number; readonly commissionBaseCents: number; readonly percentage: CouponPercentage; }

export function normalizeCouponCode(code: string): string { return code.trim().toUpperCase(); }
function isAllowedPercentage(value: number): value is CouponPercentage { return ALLOWED_COUPON_PERCENTAGES.includes(value as CouponPercentage); }
function sameOwner(left: CouponOwner | undefined, right: CouponOwner | undefined): boolean { return Boolean(left && right && left.role === right.role && left.id === right.id); }
function atOrAfter(value: string | undefined, now: Date): boolean { return !value || new Date(value).getTime() <= now.getTime(); }
function before(value: string | undefined, now: Date): boolean { return !value || new Date(value).getTime() > now.getTime(); }

export function validateCoupon(coupon: CouponDefinition, context: CouponValidationContext = {}): CouponValidation {
  const now = context.now ?? new Date();
  const normalizedCode = normalizeCouponCode(coupon.code);
  if (normalizedCode.length < 4 || normalizedCode.length > 80) return { valid: false, reason: 'invalid_code' };
  if (!isAllowedPercentage(coupon.percentage)) return { valid: false, reason: 'invalid_percentage' };
  if (!coupon.active || coupon.campaignActive === false) return { valid: false, reason: 'inactive' };
  if (!atOrAfter(coupon.startsAt, now) || !atOrAfter(coupon.campaignStartsAt, now)) return { valid: false, reason: coupon.startsAt ? 'not_started' : 'campaign_not_started' };
  if (!before(coupon.expiresAt, now) || !before(coupon.campaignEndsAt, now)) return { valid: false, reason: coupon.expiresAt ? 'expired' : 'campaign_expired' };
  if (coupon.usedRedemptions >= coupon.maxRedemptions) return { valid: false, reason: 'usage_exhausted' };
  if (coupon.campaignUsedRedemptions !== undefined && coupon.campaignMaxRedemptions !== undefined && coupon.campaignUsedRedemptions >= coupon.campaignMaxRedemptions) return { valid: false, reason: 'campaign_usage_exhausted' };
  if (coupon.assignedTo && !sameOwner(coupon.assignedTo, context.owner)) return { valid: false, reason: 'wrong_assignee' };
  if ((context.alreadyAppliedCount ?? 0) > 0 && !coupon.stackingAllowed) return { valid: false, reason: 'stacking_not_allowed' };
  return { valid: true, normalizedCode, percentage: coupon.percentage };
}

function assertCents(value: number, name: string): void { if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a nonnegative safe integer`); }
export function calculateDiscountCents(grossAmountCents: number, percentage: number): number {
  assertCents(grossAmountCents, 'grossAmountCents');
  if (!isAllowedPercentage(percentage)) throw new RangeError('percentage must be 5, 10 or 15');
  const numerator = grossAmountCents * percentage;
  if (!Number.isSafeInteger(numerator)) throw new RangeError('discount calculation exceeds safe integer range');
  return Math.floor((numerator + 50) / 100);
}
export function applyCoupon(grossAmountCents: number, percentage: number): CouponAmount {
  assertCents(grossAmountCents, 'grossAmountCents');
  if (!isAllowedPercentage(percentage)) throw new RangeError('percentage must be 5, 10 or 15');
  const discountCents = calculateDiscountCents(grossAmountCents, percentage);
  const netAmountCents = grossAmountCents - discountCents;
  return { grossAmountCents, discountCents, netAmountCents, commissionBaseCents: netAmountCents, percentage };
}

export const COUPON_CONTRACT = 'Coupon redemption must call billing_redeem_coupon. SQL locks campaign and coupon rows, validates windows and owner role, increments both counters atomically, and enforces idempotency.';
