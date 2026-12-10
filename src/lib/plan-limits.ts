/**
 * Plan Limits Configuration
 *
 * This file contains the configuration for all plan limits across the application.
 * These limits are used for quota enforcement and usage tracking.
 */

import { pastDueGraceLapsed } from './billing/past-due';

export type PlanType = 'free' | 'pro' | 'usage';

export interface PlanLimits {
  socialAccounts: number | null; // null means unlimited
  postsPerCycle: number | null; // null means unlimited
  workspaces: number | null; // null means unlimited
}

/**
 * Social accounts a user gets before per-account billing starts.
 *
 * Lives in code, not as a Stripe graduated tier, because it is a product lever
 * that will change — promotions, partner deals, grandfathering — and a Stripe
 * tier can only be changed by migrating every subscription onto a new price.
 *
 * The billed quantity is `max(0, billableAccounts - FREE_ACCOUNT_ALLOWANCE)`.
 */
export const FREE_ACCOUNT_ALLOWANCE = 2;

/**
 * The most connected accounts a self-serve account may hold.
 *
 * Deliberately far above any real customer, because it is not a rationing device. It is the
 * point at
 * which an unattended card stops being the right way to buy: 3,000 accounts is
 * $14,990/month, and nobody should reach that through a checkout nobody read.
 * Crossing it stops the connection and sends the user to sales.
 *
 * A ceiling also bounds the blast radius of a compromised or runaway account,
 * which is the other reason it exists at all.
 */
export const SELF_SERVE_ACCOUNT_CEILING = 3000;

export const PLAN_LIMITS: Record<PlanType, PlanLimits> = {
  free: {
    socialAccounts: 2,
    /**
     * Uncapped. Posts are not metered on any plan any more — connected accounts
     * are the only thing counted, which is the whole shape of per-account
     * pricing.
     *
     * This was 20, and it was still enforced. `resolveEntitledPlan` only ever
     * answers `free` or `pro` — `usage` is a billing model, never a stored plan
     * — so the `usage` entry below is unreachable and every per-account user
     * resolved to `free` and inherited this cap. That left users carrying a limit the pricing
     * page does not mention.
     *
     * With every plan null, `getPostQuotaSnapshot` returns early and
     * `commitPost` never refuses. The counting machinery is left in place
     * rather than deleted: it is the enforcement half of a decision that could
     * be taken again, and re-deriving it would be harder than leaving it inert.
     */
    postsPerCycle: null,
    /**
     * Uncapped, like every other plan. A workspace costs nothing to hold — the
     * meter that matters is connected accounts, counted per user rather than
     * per workspace, so a second workspace grants no extra allowance to
     * arbitrage.
     *
     * Capping it did real damage: `/workspace/new` is where a brand-new account
     * is sent to be provisioned, and if the server saw a workspace the client's
     * list had not loaded yet, the first screen of the product was a paywall
     * reading "You've used your workspaces" to someone who had never used one.
     * Nothing enforces a workspace count now, so that state cannot be reached.
     */
    workspaces: null,
  },
  pro: {
    socialAccounts: null, // unlimited
    postsPerCycle: null, // unlimited
    workspaces: null, // unlimited
  },
  /**
   * Per-account pricing. Nothing is metered except connected accounts.
   *
   * `socialAccounts` is deliberately NOT null. It is the FREE ALLOWANCE, and
   * `checkSocialAccountLimit` returns early on a null limit — so making it
   * unlimited here would skip the payment branch entirely and give every
   * account away. Crossing this number opens a checkout instead of refusing;
   * that difference lives in the billing model, not in this number.
   */
  usage: {
    socialAccounts: FREE_ACCOUNT_ALLOWANCE,
    postsPerCycle: null, // unlimited — accounts are the only meter
    workspaces: null, // unlimited — a multi-brand user is exactly who pays
  },
};

/**
 * Plan names from earlier pricing generations, still stored on live user documents.
 * Every one of them was a paid tier, so they map to `pro` rather than being treated
 * as unknown. Enumerating them is what lets the unknown-plan fallback below be `free`
 * without downgrading anyone who is genuinely on a legacy paid subscription.
 */
const LEGACY_PLAN_ALIASES: Record<string, PlanType> = {
  starter: 'pro',
  solo: 'pro',
  grow: 'pro',
  growth: 'pro',
  business: 'pro',
};

/**
 * Normalise any stored plan string to a known PlanType.
 *
 * Returns `free` for anything unrecognised. Entitlement checks must fail closed:
 * granting unlimited usage to an unknown value is strictly worse than granting the
 * free allowance, because the former is invisible until it costs money.
 */
export function normalizePlan(plan: string | null | undefined): PlanType {
  if (!plan) return 'free';
  const key = plan.toLowerCase();
  if (key === 'free' || key === 'pro') return key;
  return LEGACY_PLAN_ALIASES[key] ?? 'free';
}

/**
 * Get plan limits for a specific plan.
 *
 * Accepts arbitrary strings because live documents carry legacy plan names; they are
 * normalised rather than falling through to an unlimited default.
 */
export function getPlanLimits(plan: PlanType | string | null | undefined): PlanLimits {
  return PLAN_LIMITS[normalizePlan(plan)];
}

/**
 * Subscription statuses that entitle a user to their plan's limits.
 *
 * `trialing` is included deliberately: trial users get their chosen plan's limits.
 * `past_due` is entitled only inside its grace (`billing/past-due.ts`), handled in
 * `resolveEntitledPlan`. Everything else (canceled, unpaid, incomplete,
 * incomplete_expired) is not, because the subscription document keeps its `plan`
 * field after cancellation.
 */
const ENTITLED_STATUSES = ['active', 'trialing'] as const;

/**
 * Resolve what a user is actually entitled to, from their stored plan and
 * subscription status together.
 *
 * Pure on purpose: this is the single rule deciding whether someone gets paid limits,
 * so it is worth being testable without a Firestore mock. Both
 * SubscriptionService.getEffectivePlan and quota enforcement resolve through here.
 */
export function resolveEntitledPlan(
  plan: string | null | undefined,
  subscriptionStatus: string | null | undefined,
  /** `subscriptionPastDueSince`: when a `past_due` subscription's grace started. */
  pastDueSince?: unknown,
  nowMs: number = Date.now()
): 'free' | 'pro' {
  if (!subscriptionStatus) return 'free';
  // A failed renewal keeps the plan while Stripe retries, for the grace only.
  // Without a stamp the grace has not been started, so the plan holds: the
  // payment-failure webhook writes it.
  const inGrace =
    subscriptionStatus === 'past_due' && !pastDueGraceLapsed(subscriptionStatus, pastDueSince, nowMs);
  if (!inGrace && !ENTITLED_STATUSES.includes(subscriptionStatus as (typeof ENTITLED_STATUSES)[number])) {
    return 'free';
  }
  // `normalizePlan` can only answer with a stored Stripe plan; `usage` is a
  // billing model and is never stored in the `plan` field.
  return normalizePlan(plan) as 'free' | 'pro';
}
