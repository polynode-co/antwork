import {
  PAID_PLANS,
  PLANS,
  billsExtraAccounts,
  isPaidPlan,
  parsePaidPlan,
  publicPlanId,
  type PaidPlan,
  type PlanTier,
} from './entitlements';

/**
 * Why someone was sent to `/billing`. Each has a line in
 * `plans.upgrade.reason.*`, shown above the cards.
 */
export type UpgradeReason =
  | 'account_limit'
  | 'trial_account_limit'
  | 'builder_account_limit'
  | 'business_account_limit'
  | 'scale_account_limit'
  | 'post_limit'
  /** The media library is full (`mediaStorageGb`, across the owner's workspaces). */
  | 'storage_limit'
  | 'paused'
  | 'trial'
  | 'analytics'
  | 'comments'
  /** The all-clients view (`/agency`), an Agency feature. */
  | 'all_clients'
  /** Reasons an AI's refusal sends (`limitReply`), each a paid-plan feature or a Free limit. */
  | 'discovery'
  | 'x_links'
  | 'daily_cap'
  | 'workspaces'
  | 'recurring'
  | 'schedule_ahead'
  | 'webhooks'
  | 'routines'
  | 'choose';

const REASONS: readonly UpgradeReason[] = [
  'account_limit',
  'trial_account_limit',
  'builder_account_limit',
  'business_account_limit',
  'scale_account_limit',
  'post_limit',
  'storage_limit',
  'paused',
  'trial',
  'analytics',
  'comments',
  'all_clients',
  'discovery',
  'x_links',
  'daily_cap',
  'workspaces',
  'recurring',
  'schedule_ahead',
  'webhooks',
  'routines',
  'choose',
];

export function isUpgradeReason(value: unknown): value is UpgradeReason {
  return (REASONS as readonly unknown[]).includes(value);
}

/**
 * The plan whose limit each `<plan>_account_limit` reason is about. Reaching
 * it is answered by the next plan up.
 */
const LIMIT_REASON_PLAN: Partial<Record<UpgradeReason, PaidPlan>> = {
  trial_account_limit: 'builder',
  builder_account_limit: 'builder',
  business_account_limit: 'business',
  scale_account_limit: 'scale',
};

/** The paid plan above `plan`, or `plan` itself when it is the largest. */
function nextPlanUp(plan: PaidPlan): PaidPlan {
  const index = PAID_PLANS.indexOf(plan);
  return PAID_PLANS[Math.min(index + 1, PAID_PLANS.length - 1)];
}

/**
 * The smallest paid plan whose included accounts hold `accounts`. Agency,
 * the only plan that sells accounts above its included ones, holds any count.
 */
export function smallestPlanHolding(accounts: number): PaidPlan {
  return PAID_PLANS.find((plan) => billsExtraAccounts(plan) || accounts <= PLANS[plan].accounts) ?? 'agency';
}

/**
 * The plan to pitch a trial user whose trial is ending: the trial's own plan
 * while it holds every connected account, else the smallest plan that does.
 * `fitsTrialPlan: false` means paying for the trial's plan would still pause
 * the least-used accounts above its limit (`enforcePlanAccountLimit`).
 */
export function trialPlanFit(accounts: number, trialPlan: PaidPlan): { plan: PaidPlan; fitsTrialPlan: boolean } {
  const holding = smallestPlanHolding(accounts);
  const fitsTrialPlan = PAID_PLANS.indexOf(holding) <= PAID_PLANS.indexOf(trialPlan);
  return { plan: fitsTrialPlan ? trialPlan : holding, fitsTrialPlan };
}

/**
 * The plan whose storage a full media library has reached: the paid plan, or
 * during a trial the trial's plan. `null` on Free (and when unknown), where
 * Pro answers it.
 */
function storagePlanOf(tier: PlanTier | null | undefined, trialPlan: PaidPlan | null | undefined): PaidPlan | null {
  if (tier === 'trial') return trialPlan ?? (PLANS.trialPlan as PaidPlan);
  return isPaidPlan(tier) ? tier : null;
}

/**
 * The paid plan that answers a reason. A plan's account limit (the trial's
 * is Pro's) is answered by the next plan up: Pro by Business, Business by
 * Scale, Scale by Agency. So is a full media library: the next plan up from
 * the one the owner is on (the trial's plan during a trial), Pro from Free.
 * The all-clients view is Agency's. Everything else by Pro, the cheapest,
 * unless more accounts than a plan holds are already connected or paused,
 * then the smallest plan that holds them. A payer is never pointed at the
 * plan they already have.
 */
