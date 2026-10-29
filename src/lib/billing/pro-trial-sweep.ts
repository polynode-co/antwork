import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { countBillableAccounts, getPostQuotaSnapshot } from '@/lib/quota-helpers';
import { PAID_PLAN_NAMES, PLANS, trialPlanOf, trialStatus } from './entitlements';
import { enforcePlanAccountLimit } from './pro-subscription';

const DAY = 86_400_000;
/**
 * The "your trial ends soon" moment, in days before the end: day 5 of a
 * 7-day trial. A trial shorter than this gets the notice on its first sweep.
 */
export const ENDING_NOTICE_DAYS = 2;

/**
 * What the trial emails say about the trial itself: which plan it gave, and
 * how long it was. The length is from `proTrialStartedAt` when it is stored
 * (every trial stamped since the trial could be any plan, and the migration's
 * 30 days), else from the document's birth, which is when a sign-up trial
 * started. `null` when neither is known; the emails then leave it out.
 */
function trialFacts(
  user: FirebaseFirestore.DocumentData,
  endMs: number,
  createdAtMs: number | null
): { trial_plan: string; trial_plan_name: string; trial_days: number | null } {
  const plan = trialPlanOf(user);
  const started = user.proTrialStartedAt as Timestamp | undefined;
  const startMs = typeof started?.toMillis === 'function' ? started.toMillis() : createdAtMs;
  const days = startMs !== null && startMs < endMs ? Math.round((endMs - startMs) / DAY) : null;
  return { trial_plan: plan, trial_plan_name: PAID_PLAN_NAMES[plan], trial_days: days };
}

/**
 * The daily trial sweep (Free/Pro plans).
 *
 * The trial is a date on the user document, so nothing in Stripe marks its
 * end. This does, once per user:
 *   - `ENDING_NOTICE_DAYS` before the end, `pro_trial_ending` with what the
 *     user used, which triggers the "your trial ends soon" email;
 *   - once it has ended, the accounts above Free's are paused and
 *     `pro_trial_ended` triggers the "you're on Free now" email.
 * Both carry the trial's plan and length (`trialFacts`), which the emails name.
 * A user who paid is skipped, and so is a comp (`accountAllowance: null`):
 * the migration stamps its 30-day trial on comped users too, and they never
 * drop to Free, so "your trial ends" and "you're on Free now" would both be
 * false. Latched by `proTrialEndingNotifiedAt` and
 * `proTrialEndedAt`, so a re-run sends nothing twice.
 */
export async function sweepProTrials(nowMs: number = Date.now()): Promise<{
  ending: number;
  ended: number;
}> {
  const db = getAdminDb();
  // One single-field range, so no composite index: trials ending from a week
  // ago (a missed run) to the notice horizon.
  const snapshot = await db
    .collection('users')
    .where('proTrialEndsAt', '>', Timestamp.fromMillis(nowMs - 7 * DAY))
    .where('proTrialEndsAt', '<=', Timestamp.fromMillis(nowMs + ENDING_NOTICE_DAYS * DAY))
    .get();

  let ending = 0;
  let ended = 0;
  for (const doc of snapshot.docs) {
    const user = doc.data();
    // `none` is paying or comped: no trial to end.
    if (trialStatus(user, nowMs) === 'none') continue;
    const endMs = (user.proTrialEndsAt as Timestamp).toMillis();
    const facts = trialFacts(user, endMs, doc.createTime ? doc.createTime.toMillis() : null);
    try {
      if (endMs > nowMs) {
        if (user.proTrialEndingNotifiedAt) continue;
        const [accounts, posts] = await Promise.all([
          countBillableAccounts(doc.id),
          getPostQuotaSnapshot(doc.id),
        ]);
        await captureServer(doc.id, EVENTS.PRO_TRIAL_ENDING, {
          ...facts,
          days_left: Math.ceil((endMs - nowMs) / DAY),
          trial_ends_at: new Date(endMs).toISOString(),
          accounts,
          accounts_over_free: Math.max(0, accounts - PLANS.free.accounts),
          posts_this_month: posts.used,
          free_posts_per_month: PLANS.free.postsPerMonth,
        });
        await doc.ref.update({ proTrialEndingNotifiedAt: Timestamp.fromMillis(nowMs) });
        ending += 1;
      } else {
        if (user.proTrialEndedAt) continue;
        const moved = await enforcePlanAccountLimit(doc.id);
        await captureServer(
          doc.id,
          EVENTS.PRO_TRIAL_ENDED,
          { ...facts, accounts_paused: moved.paused },
          { set: { billing_model: 'plans', plan_tier: 'free' } }
        );
        await doc.ref.update({ proTrialEndedAt: Timestamp.fromMillis(nowMs) });
        ended += 1;
      }
    } catch (error) {
      await reportServerError(error, 'billing.pro_trial_sweep', { distinctId: doc.id });
    }
  }
  return { ending, ended };
}
