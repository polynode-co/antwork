import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { reportServerError } from '@/lib/server-error-reporting';
import { syncAccountQuantity } from '@/lib/billing/account-subscription';
import { syncExtraAccounts } from '@/lib/billing/pro-subscription';
import { abandonedAccountFields } from '@/lib/socials/account-billing';
import { youtubeDeletionStamp } from '@/lib/youtube-data/stamp';
import { captureAccountCheckoutAbandoned } from '@/lib/billing-analytics';
import { log } from '@/lib/log';
import { isBillingOff, stripeSecretKey } from '@/lib/billing/billing-off';
import { reconcileTicketbaiInvoices } from '@/lib/billing/invoicing/ticketbai-invoicing';
import { sweepPastDuePlans, type PastDueSweepResult } from '@/lib/billing/past-due-sweep';
import Stripe from 'stripe';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/** Pending accounts older than this are released; the checkout is long dead. */
const PENDING_TTL_HOURS = 48;

/**
 * Make Stripe agree with Firestore about how many accounts a user is paying for.
 *
 * FIRESTORE IS THE SOURCE OF TRUTH; Stripe follows. Every write path that moves
 * a billable account already calls `syncAccountQuantity`, and every one of them
 * catches a failure, reports it and lets the user's action succeed anyway —
 * disconnecting an account should not fail because Stripe timed out. Those
 * catches are only defensible because something comes back later and repairs the
 * quantity. Until this job existed, nothing did: six comments across the billing
 * code asserted a nightly reconciliation that had never been written, so a
 * single failed sync left a user permanently over- or under-billed with no path
 * back.
 *
 * `proration: 'none'`, always. A drift is OUR defect, and back-charging a
 * customer a partial month for it is wrong — the corrected quantity takes effect
 * from the next invoice.
 *
 * Idempotent and safe to run repeatedly: `syncAccountQuantity` recounts
 * Firestore, compares against the live item, and no-ops when they already agree.
 * A run that repairs nothing is the expected outcome.
 *
 * READ COST: one `users` query plus two `social_accounts` queries per subscribed
 * user (`countBillableAccounts`), so the cost grows with subscribed users.
 * Re-estimate it before raising the frequency.
 */
export async function GET(request: NextRequest) {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    // `?dryRun=1` reports what it would change without touching Stripe. The
    // whole point of this job is to move money, so being able to look first
    // matters.
    const dryRun = request.nextUrl.searchParams.get('dryRun') === '1';
    // No billing, nothing in Stripe to agree with (`billing-off.ts`).
    if (isBillingOff()) return NextResponse.json({ success: true, skipped: 'billing_off' });

    const repaired = await reconcileQuantities(dryRun);
    const released = await releaseStalePending(dryRun);
    const plansExtras = await reconcilePlansExtras(dryRun);
    const pastDue = await reconcilePastDue(dryRun);
    const ticketbaiInvoices = await reconcileTicketbai(dryRun);

    // `cron_run_completed` and a `job` label deliberately, NOT a bespoke event
    // name: that is the shape `google_logging_metric.cron_run_count` already
    // extracts, so this job joins the existing cron observability instead of
    // needing its own metric.
    //
    // It does NOT emit `attempted` / `updated`, which would put it in front of
    // the dead-run alert — and for this job "looked at N users, changed
    // nothing" is the HEALTHY outcome, so that policy would fire every night.
    log.info('billing reconciliation finished', {
      job: 'billing_reconcile',
      event: 'cron_run_completed',
      dryRun,
      checked: repaired.checked,
      repaired: repaired.repaired.length,
      failed: repaired.failed,
      releasedPending: released,
      plansExtrasChanged: plansExtras.changed,
      pastDueChecked: pastDue?.checked ?? 0,
      pastDueLapsed: pastDue?.lapsed ?? 0,
      pastDuePausedNotified: pastDue?.pausedNotified ?? 0,
      pastDueResynced: pastDue?.resynced ?? 0,
      ticketbaiInvoicesChecked: ticketbaiInvoices.checked,
      ticketbaiInvoicesFailed: ticketbaiInvoices.failed,
      ticketbaiInvoicesMissing: ticketbaiInvoices.missing,
      ticketbaiInvoicesUninvoiced: ticketbaiInvoices.uninvoiced,
      ticketbaiInvoicesStale: ticketbaiInvoices.stale,
    });

    return NextResponse.json({
      success: true,
      dryRun,
      checked: repaired.checked,
      repaired: repaired.repaired,
      failed: repaired.failed,
      releasedPending: released,
      plansExtrasChanged: plansExtras.changed,
      pastDue,
      ticketbaiInvoices,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.cron.billing_reconcile', {
      body: { error: 'Billing reconciliation failed' },
    });
  }
}