export function recommendedPlan(
  reason: UpgradeReason,
  accountsHeld: number,
  tier?: PlanTier | null,
  trialPlan?: PaidPlan | null
): PaidPlan {
  if (reason === 'all_clients') return 'agency';
  const storagePlan = reason === 'storage_limit' ? storagePlanOf(tier, trialPlan) : null;
  const limited = storagePlan ?? LIMIT_REASON_PLAN[reason];
  const floor = limited ? nextPlanUp(limited) : 'builder';
  const holding = smallestPlanHolding(accountsHeld);
  let plan = PAID_PLANS.indexOf(holding) > PAID_PLANS.indexOf(floor) ? holding : floor;
  if (tier === plan) plan = nextPlanUp(plan);
  return plan;
}

/**
 * A reason as the link spells it: Pro's own limit reads `pro_account_limit`,
 * so the internal plan id never shows in an address bar.
 */
const PUBLIC_REASON: Partial<Record<UpgradeReason, string>> = { builder_account_limit: 'pro_account_limit' };

function parseReason(value: string | null): UpgradeReason | null {
  if (value === 'pro_account_limit') return 'builder_account_limit';
  return isUpgradeReason(value) ? value : null;
}

/**
 * The link every plan prompt in the app follows instead of opening a dialog:
 * the Plan & billing section of Settings, with the plan to highlight and the
 * reason to say. The plan section is where plans are picked and switched;
 * nothing else sells one. Plans go in the link by their public id (`pro`,
 * not `builder`).
 *
 * With a `workspaceId` the link opens that workspace's Settings on the
 * section (`/workspace/<id>/settings?section=billing`); without one it is
 * `/billing`, the stable entry that redirects there for the person's current
 * (or default) workspace, carrying the query along.
 */
export function billingHref(
  opts: { plan?: PaidPlan | null; reason?: UpgradeReason | null; workspaceId?: string | null } = {}
): string {
  const params = new URLSearchParams();
  if (opts.workspaceId) params.set('section', 'billing');
  if (opts.plan) params.set('plan', publicPlanId(opts.plan));
  if (opts.reason) params.set('reason', PUBLIC_REASON[opts.reason] ?? opts.reason);
  const query = params.toString();
  const path = opts.workspaceId ? `/workspace/${encodeURIComponent(opts.workspaceId)}/settings` : '/billing';
  return query ? `${path}?${query}` : path;
}

/** What `/billing` focuses on arrival, read from its query; unknown values are dropped. */
export interface BillingFocus {
  plan: PaidPlan | null;
  reason: UpgradeReason | null;
  interval: 'month' | 'year' | null;
}

export function readBillingFocus(params: { get(name: string): string | null }): BillingFocus {
  const plan = params.get('plan');
  const reason = params.get('reason');
  const interval = params.get('interval');
  return {
    // `pro` is Pro's public id; `builder` from older links still works.
    plan: parsePaidPlan(plan),
    reason: parseReason(reason),
    interval: interval === 'month' || interval === 'year' ? interval : null,
  };
}

/**
 * The plan `/billing` offers first, with what it unlocks and one-click
 * checkout (#2642): the link's plan, else the plan that answers its reason.
 * `null` with neither, for a comp (nothing to buy), and for the plan they
 * already pay for.
 */
export function unlockPlanFor(
  focus: Pick<BillingFocus, 'plan' | 'reason'>,
  account: { tier: PlanTier; comped: boolean; paid: PaidPlan | null; trialPlan: PaidPlan | null; accountsHeld: number }
): PaidPlan | null {
  if (account.comped || account.tier === 'comped') return null;
  const plan =
    focus.plan ?? (focus.reason ? recommendedPlan(focus.reason, account.accountsHeld, account.tier, account.trialPlan) : null);
  return plan && plan !== account.paid ? plan : null;
}

/**
 * Why a connect at the account limit is refused, as the plan page reads it.
 * A trial's limit is its plan's: a Pro trial has its own line, an Agency trial
 * (no card, so no billed extras) says to keep the plan. Shared by Connections
 * and `get_connection_urls` (`connect-account-limit.ts`), so both name the same plan.
 */
export function accountLimitReason(tier: PlanTier | null | undefined, trialPlan?: PaidPlan | null): UpgradeReason {
  const limitPlan = tier === 'trial' ? (trialPlan ?? 'builder') : tier;
  if (tier === 'trial' && limitPlan === 'builder') return 'trial_account_limit';
  if (tier === 'trial' && limitPlan === 'agency') return 'trial';
  if (limitPlan === 'builder') return 'builder_account_limit';
  if (limitPlan === 'business') return 'business_account_limit';
  if (limitPlan === 'scale') return 'scale_account_limit';
  return 'account_limit';
}
