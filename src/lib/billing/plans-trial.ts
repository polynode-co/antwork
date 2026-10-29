import { Timestamp } from 'firebase-admin/firestore';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { PLANS, trialEnd, trialPlanOf } from './entitlements';

/**
 * Write the trial's end onto a `plans` user who does not carry one yet.
 *
 * Every new sign-up starts on a `PLANS.trialDays`-day trial of
 * `PLANS.trialPlan` (Pro). Until this runs, the server derives the end from
 * the document's `createTime`; once it has, the date is on the document for
 * everything that reads it without a `createTime` (the daily-cap tier, the
 * browser, the MCP service), and it is the record that this account's one
 * trial has been used. Fail-soft: the derivation still answers if the write
 * does not land.
 */
export async function stampPlansTrial(
  ref: FirebaseFirestore.DocumentReference,
  data: FirebaseFirestore.DocumentData | undefined,
  createdAtMs: number | null
): Promise<void> {
  if (!data || data.proTrialEndsAt || createdAtMs === null) return;
  const end = trialEnd(data, createdAtMs);
  if (end === null) return;
  try {
    await ref.update({
      proTrialEndsAt: Timestamp.fromMillis(end),
      proTrialStartedAt: Timestamp.fromMillis(createdAtMs),
    });
  } catch (error) {
    await reportServerError(error, 'billing.stamp_plans_trial', { distinctId: ref.id });
    return;
  }
  // The sign-up trial's start, once per account (the stamp is the latch). A
  // trial whose end had already passed when first stamped never ran.
  if (end > Date.now()) {
    await captureServer(
      ref.id,
      EVENTS.TRIAL_STARTED,
      {
        trial_plan: trialPlanOf(data),
        trial_days: PLANS.trialDays,
        trial_ends_at: new Date(end).toISOString(),
        source: 'signup',
      },
      { set: { trial_plan: trialPlanOf(data) } }
    );
  }
}
