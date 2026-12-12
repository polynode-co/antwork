import type Stripe from 'stripe';

/**
 * The one optional question asked when a paid plan is set to move to Free:
 * why, as one choice, and an optional free-text line. Both are optional, and
 * a cancellation without them goes through the same way.
 */
export const CANCEL_REASONS = [
  'too_expensive',
  'missing_feature',
  'did_not_work',
  'temporary',
  'renew_later',
  'other',
] as const;

export type CancelReason = (typeof CANCEL_REASONS)[number];

/** The longest free-text answer kept; anything past it is cut. */
export const CANCEL_FEEDBACK_MAX = 500;

/**
 * Stripe's `cancellation_details.feedback` for each choice. "I'll renew
 * later" (auto-renew turned off) has no Stripe equivalent, so it is `other`.
 */
const STRIPE_FEEDBACK: Record<CancelReason, Stripe.SubscriptionUpdateParams.CancellationDetails.Feedback> = {
  too_expensive: 'too_expensive',
  missing_feature: 'missing_features',
  did_not_work: 'low_quality',
  temporary: 'unused',
  renew_later: 'other',
  other: 'other',
};

export interface CancelAnswer {
  reason: CancelReason | null;
  feedback: string | null;
}

export function isCancelReason(value: unknown): value is CancelReason {
  return typeof value === 'string' && (CANCEL_REASONS as readonly string[]).includes(value);
}

/**
 * The answer from a request body: an unknown reason counts as none, and the
 * text is trimmed and cut to `CANCEL_FEEDBACK_MAX` (empty counts as none).
 */
export function readCancelAnswer(body: { reason?: unknown; feedback?: unknown } | null): CancelAnswer {
  const reason = isCancelReason(body?.reason) ? body.reason : null;
  const text = typeof body?.feedback === 'string' ? body.feedback.trim().slice(0, CANCEL_FEEDBACK_MAX).trim() : '';
  return { reason, feedback: text || null };
}

/** The `cancellation_details` for Stripe, or `null` when nothing was answered. */
export function stripeCancellationDetails(
  answer: CancelAnswer
): Stripe.SubscriptionUpdateParams.CancellationDetails | null {
  if (!answer.reason && !answer.feedback) return null;
  return {
    ...(answer.reason ? { feedback: STRIPE_FEEDBACK[answer.reason] } : {}),
    ...(answer.feedback ? { comment: answer.feedback } : {}),
  };
}
