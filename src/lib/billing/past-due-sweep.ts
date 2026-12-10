import type Stripe from 'stripe';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { enforcePlanAccountLimit, syncProSubscription } from './pro-subscription';
import { invoiceFirstAttemptMs, pastDueGraceLapsed } from './past-due';

export interface PastDueSweepResult {
  /** Past-due plans looked at. */
  checked: number;
  /** Stripe no longer says past due (paid, or cancelled): re-synced from it. */
  resynced: number;
  /** Past due with no grace stamp yet (from before this existed): stamped from the open invoice. */
  stamped: number;
  /** Past their grace: accounts above Free's paused. */
  lapsed: number;
  failed: number;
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
 *  - still past due past the grace: `enforcePlanAccountLimit`, which pauses
 *    the accounts above Free's and keeps them, tokens and posts included, for
 *    the payment that brings them back. Idempotent, so a second run moves
 *    nothing.
 *
 * `dryRun` reads and counts, and writes nothing.
 */
export async function sweepPastDuePlans(
  stripe: Stripe,
  { dryRun = false, nowMs = Date.now() }: { dryRun?: boolean; nowMs?: number } = {}
): Promise<PastDueSweepResult> {
  const result: PastDueSweepResult = { checked: 0, resynced: 0, stamped: 0, lapsed: 0, failed: 0 };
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
          if (!dryRun) await enforcePlanAccountLimit(doc.id, subscription);
        }
        continue;
      }
      if (pastDueGraceLapsed('past_due', user.proPastDueSince, nowMs)) {
        result.lapsed += 1;
        if (!dryRun) await enforcePlanAccountLimit(doc.id, subscription);
      }
    } catch (error) {
      result.failed += 1;
      await reportServerError(error, 'billing.reconcile_past_due', { distinctId: doc.id });
    }
  }
  return result;
}