async function reconcileQuantities(dryRun: boolean): Promise<{
  checked: number;
  repaired: Array<{ userId: string; from: number; to: number }>;
  failed: number;
}> {
  // Only users who have been through checkout can drift. Everyone inside the
  // free allowance has no Stripe subscription to disagree with.
  //
  // `orderBy` is the field-exists idiom, NOT `where('...', '!=', null)`. The
  // latter was tried first and returns ZERO documents against real data — which
  // would have made this job a silent no-op that reports success forever, the
  // exact failure class it exists to prevent. Verified against dev Firestore.
  const subscribed = await adminDb
    .collection('users')
    .orderBy('accountSubscriptionId')
    .get();

  const repaired: Array<{ userId: string; from: number; to: number }> = [];
  let failed = 0;

  for (const doc of subscribed.docs) {
    try {
      if (dryRun) {
        continue;
      }
      const result = await syncAccountQuantity(doc.id, { proration: 'none' });
      if (result.changed) {
        repaired.push({ userId: doc.id, from: result.from, to: result.to });

        // A repair is a DEFECT SIGNAL, not routine bookkeeping: it means a sync
        // on connect or disconnect failed and nobody noticed. Logged at warning
        // so a log-based metric can count them and alert if the rate climbs.
        log.warn('billing quantity drift repaired', {
          job: 'billing_reconcile',
          event: 'billing_drift_repaired',
          userId: doc.id,
          from: result.from,
          to: result.to,
        });
      }
    } catch (error) {
      // One user's failure must not abandon the rest. Reported per user, since
      // a single persistently broken subscription is exactly what this job is
      // for and it should be visible rather than aggregated away.
      failed += 1;
      await reportServerError(error, 'billing.reconcile_user', {
        distinctId: doc.id,
      });
    }
  }

  return { checked: subscribed.size, repaired, failed };
}

/**
 * Give back accounts whose checkout was never completed.
 *
 * `checkout.session.expired` handles the normal case and additionally discards
 * the stored OAuth tokens. This is the backstop for a webhook that never
 * arrived: without it a `pending_payment` row sits forever, invisible in the
 * connections list except as a "Finish setup" banner for a session that expired
 * days ago.
 */
