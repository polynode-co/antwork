import { PLANS, isPaidPlan, type PaidPlan } from './entitlements';
import { recommendedPlan, type UpgradeReason } from './billing-link';
import type { PlansSummary } from './plans-summary';

/** The reasons `/billing` is opened with when an account connect is refused at the plan's limit. */
const ACCOUNT_LIMIT_REASONS: ReadonlySet<UpgradeReason> = new Set([
  'account_limit',
  'trial_account_limit',
  'builder_account_limit',
  'business_account_limit',
  'scale_account_limit',
]);

/**
 * The line `/billing` leads with after a connect was refused at the account
 * limit (`?error=plan_account_limit`): the real usage, and the way out.
 *
 *  - `switch_trial`: a running trial whose plan can still be changed
 *    (`canTrial`). The next plan up is free to try for the rest of the same
 *    trial (`chooseTrialPlan`), so that is offered before any checkout.
 *  - `upgrade`: everyone else. Upgrade, or remove an account.
 *
 * Null when there is nothing to say: another reason, or no account limit.
 * Pure, so it is tested without rendering the page.
 */
export type AccountLimitNotice =
  | { kind: 'upgrade'; used: number; limit: number; plan: 'free' | PaidPlan }
  | {
      kind: 'switch_trial';
      used: number;
      limit: number;
      plan: PaidPlan;
      next: PaidPlan;
      nextLimit: number;
    };

export function accountLimitNotice(
  reason: UpgradeReason | null,
  summary: Pick<PlansSummary, 'tier' | 'trialPlan' | 'accountLimit' | 'accountsUsed' | 'accountsPaused' | 'canTrial'>
): AccountLimitNotice | null {
  if (!reason || !ACCOUNT_LIMIT_REASONS.has(reason)) return null;
  const limit = summary.accountLimit;
  if (limit === null) return null;
  const used = summary.accountsUsed;
  if (summary.tier === 'trial') {
    const plan: PaidPlan = summary.trialPlan ?? 'builder';
    const next = recommendedPlan(reason, used + summary.accountsPaused, 'trial', plan);
    if (summary.canTrial && next !== plan) {
      return { kind: 'switch_trial', used, limit, plan, next, nextLimit: PLANS[next].accounts };
    }
    return { kind: 'upgrade', used, limit, plan };
  }
  if (summary.tier === 'free' || isPaidPlan(summary.tier)) {
    return { kind: 'upgrade', used, limit, plan: summary.tier };
  }
  return null;
}
