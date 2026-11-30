import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { resolveBillingModel } from './billing-model';
import { PLANS, trialEnd, trialPlanOf, trialStatus, type PaidPlan } from './entitlements';
import { enforcePlanAccountLimit } from './pro-subscription';
import { authCreatedAtMs, trialStartOf } from './plans-trial';
import { partnerProps } from '@/lib/partners/partner-code';

/** Why a trial could not be chosen; each is a 409 the browser answers with checkout or a message. */
export type TrialRefusal = 'not_on_plans' | 'trial_used' | 'not_eligible';

export type ChooseTrialResult =
  | { ok: true; started: boolean; trialPlan: PaidPlan; trialEndsAt: number }
  | { ok: false; reason: TrialRefusal };

/**
 * Choose which paid plan the account's one no-card trial gives.
 *
 *   - Inside the trial: the plan changes and the end does not, so a trial
 *     can be moved between plans but never stretched.
 *   - Never trialled (no `proTrialEndsAt` and nothing to derive): a fresh
 *     `PLANS.trialDays` of that plan starts now.
 *   - Trial used, paying or comped: refused; the browser goes to checkout.
 *
 * The read and the write are one transaction, so two clicks cannot both start
 * a fresh trial. The accounts are then brought in line with the new plan's
 * limit: a bigger trial plan restores paused accounts, a smaller one pauses
 * the newest above its limit, exactly as a paid switch does.
 */
export async function chooseTrialPlan(
  userId: string,
  plan: PaidPlan,
  nowMs: number = Date.now()
): Promise<ChooseTrialResult> {
  const db = getAdminDb();
  const ref = db.collection('users').doc(userId);
  const authMs = await authCreatedAtMs(userId);

  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data();
    const createdAtMs = snap.createTime ? snap.createTime.toMillis() : null;
    if (!data || resolveBillingModel(data.billingModel, createdAtMs) !== 'plans') {
      return { ok: false as const, reason: 'not_on_plans' as const };
    }
    // The sign-up trial runs from the Auth user's birth when that is earlier,
    // so a recreated profile does not read as a new account's trial.
    const startMs = trialStartOf(createdAtMs, authMs);
    const status = trialStatus(data, nowMs, startMs);
    if (status === 'used') return { ok: false as const, reason: 'trial_used' as const };
    if (status === 'none') return { ok: false as const, reason: 'not_eligible' as const };

    if (status === 'active') {
      const end = trialEnd(data, startMs)!;
      const from = trialPlanOf(data);
      tx.update(ref, {
        trialPlan: plan,
        // A trial still derived from the sign-up date is stamped here, so
        // its end is on the document from now on.
        ...(data.proTrialEndsAt
          ? {}
          : {
              proTrialEndsAt: Timestamp.fromMillis(end),
              ...(startMs !== null ? { proTrialStartedAt: Timestamp.fromMillis(startMs) } : {}),
            }),
        updatedAt: Timestamp.fromMillis(nowMs),
      });
      return { ok: true as const, started: false, from, trialEndsAt: end, partner: undefined };
    }

    const end = nowMs + PLANS.trialDays * 86_400_000;
    tx.update(ref, {
      trialPlan: plan,
      proTrialStartedAt: Timestamp.fromMillis(nowMs),
      proTrialEndsAt: Timestamp.fromMillis(end),
      updatedAt: Timestamp.fromMillis(nowMs),
    });
    return { ok: true as const, started: true, from: null, trialEndsAt: end, partner: partnerProps(data).partner };
  });

  if (!outcome.ok) return outcome;

  if (outcome.started) {
    await captureServer(
      userId,
      EVENTS.TRIAL_STARTED,
      {
        trial_plan: plan,
        trial_days: PLANS.trialDays,
        trial_ends_at: new Date(outcome.trialEndsAt).toISOString(),
        source: 'choice',
        ...(outcome.partner ? { partner: outcome.partner } : {}),
      },
      { set: { billing_model: 'plans', plan_tier: 'trial', trial_plan: plan } }
    );
  } else if (outcome.from !== plan) {
    await captureServer(
      userId,
      EVENTS.TRIAL_PLAN_SWITCHED,
      {
        from: outcome.from,
        to: plan,
        trial_ends_at: new Date(outcome.trialEndsAt).toISOString(),
        days_left: Math.max(0, Math.ceil((outcome.trialEndsAt - nowMs) / 86_400_000)),
      },
      { set: { trial_plan: plan } }
    );
  }

  await enforcePlanAccountLimit(userId);
  return { ok: true, started: outcome.started, trialPlan: plan, trialEndsAt: outcome.trialEndsAt };
}
