import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { PLANS, trialEnd, trialPlanOf } from './entitlements';
import { resolveBillingModel } from './billing-model';
import { partnerProps } from '@/lib/partners/partner-code';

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
  if (!data || data.proTrialEndsAt) return;
  let stamp: ReturnType<typeof trialStamp>;
  try {
    stamp = trialStamp(data, createdAtMs);
    if (!stamp) return;
    await ref.update(stamp.fields);
  } catch (error) {
    await reportServerError(error, 'billing.stamp_plans_trial', { distinctId: ref.id });
    return;
  }
  await captureTrialStarted(ref.id, data, stamp.end);
}

/** The trial fields to write on an unstamped account, or null when it has no trial. */
function trialStamp(
  data: FirebaseFirestore.DocumentData,
  createdAtMs: number | null
): { end: number; fields: { proTrialEndsAt: Timestamp; proTrialStartedAt: Timestamp } } | null {
  if (createdAtMs === null) return null;
  const end = trialEnd(data, createdAtMs);
  if (end === null) return null;
  return {
    end,
    fields: {
      proTrialEndsAt: Timestamp.fromMillis(end),
      proTrialStartedAt: Timestamp.fromMillis(createdAtMs),
    },
  };
}

/**
 * The sign-up trial's start, once per account (the stamp is the latch). A
 * trial whose end had already passed when first stamped never ran.
 */
async function captureTrialStarted(
  userId: string,
  data: FirebaseFirestore.DocumentData,
  end: number
): Promise<void> {
  if (end <= Date.now()) return;
  await captureServer(
    userId,
    EVENTS.TRIAL_STARTED,
    {
      trial_plan: trialPlanOf(data),
      trial_days: PLANS.trialDays,
      trial_ends_at: new Date(end).toISOString(),
      source: 'signup',
      ...partnerProps(data),
    },
    { set: { trial_plan: trialPlanOf(data) } }
  );
}

/**
 * Stamp the sign-up trial for a new account.
 *
 * `stampPlansTrial` otherwise only runs from a post-quota read outside a
 * transaction, which a user can go days without making. MCP-first sign-ups
 * (the OAuth token exchange, no browser) never made one: after the plans
 * launch, some of them were left at `plan: free` with no
 * `proTrialEndsAt` and no `trial_started`. Their trial still applied (it is
 * derived from `createTime`), but the trial funnel counted them as never
 * having started one.
 *
 * Called twice per account: where the web records the sign-up
 * (`captureSignUpOnce`, right after `sign_up`), and at first-workspace
 * provisioning, which every path goes through (the browser's `/workspace/new`,
 * the token exchange, the REST API). Provisioning alone missed the sign-ups
 * that stop before a workspace exists (#3202).
 *
 * The browser runs both at once for a new web account, so the read and the
 * write share a transaction: whichever claims the stamp emits `trial_started`,
 * the other sees `proTrialEndsAt` and does nothing. Never throws: neither a
 * sign-up nor provisioning may fail over a billing stamp.
 */
export async function stampSignupTrial(userId: string): Promise<void> {
  try {
    const db = getAdminDb();
    const ref = db.collection('users').doc(userId);
    const claimed = await db.runTransaction(async (tx) => {
      const doc = await tx.get(ref);
      const data = doc.data();
      if (!data || data.proTrialEndsAt) return null;
      const createdAtMs = doc.createTime ? doc.createTime.toMillis() : null;
      if (resolveBillingModel(data.billingModel, createdAtMs) !== 'plans') return null;
      const stamp = trialStamp(data, createdAtMs);
      if (!stamp) return null;
      tx.update(ref, stamp.fields);
      return { data, end: stamp.end };
    });
    if (claimed) await captureTrialStarted(userId, claimed.data, claimed.end);
  } catch (error) {
    await reportServerError(error, 'billing.stamp_signup_trial', { distinctId: userId });
  }
}
