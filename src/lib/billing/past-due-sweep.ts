import type Stripe from 'stripe';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { holdPostsOnPausedAccounts } from './hold-paused-account-posts';
import { accountsByAge, enforcePlanAccountLimit, syncProSubscription } from './pro-subscription';
import { invoiceFirstAttemptMs, pastDueGraceEnd, pastDueGraceLapsed } from './past-due';
import { PAID_PLAN_NAMES, paidPlanOf, publicPlanId } from './entitlements';
import { cardUpdateUrl } from './card-update-token';

export interface PastDueSweepResult {
  /** Past-due plans looked at. */
  checked: number;
  /** Stripe no longer says past due (paid, or cancelled): re-synced from it. */
  resynced: number;
  /** Past due with no grace stamp yet (from before this existed): stamped from the open invoice. */
  stamped: number;
  /** Past their grace: accounts above Free's paused. */
  lapsed: number;
  /** Scheduled posts on the paused accounts moved to draft (`trialHeldAt`). */
  postsHeld: number;
  /** `past_due_accounts_paused` sent: the "accounts paused" email. */
  pausedNotified: number;
  failed: number;
}

/**
 * The grace is over: pause the accounts above Free's (`enforcePlanAccountLimit`)
 * and move the posts scheduled on every paused account to draft, stamped
 * `trialHeldAt`, as the drop to Free does. Otherwise they would fail at their
 * slot as `account_paused`; held, the payment that brings the accounts back
 * puts them back on the schedule too (`syncProSubscription` →
 * `restoreTrialHeldPosts`). Posts on accounts that stay active are not read.
 *
 * All paused accounts, not only the ones this run paused, so a plan sync that
 * paused them first (a webhook after the grace) is covered as well. Returns
 * the posts moved.
 */
async function endGrace(
  userId: string,
  subscription: Stripe.Subscription,
  nowMs: number
): Promise<{ postsHeld: number; paused: number }> {
  await enforcePlanAccountLimit(userId, subscription);
  const { paused } = await accountsByAge(userId);
  const postsHeld = await holdPostsOnPausedAccounts(
    userId,
    new Set(paused.map((doc) => doc.id)),
    nowMs,
    'billing.reconcile_past_due.hold_posts'
  );
  return { postsHeld, paused: paused.length };
}

/**
 * `past_due_accounts_paused`, the "accounts paused" email
 * (`emails/lifecycle/payment-failed-pause.ts`), once per failed renewal: the
 * first run that ends the grace latches `pastDuePausedNotifiedAt`, which the
 * recovery clears (`pastDueStampFields`) and reads for the "you're back"
 * email. Latched before the event: a failed run sends one email fewer, never two.
 */
async function notifyPaused(
  doc: FirebaseFirestore.QueryDocumentSnapshot,
  user: FirebaseFirestore.DocumentData,
  moved: { postsHeld: number; paused: number },
  nowMs: number
): Promise<boolean> {
  if (user.pastDuePausedNotifiedAt) return false;
  await doc.ref.update({ pastDuePausedNotifiedAt: Timestamp.fromMillis(nowMs) });
  const plan = paidPlanOf(user) ?? 'business';
  const invoiceUrl = typeof user.proPastDueInvoiceUrl === 'string' ? user.proPastDueInvoiceUrl : null;
  const fallback = invoiceUrl ?? 'https://antwork.io/billing';
  await captureServer(doc.id, EVENTS.PAST_DUE_ACCOUNTS_PAUSED, {
    billing_model: 'plans',
    plan,
    plan_id: publicPlanId(plan),
    plan_name: PAID_PLAN_NAMES[plan],
    accounts_paused: moved.paused,
    posts_held: moved.postsHeld,
    // Valid two weeks past the grace end (`CARD_UPDATE_DAYS_AFTER_GRACE`):
    // Stripe keeps retrying after the pause.
    billing_update_url: cardUpdateUrl(doc.id, pastDueGraceEnd(user.proPastDueSince), nowMs) ?? fallback,
    update_card_url: fallback,
    billing_url: 'https://antwork.io/billing',
  });
  return true;
}

/**
 * The daily pass over paid plans in a failed renewal (`past-due.ts`), from the
 * billing-reconcile cron.
 *
 * Nothing else would act when the grace ends: no webhook fires on a date, and
 * a retry that fails again leaves the subscription `past_due` with nothing to
 * sync. So for each `proStatus == 'past_due'` user this asks Stripe:
 *  - no longer past due (a webhook that never arrived): `syncProSubscription`,
 *    which restores a paid plan (`payment_recovered`) or ends a cancelled one;
 *  - still past due and not stamped (it went past due before the stamp
 *    existed): starts the grace at the open invoice's first attempt;
 *  - still past due past the grace: `endGrace`, which pauses the accounts
 *    above Free's and keeps them, tokens included, for the payment that brings
 *    them back, and holds their scheduled posts as drafts until then.
 *    Idempotent, so a second run moves nothing. The first run that does it
 *    sends the "accounts paused" email (`notifyPaused`).
 *
 * Before the grace ends nothing moves: a failed payment keeps its queue.
 *
 * `dryRun` reads and counts, and writes nothing.
 */
export async function sweepPastDuePlans(
  stripe: Stripe,
  { dryRun = false, nowMs = Date.now() }: { dryRun?: boolean; nowMs?: number } = {}
): Promise<PastDueSweepResult> {
  const result: PastDueSweepResult = {
    checked: 0,
    resynced: 0,
    stamped: 0,
    lapsed: 0,
    postsHeld: 0,
    pausedNotified: 0,
    failed: 0,
  };
  const snapshot = await getAdminDb().collection('users').where('proStatus', '==', 'past_due').get();
  for (const doc of snapshot.docs) {
    result.checked += 1;
    try {
      const user = doc.data();
      const subscriptionId = user.proSubscriptionId as string | undefined;
      if (!subscriptionId) continue;
      const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['latest_invoice'] });
      if (subscription.status !== 'past_due') {
        result.resynced += 1;
        if (!dryRun) await syncProSubscription(subscription);
        continue;
      }
      if (!user.proPastDueSince) {
        // From the open invoice's first attempt, so a customer who went past
        // due before the stamp existed keeps only the days they had left.
        const invoice = typeof subscription.latest_invoice === 'object' ? subscription.latest_invoice : null;
        const startMs = Math.min(invoiceFirstAttemptMs(invoice) ?? nowMs, nowMs);
        result.stamped += 1;
        if (!dryRun) await doc.ref.update({ proPastDueSince: Timestamp.fromMillis(startMs) });
        if (pastDueGraceLapsed('past_due', startMs, nowMs)) {
          result.lapsed += 1;
          if (!dryRun) {
            const moved = await endGrace(doc.id, subscription, nowMs);
            result.postsHeld += moved.postsHeld;
            if (await notifyPaused(doc, user, moved, nowMs)) result.pausedNotified += 1;
          }
        }
        continue;
      }
      if (pastDueGraceLapsed('past_due', user.proPastDueSince, nowMs)) {
        result.lapsed += 1;
        if (!dryRun) {
          const moved = await endGrace(doc.id, subscription, nowMs);
          result.postsHeld += moved.postsHeld;
          if (await notifyPaused(doc, user, moved, nowMs)) result.pausedNotified += 1;
        }
      }
    } catch (error) {
      result.failed += 1;
      await reportServerError(error, 'billing.reconcile_past_due', { distinctId: doc.id });
    }
  }
  return result;
}
