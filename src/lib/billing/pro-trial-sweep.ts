import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { countBillableAccounts, getPostQuotaSnapshot } from '@/lib/quota-helpers';
import { PLANS, hasPaidPro } from './entitlements';
import { enforcePlanAccountLimit } from './pro-subscription';

const DAY = 86_400_000;
/** The "your trial ends soon" moment: day 10 of 14. */
const ENDING_NOTICE_DAYS = 4;

/**
 * The daily trial sweep (Free/Pro plans).
 *
 * The trial is a date on the user document, so nothing in Stripe marks its
 * end. This does, once per user:
 *   - 4 days before the end, `pro_trial_ending` with what the user used, which
 *     triggers the "your trial ends soon" email;
 *   - once it has ended, the accounts above Free's 3 are paused and
 *     `pro_trial_ended` triggers the "you're on Free now" email.
 * A user who paid is skipped. Latched by `proTrialEndingNotifiedAt` and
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
    if (hasPaidPro(user)) continue;
    const endMs = (user.proTrialEndsAt as Timestamp).toMillis();
    try {
      if (endMs > nowMs) {
        if (user.proTrialEndingNotifiedAt) continue;
        const [accounts, posts] = await Promise.all([
          countBillableAccounts(doc.id),
          getPostQuotaSnapshot(doc.id),
        ]);
        await captureServer(doc.id, EVENTS.PRO_TRIAL_ENDING, {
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
          { accounts_paused: moved.paused },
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
