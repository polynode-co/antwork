import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { emailDates } from '@/lib/emails/email-dates';
import { countBillableAccounts, countCommittedPosts, getPostQuotaSnapshot } from '@/lib/quota-helpers';
import { PAID_PLAN_NAMES, PLANS, hasPaidPro, paidPlanOf, publicPlanId, type PaidPlan } from './entitlements';
import { accountIdsPausedOnFree, cancellationStillScheduled, freeAccountSplitFacts } from './pro-subscription';
import { countScheduledAfter } from './pro-trial-sweep';
import { planFreePostHold } from './trial-end-posts';
import { localMomentFacts, userTimeZone } from './trial-deadline';

/**
 * The three emails a paid plan set to end gets (#3394): "your plan ends on
 * <date>" when it is cancelled, "it ends in 3 days, here is what you lose"
 * before the end, and "you're on Free now" once it has. Each is a PostHog
 * workflow on an event from here; the copy is `emails/lifecycle/plan-*.ts`.
 *
 * A cancellation is `cancel_at_period_end`: nothing changes until the period
 * ends, when Stripe deletes the subscription and `syncProSubscription` drops
 * the user to Free the way a trial's end does (#3399): the accounts above
 * Free's pause, and the queued posts Free would not allow go back to draft
 * (`holdPostsOverFree`), put back by a later plan. An undo (`keepCurrentPlan`, or the portal) clears it, and
 * the sweep asks Stripe before each notice, so an undone cancellation gets no
 * further email.
 */

const DAY = 86_400_000;

/** The "your plan ends soon" notice, in days before the period end. */
export const CANCEL_ENDING_NOTICE_DAYS = 3;

/** Where the plan page's one action is "Keep <plan>" while a cancellation waits. */
export const KEEP_PLAN_URL = 'https://antwork.io/billing';

/** The plan, as the emails name it and link to it. */
function planFacts(plan: PaidPlan, interval: string | null): Record<string, string | null> {
  return { plan, plan_id: publicPlanId(plan), plan_name: PAID_PLAN_NAMES[plan], interval };
}

/**
 * What the drop to Free at `endMs` will do to this user: the accounts above
 * Free's that pause (by name), the posts scheduled after the end, exactly
 * which of them go back to draft (`planFreePostHold`, the plan the end then
 * carries out, as the trial notice counts it), and how their last 30 days of
 * posting compare with Free's monthly posts. The features the plan has and
 * Free lacks are in the email, from `PLANS`, by `plan`.
 */
async function endingFacts(
  userId: string,
  user: FirebaseFirestore.DocumentData,
  endMs: number,
  nowMs: number
): Promise<Record<string, unknown>> {
  const [accounts, split, timeZone, scheduledAfterEnd, postsLast30d, pausing] = await Promise.all([
    countBillableAccounts(userId),
    freeAccountSplitFacts(userId),
    userTimeZone(user, userId),
    countScheduledAfter(userId, endMs),
    countCommittedPosts(userId, { start: new Date(nowMs - 30 * DAY), end: new Date(nowMs) }),
    accountIdsPausedOnFree(userId),
  ]);
  const hold = await planFreePostHold({ userId, user, fromMs: endMs, pausingAccountIds: new Set(pausing) });
  const overFree = Math.max(0, accounts - PLANS.free.accounts);
  const free = PLANS.free.postsPerMonth;
  return {
    ends_at: new Date(endMs).toISOString(),
    days_left: Math.max(0, Math.ceil((endMs - nowMs) / DAY)),
    // With the year when the end is in a later one than today (#3491): a
    // yearly plan cancelled a few days after the date would otherwise read
    // as already ended.
    ...emailDates('ends_on', endMs, nowMs),
    // The end on the reader's clock: "December 2 at 14:05 (Madrid time)".
    ...localMomentFacts('end', endMs, timeZone, nowMs),
    accounts,
    free_accounts: PLANS.free.accounts,
    accounts_over_free: overFree,
    ...split,
    scheduled_after_end: scheduledAfterEnd,
    // What the end moves back to draft: past Free's posts in their month, and
    // everything on the accounts that pause.
    posts_to_drafts: hold.hold.length,
    posts_to_drafts_over_cap: hold.overCap,
    posts_to_drafts_paused: hold.onPausedAccounts,
    scheduled_on_paused: hold.onPausedAccounts,
    // What stays scheduled after the end and goes out at its time.
    scheduled_kept_after_end: hold.kept,
    free_posts_per_month: free,
    posts_last_30d: postsLast30d,
    posts_last_30d_over_free: free === null ? 0 : Math.max(0, postsLast30d - free),
    keep_plan_url: KEEP_PLAN_URL,
  };
}

/**
 * `subscription_cancel_scheduled`: the plan was just set to end at its period
 * end. Once per subscription period (`proCancelScheduledNotifiedFor`), so a
 * cancel, undo and cancel again does not send the confirmation twice.
 *
 * Inside `CANCEL_ENDING_NOTICE_DAYS` of the end this is the only notice: the
 * sweep's is latched too, so the two never land together.
 */
