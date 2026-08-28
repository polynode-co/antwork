import {
  AccountPaymentRequiredError,
  SocialAccountLimitReachedError,
} from '@/lib/quota-helpers';

/**
 * What a select page should do about a failed account-limit check.
 *
 * THIS EXISTS BECAUSE THE IF/ELSE VERSION FELL THROUGH. The three pickers each
 * carried a hand-written chain shaped like:
 *
 *   if (error instanceof AccountPaymentRequiredError) {
 *     pendingPayment = true;          // <- sets a flag, then keeps going
 *   } else if (error instanceof SocialAccountLimitReachedError) {
 *     return refusal;
 *   }
 *   await reportServerError(...);     // <- reached by the purchase too
 *   return limitCheckFailed;          // <- and answered 403
 *
 * The purchase branch assigned a flag instead of returning, so it ran straight
 * into the generic failure below it. Every multi-account selection past the
 * allowance answered "Could not verify your account limit" and filed an
 * `$exception` — on LinkedIn, Facebook and YouTube at once, because the same
 * chain was copied three times. The picker's paid path was unreachable.
 *
 * A discriminated union removes the shape entirely: the caller switches on
 * `kind` and cannot reach another branch by falling off the end of one.
 */
export type AccountLimitOutcome =
  /** Over the allowance, and the user is billed per account. A purchase. */
  | { kind: 'payment_required' }
  /** Over the allowance on a legacy plan. A refusal, and a product outcome. */
  | { kind: 'refused'; message: string }
  /** The check itself failed. Fail closed, and report it — this is a defect. */
  | { kind: 'unknown' };

export function classifyAccountLimitError(error: unknown): AccountLimitOutcome {
  if (error instanceof AccountPaymentRequiredError) {
    return { kind: 'payment_required' };
  }
  if (error instanceof SocialAccountLimitReachedError) {
    return { kind: 'refused', message: error.message };
  }
  return { kind: 'unknown' };
}
