import { NextResponse } from 'next/server';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { sweepFoundingOffers, sweepFreeGrace, sweepProTrials } from '@/lib/billing/pro-trial-sweep';
import { sweepCancelledPlans } from '@/lib/billing/subscription-cancel-notices';
import { sweepPastDueReminders } from '@/lib/billing/past-due-reminders';
import { isBillingOff } from '@/lib/billing/billing-off';

export const dynamic = 'force-dynamic';

/**
 * The daily trial sweep (Free/Pro plans): the notice before a trial ends,
 * the move to Free after it, the founding offer's reminder a week before
 * it ends, and the migrated users' notices before their unlimited posts end. Called by Cloud Scheduler. See `pro-trial-sweep.ts`.
 * Also the notice before a cancelled paid plan ends (`subscription-cancel-notices.ts`),
 * and the two follow-ups to a failed renewal's email (`past-due-reminders.ts`).
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }
    // No billing, no trials, offers or plans to end (`billing-off.ts`).
    if (isBillingOff()) return NextResponse.json({ success: true, skipped: 'billing_off' });

    const result = {
      ...(await sweepProTrials()),
      ...(await sweepFoundingOffers()),
      ...(await sweepFreeGrace()),
      ...(await sweepCancelledPlans()),
      ...(await sweepPastDueReminders()),
    };

    // No `attempted` / `updated` / `failed`: a day with no trial ending is a
    // healthy run, not a dead one. See connect-sweep.
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'pro_trial_sweep',
      trials_ending: result.ending,
      trials_ended: result.ended,
      offers_ending: result.offersEnding,
      grace_ending: result.graceEnding,
      grace_ends_today: result.graceEndsToday,
      grace_ended: result.graceEnded,
      plans_ending: result.plansEnding,
      payment_reminders: result.paymentReminders,
      payment_last_calls: result.paymentLastCalls,
      payment_reminders_stopped: result.paymentRemindersStopped,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    await reportServerError(error, 'cron.pro_trial_sweep');
    return NextResponse.json(
      {
        error: 'Failed to sweep Pro trials',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