export async function notifyCancelScheduled(
  userId: string,
  user: FirebaseFirestore.DocumentData,
  input: { subscriptionId: string; plan: PaidPlan; interval: string | null; endMs: number },
  nowMs: number = Date.now()
): Promise<boolean> {
  const { plan, interval, endMs } = input;
  if (user.proCancelScheduledNotifiedFor === endMs || endMs <= nowMs) return false;
  const facts = await endingFacts(userId, user, endMs, nowMs);
  await captureServer(userId, EVENTS.SUBSCRIPTION_CANCEL_SCHEDULED, {
    ...planFacts(plan, interval),
    subscription_id: input.subscriptionId,
    ...facts,
  });
  const late = endMs - nowMs <= CANCEL_ENDING_NOTICE_DAYS * DAY;
  await getAdminDb()
    .collection('users')
    .doc(userId)
    .update({ proCancelScheduledNotifiedFor: endMs, ...(late ? { proCancelEndingNotifiedFor: endMs } : {}) });
  return true;
}

/**
 * The hourly sweep's part: `subscription_ending`, `CANCEL_ENDING_NOTICE_DAYS`
 * before the period end of every paid plan still set to end then.
 *
 * Reads the payers whose period ends inside the window (one single-field
 * range, no composite index) and keeps those with `proCancelAtPeriodEnd`.
 * Before each notice it asks Stripe whether the cancellation still stands
 * (`cancellationStillScheduled`), so an undo whose webhook has not landed
 * yet sends nothing. Once per period (`proCancelEndingNotifiedFor`).
 */
export async function sweepCancelledPlans(nowMs: number = Date.now()): Promise<{ plansEnding: number }> {
  const snapshot = await getAdminDb()
    .collection('users')
    .where('proCurrentPeriodEnd', '>', Timestamp.fromMillis(nowMs))
    .where('proCurrentPeriodEnd', '<=', Timestamp.fromMillis(nowMs + CANCEL_ENDING_NOTICE_DAYS * DAY))
    .get();

  let plansEnding = 0;
  for (const doc of snapshot.docs) {
    const user = doc.data();
    if (user.proCancelAtPeriodEnd !== true || !hasPaidPro(user)) continue;
    const endMs = (user.proCurrentPeriodEnd as Timestamp).toMillis();
    if (user.proCancelEndingNotifiedFor === endMs) continue;
    try {
      if (!(await cancellationStillScheduled(user.proSubscriptionId as string))) continue;
      const plan = paidPlanOf(user) ?? 'business';
      const facts = await endingFacts(doc.id, user, endMs, nowMs);
      await captureServer(doc.id, EVENTS.SUBSCRIPTION_ENDING, {
        ...planFacts(plan, (user.proInterval as string | undefined) ?? null),
        subscription_id: user.proSubscriptionId,
        ...facts,
      });
      await doc.ref.update({ proCancelEndingNotifiedFor: endMs });
      plansEnding += 1;
    } catch (error) {
      await reportServerError(error, 'billing.cancelled_plan_sweep', { distinctId: doc.id });
    }
  }
  return { plansEnding };
}

/** What `holdPostsOverFree` did at the end, as the "plan ended" email reads it. */
export interface PlanEndHold {
  moved: number;
  overCap: number;
  onPausedAccounts: number;
  kept: number;
}

/**
 * `subscription_cancelled` for a plan the user chose to end, once it has:
 * the user is on Free, `paused` accounts above Free's were just paused
 * (`enforcePlanAccountLimit`) and `held` says which queued posts went back to
 * draft (`holdPostsOverFree`). `billing_model: 'plans'` tells it from the
 * legacy plans' event of the same name, which carries none of this. `user`
 * is the document as it was before the end, which still names the plan.
 */
export async function notifyPlanEnded(
  userId: string,
  user: FirebaseFirestore.DocumentData,
  { paused, held }: { paused: number; held: PlanEndHold },
  nowMs: number = Date.now()
): Promise<void> {
  const plan = (paidPlanOf(user) ?? 'business') as PaidPlan;
  const [posts, active, split] = await Promise.all([
    getPostQuotaSnapshot(userId),
    countBillableAccounts(userId),
    freeAccountSplitFacts(userId),
  ]);
  await captureServer(userId, EVENTS.SUBSCRIPTION_CANCELLED, {
    billing_model: 'plans',
    ...planFacts(plan, (user.proInterval as string | undefined) ?? null),
    previous_plan: plan,
    // The resubscribe button's Checkout: the period they had.
    checkout_interval: user.proInterval === 'year' ? 'year' : 'month',
    ended_at: new Date(nowMs).toISOString(),
    ...emailDates('ended_on', nowMs),
    accounts: active + paused,
    accounts_paused: paused,
    ...(paused > 0 ? split : {}),
    free_accounts: PLANS.free.accounts,
    free_posts_per_month: PLANS.free.postsPerMonth,
    posts_this_month: posts.used,
    ...(posts.cycle ? emailDates('posts_reset_on', posts.cycle.end.getTime()) : {}),
    // The queue as the end left it, named as on `pro_trial_ended`.
    posts_moved_to_drafts: held.moved,
    posts_moved_over_cap: held.overCap,
    posts_moved_paused: held.onPausedAccounts,
    posts_kept_scheduled: held.kept,
  });
}
