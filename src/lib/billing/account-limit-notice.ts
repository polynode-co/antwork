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
 * Null when there is nothing to say: another reason, no account limit, or a
 * limit the plan no longer hits (`isAccountLimitCleared`).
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

type LimitSummary = Pick<PlansSummary, 'tier' | 'trialPlan' | 'accountLimit' | 'accountsUsed' | 'accountsPaused' | 'canTrial'>;

/**
 * A limit link opened again once the plan has room: the trial was switched to a
 * bigger plan, a plan bought, or an account removed. The link (bookmarked, or
 * handed back by the user's AI) still says the limit was hit, and saying it
 * again sends people round the same loop (a Business trial at 6 of 10 kept
 * landing on "your trial includes 5 accounts", 2026-11-18).
 */
export function isAccountLimitCleared(reason: UpgradeReason | null, summary: LimitSummary): boolean {
  if (!reason || !ACCOUNT_LIMIT_REASONS.has(reason)) return false;
  const limit = summary.accountLimit;
  return limit !== null && summary.accountsUsed + summary.accountsPaused < limit;
}

export function accountLimitNotice(
  reason: UpgradeReason | null,
  summary: LimitSummary
): AccountLimitNotice | null {
  if (!reason || !ACCOUNT_LIMIT_REASONS.has(reason)) return null;
  if (isAccountLimitCleared(reason, summary)) return null;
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
