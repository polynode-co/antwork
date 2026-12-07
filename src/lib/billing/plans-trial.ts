import { Timestamp } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { PLANS, trialEnd, trialPlanOf } from './entitlements';
import { resolveBillingModel } from './billing-model';
import { isBillingOff } from './billing-off';
import { partnerProps } from '@/lib/partners/partner-code';

/**
 * When the Firebase Auth user was created, or null when it cannot be read.
 *
 * The profile's `createTime` is reset by deleting the document and signing in
 * again, which would read as a new account with a fresh trial. The Auth user's
 * creation time is not: no client can delete one and keep the same uid.
 */
export async function authCreatedAtMs(userId: string): Promise<number | null> {
  try {
    const user = await getAdminAuth().getUser(userId);
    const ms = Date.parse(user.metadata.creationTime);
    return Number.isFinite(ms) ? ms : null;
  } catch (error) {
    // error-reporting: log-only — the trial then starts at the profile's
    // `createTime`, which is the answer for every account that was never reset.
    console.warn('[plans-trial] could not read the Auth creation time', userId, error);
    return null;
  }
}

/**
 * When the account's sign-up trial starts: the earlier of the profile's
 * `createTime` and the Auth user's creation time. Null when the profile has no
 * `createTime` (it does not exist), as `trialEnd` expects.
 */
export function trialStartOf(docCreatedAtMs: number | null, authCreatedMs: number | null): number | null {
  if (docCreatedAtMs === null) return null;
  return authCreatedMs !== null && authCreatedMs < docCreatedAtMs ? authCreatedMs : docCreatedAtMs;
}

/**
 * Write the trial's end onto a `plans` user who does not carry one yet.
 *
 * Every new sign-up starts on a `PLANS.trialDays`-day trial of
 * `PLANS.trialPlan` (Pro). Until this runs, the server derives the end from
 * the document's `createTime`; once it has, the date is on the document for
 * everything that reads it without a `createTime` (the daily-cap tier, the
 * browser, the MCP service), and it is the record that this account's one
 * trial has been used. Fail-soft: the derivation still answers if the write
 * does not land. The stamped start is `trialStartOf`, so a profile that was
 * deleted and recreated is stamped with the trial it already had.
 *
 * `data` was read earlier, outside any transaction, so it only rules out an
 * account already stamped. The claim itself is `claimTrialStamp`'s
 * transaction: a quota read that runs beside the sign-up stamp, or beside
 * another quota read, would otherwise see the same unstamped data and send a
 * second `trial_started` (#3661).
 */
export async function stampPlansTrial(
  ref: FirebaseFirestore.DocumentReference,
  data: FirebaseFirestore.DocumentData | undefined,
  createdAtMs: number | null
): Promise<void> {
  if (!data || data.proTrialEndsAt || createdAtMs === null) return;
  await claimTrialStamp(ref.id, 'billing.stamp_plans_trial');
}

/** The trial fields to write on an unstamped account, or null when it has no trial. */
function trialStamp(
  data: FirebaseFirestore.DocumentData,
  startMs: number | null
): { end: number; fields: { proTrialEndsAt: Timestamp; proTrialStartedAt: Timestamp } } | null {
  if (startMs === null) return null;
  const end = trialEnd(data, startMs);
  if (end === null) return null;
  return {
    end,
    fields: {
      proTrialEndsAt: Timestamp.fromMillis(end),
      proTrialStartedAt: Timestamp.fromMillis(startMs),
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
 * The browser runs both at once for a new web account, and a post-quota read
 * can run beside either, so every stamp goes through `claimTrialStamp`.
 * Never throws: neither a sign-up nor provisioning may fail over a billing
 * stamp.
 */
export async function stampSignupTrial(userId: string): Promise<void> {
  await claimTrialStamp(userId, 'billing.stamp_signup_trial');
}

/**
 * Stamp the trial and emit `trial_started`, once per account. The read and
 * the write share a transaction: whichever caller claims the stamp emits the
 * event, every other sees `proTrialEndsAt` and does nothing. Never throws.
 */
async function claimTrialStamp(userId: string, scope: string): Promise<void> {
  // No billing, no trial (`billing-off.ts`): nothing is stamped or counted.
  if (isBillingOff()) return;
  try {
    const db = getAdminDb();
    const ref = db.collection('users').doc(userId);
    // Read before the transaction: it is not a Firestore read, and a retried
    // transaction need not repeat it.
    const authMs = await authCreatedAtMs(userId);
    const claimed = await db.runTransaction(async (tx) => {
      const doc = await tx.get(ref);
      const data = doc.data();
      if (!data || data.proTrialEndsAt) return null;
      const createdAtMs = doc.createTime ? doc.createTime.toMillis() : null;
      if (resolveBillingModel(data.billingModel, createdAtMs) !== 'plans') return null;
      const stamp = trialStamp(data, trialStartOf(createdAtMs, authMs));
      if (!stamp) return null;
      tx.update(ref, stamp.fields);
      return { data, end: stamp.end };
    });
    if (claimed) await captureTrialStarted(userId, claimed.data, claimed.end);
  } catch (error) {
    await reportServerError(error, scope, { distinctId: userId });
  }
}
