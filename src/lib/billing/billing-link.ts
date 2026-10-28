import { PLANS, isPaidPlan, type PaidPlan, type PlanTier } from './entitlements';

/**
 * Why someone was sent to `/billing`. Each has a line in
 * `plans.upgrade.reason.*`, shown above the cards.
 */
export type UpgradeReason =
  | 'account_limit'
  | 'trial_account_limit'
  | 'builder_account_limit'
  | 'business_account_limit'
  | 'post_limit'
  | 'paused'
  | 'trial'
  | 'analytics'
  /** The all-clients view (`/agency`), an Agency feature. */
  | 'all_clients'
  | 'choose';

const REASONS: readonly UpgradeReason[] = [
  'account_limit',
  'trial_account_limit',
  'builder_account_limit',
  'business_account_limit',
  'post_limit',
  'paused',
  'trial',
  'analytics',
  'all_clients',
  'choose',
];

export function isUpgradeReason(value: unknown): value is UpgradeReason {
  return (REASONS as readonly unknown[]).includes(value);
}

/**
 * The paid plan that answers a reason. Pro's (or the trial's) account limit
 * is answered by Business, and Business's by Agency, the only plan that sells
 * accounts above its included ones; everything else by Pro, the cheaper one,
 * unless more accounts than a plan holds are already connected or paused,
 * then the smallest plan that holds them. A payer is never pointed at the
 * plan they already have.
 */
export function recommendedPlan(reason: UpgradeReason, accountsHeld: number, tier?: PlanTier | null): PaidPlan {
  if (reason === 'all_clients' || reason === 'business_account_limit') return 'agency';
  let plan: PaidPlan =
    accountsHeld > PLANS.business.accounts
      ? 'agency'
      : reason === 'trial_account_limit' ||
          reason === 'builder_account_limit' ||
          accountsHeld > PLANS.builder.accounts
        ? 'business'
        : 'builder';
  if (tier === plan) plan = plan === 'builder' ? 'business' : 'agency';
  return plan;
}

/**
 * The link every plan prompt in the app follows instead of opening a dialog:
 * `/billing`, with the card to highlight and the reason to say. The plan page
 * is where plans are picked and switched; nothing else sells one.
 */
export function billingHref(opts: { plan?: PaidPlan | null; reason?: UpgradeReason | null } = {}): string {
  const params = new URLSearchParams();
  if (opts.plan) params.set('plan', opts.plan);
  if (opts.reason) params.set('reason', opts.reason);
  const query = params.toString();
  return query ? `/billing?${query}` : '/billing';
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
    // `pro` is what the trial emails and the AI's links have always said.
    plan: plan === 'pro' ? 'builder' : isPaidPlan(plan) ? plan : null,
    reason: isUpgradeReason(reason) ? reason : null,
    interval: interval === 'month' || interval === 'year' ? interval : null,
  };
}