async function releaseStalePending(dryRun: boolean): Promise<number> {
  const cutoffMs = Date.now() - PENDING_TTL_HOURS * 60 * 60 * 1000;

  // Equality on `billingState` only, with the age filtered in memory.
  //
  // Adding `.where('connectedAt', '<', cutoff)` needs a composite index
  // (`billingState,connectedAt`) that does not exist — verified against dev,
  // where Firestore answers that query with FAILED_PRECONDITION. Declaring one
  // is not free either: `firestore.indexes.json` must stay the exact union of
  // dev and prd actual indexes or the deploy aborts and takes the rules release
  // with it.
  //
  // Not a scan in disguise: `pending_payment` is a transient state that this
  // very job drains, so the set does not accumulate.
  const pending = await adminDb
    .collection('social_accounts')
    .where('billingState', '==', 'pending_payment')
    .get();

  const stale = pending.docs.filter((doc) => {
    const connectedAt = doc.data().connectedAt as Timestamp | undefined;
    // No timestamp at all means we cannot prove it is old. Left alone: the
    // expiry webhook is still the primary path, and releasing an account we
    // cannot date would be worse than leaving it for a human.
    return connectedAt ? connectedAt.toMillis() < cutoffMs : false;
  });

  if (dryRun) {
    return stale.length;
  }

  let released = 0;
  // Grouped by owner, not emitted per document. This job sweeps every user at
  // once, so one event per document would report a single person's abandonment
  // as several — and the funnel counts people, not rows.
  const byOwner = new Map<string, { platforms: string[]; oldestHours: number }>();

  for (const doc of stale) {
    try {
      await doc.ref.update({ ...abandonedAccountFields(), ...youtubeDeletionStamp(doc.data(), 'disconnected') });
      released += 1;

      const data = doc.data();
      const ownerId = data.ownerId as string | undefined;
      if (!ownerId) continue;

      const connectedAt = data.connectedAt as Timestamp | undefined;
      const hours = connectedAt ? (Date.now() - connectedAt.toMillis()) / 3_600_000 : 0;
      const entry = byOwner.get(ownerId) ?? { platforms: [], oldestHours: 0 };
      const platform = data.platform as string | undefined;
      if (platform) entry.platforms.push(platform);
      entry.oldestHours = Math.max(entry.oldestHours, hours);
      byOwner.set(ownerId, entry);
    } catch (error) {
      await reportServerError(error, 'billing.reconcile_release_pending', {
        accountId: doc.id,
      });
    }
  }

  // The third abandonment path, and the quietest: it only runs when the
  // `checkout.session.expired` webhook never arrived. Distinguished by
  // `reason` so a rising `swept` share reads as a webhook-delivery problem
  // rather than as more users changing their minds.
  for (const [ownerId, entry] of byOwner) {
    await captureAccountCheckoutAbandoned({
      userId: ownerId,
      reason: 'swept',
      releasedAccounts: entry.platforms.length,
      platforms: entry.platforms,
      hoursPending: Math.round(entry.oldestHours),
    });
  }

  return released;
}

/**
 * TicketBAI invoices (`billing/invoicing/ticketbai-invoicing.ts`): the polling
 * fallback for Verifacti's webhook (answers still due are read, and the
 * correctives and emails that waited for them go out), paid charges of the
 * last days without an invoice, and one `ticketbai_invoices_need_attention`
 * log line for what is still not accepted a day on, and for every older paid
 * charge since `reconcileSince` that still has no invoice (reported, not
 * invoiced: that is the admin's backfill). Failures stay on each charge's
 * record, for the admin list.
 */
async function reconcileTicketbai(dryRun: boolean): Promise<{ checked: number; failed: number; missing: number; uninvoiced: number; stale: number }> {
  const none = { checked: 0, failed: 0, missing: 0, uninvoiced: 0, stale: 0 };
  const key = stripeSecretKey();
  if (dryRun || !key) return none;
  try {
    const result = await reconcileTicketbaiInvoices(new Stripe(key, { apiVersion: '2026-11-18.endive' }));
    return { checked: result.checked, failed: result.failed, missing: result.missing.length, uninvoiced: result.uninvoiced.length, stale: result.stale.length };
  } catch (error) {
    await reportServerError(error, 'billing.reconcile_ticketbai_invoices', {});
    return none;
  }
}

/**
 * Paid plans in a failed renewal (`billing/past-due-sweep.ts`): the grace's
 * end, and recoveries whose webhook never arrived.
 */
async function reconcilePastDue(dryRun: boolean): Promise<PastDueSweepResult | null> {
  const key = stripeSecretKey();
  if (!key) return null;
  try {
    return await sweepPastDuePlans(new Stripe(key, { apiVersion: '2026-11-18.endive' }), { dryRun });
  } catch (error) {
    await reportServerError(error, 'billing.reconcile_past_due_query', {});
    return null;
  }
}

/**
 * Free/Pro plans: set each Pro subscription's extra-account item to the
 * accounts above 10. A connect past 10 is not billed at connect time (eleven
 * OAuth callbacks would each need to), so this is where it lands, at most a day
 * late and prorated from then.
 */
async function reconcilePlansExtras(dryRun: boolean): Promise<{ changed: number }> {
  const snapshot = await adminDb
    .collection('users')
    .where('proStatus', 'in', ['active', 'past_due'])
    .get();
  if (dryRun) return { changed: 0 };
  let changed = 0;
  for (const doc of snapshot.docs) {
    try {
      if ((await syncExtraAccounts(doc.id)).changed) changed += 1;
    } catch (error) {
      await reportServerError(error, 'billing.reconcile_plans_extras', { distinctId: doc.id });
    }
  }
  return { changed };
}
