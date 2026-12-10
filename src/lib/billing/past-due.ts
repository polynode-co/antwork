/**
 * A renewal that failed: how long the plan holds while Stripe retries the card.
 *
 * Stripe marks the subscription `past_due` on the first failed attempt and
 * keeps retrying; it cancels the subscription when its retries run out (a
 * Dashboard setting, not this code). Until then the user keeps their plan for
 * `PAST_DUE_GRACE_DAYS` from that first failure, is told in the app
 * (`PastDueBanner`) and by email (`payment_failed_notice`), and after it drops
 * to Free's limits: accounts above Free's pause, nothing is deleted. A retry or
 * a new card that succeeds restores everything on the next sync.
 *
 * The clock is the stamp written when the subscription first went past due:
 * `proPastDueSince` on the plans model (`syncProSubscription`, the payment
 * failure handler and the billing-reconcile cron), `subscriptionPastDueSince`
 * on the old one (the legacy webhook handlers). A past-due subscription with no
 * stamp yet is inside its grace: the stamp lands with the next sync.
 */
export const PAST_DUE_GRACE_DAYS = graceDaysFromEnv(process.env.PAST_DUE_GRACE_DAYS);

const DAY_MS = 86_400_000;

/**
 * A stored time as epoch ms: a Firestore Timestamp, a Date, a number or an ISO
 * string. Its own copy rather than `entitlements.millis`, which imports this
 * module.
 */
function millis(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'object' && value !== null) {
    if ('toMillis' in value) {
      const ms = (value as { toMillis: () => number }).toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if ('toDate' in value) {
      const ms = (value as { toDate: () => Date }).toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function graceDaysFromEnv(raw: string | undefined): number {
  const days = raw ? Number(raw) : NaN;
  return Number.isFinite(days) && days >= 0 ? days : 7;
}

/** When the grace from `since` ends, or `null` without a readable stamp. */
export function pastDueGraceEnd(since: unknown, days: number = PAST_DUE_GRACE_DAYS): number | null {
  const start = millis(since);
  return start === null ? null : start + days * DAY_MS;
}

/**
 * Whether a past-due subscription has run past its grace. `false` for any other
 * status, and for a past-due one not stamped yet.
 */
export function pastDueGraceLapsed(
  status: unknown,
  since: unknown,
  nowMs: number = Date.now(),
  days: number = PAST_DUE_GRACE_DAYS
): boolean {
  if (status !== 'past_due') return false;
  const end = pastDueGraceEnd(since, days);
  return end !== null && nowMs >= end;
}

/** Whole days from the first failure to `nowMs`, for `payment_recovered`. */
export function daysPastDue(since: unknown, nowMs: number = Date.now()): number | null {
  const start = millis(since);
  return start === null ? null : Math.max(0, Math.floor((nowMs - start) / DAY_MS));
}
