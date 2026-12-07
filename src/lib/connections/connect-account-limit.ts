import { getPlansSummary, type PlansSummary } from '@/lib/billing/plans-summary';
import { onPlanBillingExtras, PAID_PLAN_NAMES } from '@/lib/billing/entitlements';
import { accountLimitReason, recommendedPlan } from '@/lib/billing/billing-link';
import { billingUrl } from '@/lib/billing/limit-reply';
import { workspaceBillingOwner } from '@/lib/workspace-access';

/**
 * The plan's account limit, said before a connect link is handed out (#2698,
 * Iker 2026-11-11): at the limit, a new account is refused before the
 * platform's sign-in (`connect-limit-precheck.ts`), so a link from
 * `get_connection_urls` only bounced back. The answer offers the two ways on: the next plan (`/billing`, its one-click checkout) or choosing
 * which accounts stay active, which frees a slot (`?choose=active`, the picker
 * from #2636: a paused account does not count against the limit).
 *
 * Null when a new account fits, the plan bills extras (Agency), or the owner is
 * not on the plans model. The owner's plan decides: the workspace is billed to them.
 */
export interface ConnectAccountLimit {
  reached: true;
  /** The plan as customers say it ("Free", "Pro", "Business trial"). */
  plan: string;
  used: number;
  limit: number;
  /** The plan page on the plan that holds one more account. */
  upgradeUrl: string;
  upgradePlan: string;
  /** Connections with the picker open. */
  chooseActiveUrl: string;
  /** False for a member: the owner pays, so the owner upgrades or chooses. */
  canDecide: boolean;
  message: string;
  nextStep: string;
}

export function connectAccountLimitFrom(
  summary: Pick<PlansSummary, 'tier' | 'lifetime' | 'trialPlan' | 'accountLimit' | 'accountsUsed' | 'accountsPaused'> | null,
  { workspaceId, isOwner }: { workspaceId: string; isOwner: boolean }
): ConnectAccountLimit | null {
  if (!summary || summary.accountLimit === null || onPlanBillingExtras(summary)) return null;
  if (summary.accountsUsed < summary.accountLimit) return null;
  const reason = accountLimitReason(summary.tier, summary.trialPlan);
  const next = recommendedPlan(reason, summary.accountsUsed + summary.accountsPaused, summary.tier, summary.trialPlan);
  const plan =
    summary.tier === 'trial'
      ? `${PAID_PLAN_NAMES[summary.trialPlan ?? 'builder']} trial`
      : summary.tier === 'free'
        ? 'Free'
        : summary.tier in PAID_PLAN_NAMES
          ? PAID_PLAN_NAMES[summary.tier as keyof typeof PAID_PLAN_NAMES]
          : String(summary.tier);
  const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
  const upgradePlan = PAID_PLAN_NAMES[next];
  return {
    reached: true,
    plan,
    used: summary.accountsUsed,
    limit: summary.accountLimit,
    upgradeUrl: billingUrl(undefined, { plan: next, reason, workspaceId }),
    upgradePlan,
    chooseActiveUrl: `${base}/workspace/${workspaceId}/connections?choose=active`,
    canDecide: isOwner,
    message:
      `The ${plan} plan includes ${summary.accountLimit} social accounts and all ${summary.accountsUsed} are in use, ` +
      'so a new account is refused before the platform sign-in. Reconnecting an account already connected still works.',
    nextStep: isOwner
      ? `Before giving a connect link, tell the user they are at the limit and offer the two ways on: upgrade to ${upgradePlan} ` +
        '(upgradeUrl), or choose which accounts stay active to free a slot (chooseActiveUrl: a paused account keeps its ' +
        'posts and connection but stops publishing). Give a connect link only after they have done one of them.'
      : 'Tell the user the workspace is at its plan\'s account limit and that the workspace owner can upgrade or choose ' +
        'which accounts stay active. Do not give a connect link for a new account until there is room.',
  };
}

/** For `get_connection_urls`: the limit of the workspace's billing owner, as the connect pre-check reads it. */
export async function connectAccountLimit(workspaceId: string, actorId: string): Promise<ConnectAccountLimit | null> {
  const ownerId = await workspaceBillingOwner(workspaceId, actorId);
  return connectAccountLimitFrom(await getPlansSummary(ownerId), { workspaceId, isOwner: ownerId === actorId });
}
