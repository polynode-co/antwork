import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { PLANS, trialEnd, trialPlanOf } from './entitlements';
import { resolveBillingModel } from './billing-model';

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

/**
 * Stamp the sign-up trial for an account that is being provisioned.
 *
 * `stampPlansTrial` otherwise only runs from a post-quota read outside a
 * transaction, which a user can go days without making. MCP-first sign-ups
 * (the OAuth token exchange, no browser) never made one: after the plans
 * launch, some of them were left at `plan: free` with no
 * `proTrialEndsAt` and no `trial_started`. Their trial still applied (it is
 * derived from `createTime`), but the trial funnel counted them as never
 * having started one. Called from first-workspace provisioning, which every
 * sign-up path goes through: the browser's `/workspace/new`, the token exchange
 * and the REST API.
 *
 * One read; writes only the first time (the stamp is the latch). Never throws:
 * provisioning must not fail over a billing stamp.
 */
export async function stampSignupTrial(userId: string): Promise<void> {
  try {
    const ref = getAdminDb().collection('users').doc(userId);
    const doc = await ref.get();
    const data = doc.data();
    if (!data || data.proTrialEndsAt) return;
    const createdAtMs = doc.createTime ? doc.createTime.toMillis() : null;
    if (resolveBillingModel(data.billingModel, createdAtMs) !== 'plans') return;
    await stampPlansTrial(ref, data, createdAtMs);
  } catch (error) {
    await reportServerError(error, 'billing.stamp_signup_trial', { distinctId: userId });
  }
}
