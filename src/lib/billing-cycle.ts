/**
 * Billing Cycle Resolution
 *
 * Resolves the window a usage quota is counted over. Pure on purpose: this is the
 * rule that decides whether someone's allowance has reset, so it is worth being
 * testable without a Firestore mock, a Stripe fixture, or a clock.
 *
 * This replaces `resolveBillingCycleStart` in quota-helpers, which returned an
 * anchor and never advanced it. Free users deliberately have no Stripe record
 * (see api/user/activate-free-plan), so that anchor fell through to `createdAt`
 * and stayed there: a user who signed up eight months ago was being measured
 * against an eight-month window. The plan is sold as "20 posts / month", so the
 * window has to roll whether or not Stripe knows the user exists.
 */

export interface BillingCycle {
  /** Inclusive. */
  start: Date;
  /** Exclusive, so consecutive cycles neither overlap nor gap. */
  end: Date;
}

/**
 * Add whole months to a UTC instant, clamping the day to the target month's length.
 *
 * Only reachable through the Stripe branch below, since a calendar month always
 * starts on the 1st. It matters there: native `setMonth` rolls overflow forward, so
 * a period starting Jan 31 lands on Mar 2 or 3 and February either overlaps January
 * or vanishes.
 */
function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const day = date.getUTCDate();

  // Day 0 of the following month is the last day of the target month.
  const daysInTargetMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  return new Date(
    Date.UTC(
      year,
      month,
      Math.min(day, daysInTargetMonth),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds()
    )
  );
}

/**
 * Resolve the cycle containing `now`.
 *
 * Calendar months by default: the window is the first of the month to the first of
 * the next, in UTC. "20 posts / month" then means what a user reads it to mean, and
 * a request to fill September lands in one window instead of straddling two. That
 * matters here because the calendar and campaign flows plan by month, and a batch
 * split across a boundary gets its tail refused for a reason nobody could predict.
 *
 * A signup-anniversary window was considered and rejected. The argument for it was
 * that it keeps free users on the same mechanism as paid billing cycles, but that
 * argument is empty: `pro` has no post limit, so the only users this quota can bind
 * are free users, and free users deliberately have no Stripe record at all.
 *
 * `currentPeriodStart` is still honoured when present, rolled forward by whole
 * months. Nothing reaches that branch today, since every capped plan is Stripe-less.
 * It is there so a future capped paid tier resets with its invoice rather than on
 * the 1st, without this function needing to change.
 */
export function resolveBillingCycle(input: {
  currentPeriodStart?: Date | null;
  now: Date;
}): BillingCycle {
  const { currentPeriodStart, now } = input;

  // A `currentPeriodStart` in the future means Stripe and we disagree about the
  // clock. Falling back to the calendar month is safer than handing out a window
  // that has not opened yet, which would read as zero usage for everyone.
  if (!isUsableAnchor(currentPeriodStart, now)) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return { start, end: addMonthsUtc(start, 1) };
  }

  const anchor = currentPeriodStart!;

  // Arithmetic rather than a loop: an anchor years in the past resolves in one step,
  // and there is no iteration count to get wrong.
  let index =
    (now.getUTCFullYear() - anchor.getUTCFullYear()) * 12 +
    (now.getUTCMonth() - anchor.getUTCMonth());

  // Day-of-month within the anchor month can still put the start ahead of `now`
  // (anchor on the 20th, now on the 5th), so step back one month when it does.
  if (addMonthsUtc(anchor, index).getTime() > now.getTime()) {
    index -= 1;
  }

  // Both boundaries are derived from the anchor by the same formula, which is what
  // makes consecutive cycles contiguous. Deriving `end` from an already-clamped
  // `start` instead does not: a Jan 31 anchor clamps to Feb 28, whose +1 month is
  // Mar 28, while the next cycle starts at Mar 31 — a three-day hole in which posts
  // would be counted against no cycle at all.
  return {
    start: addMonthsUtc(anchor, index),
    end: addMonthsUtc(anchor, index + 1),
  };
}

function isUsableAnchor(candidate: Date | null | undefined, now: Date): boolean {
  return (
    candidate instanceof Date &&
    !Number.isNaN(candidate.getTime()) &&
    candidate.getTime() <= now.getTime()
  );
}
