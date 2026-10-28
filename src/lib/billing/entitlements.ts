import plans from './plans.json';
import { normalizeAccountAllowance, type AccountAllowance } from './account-allowance';

/**
 * What a user on the Free / Pro / Business / Scale / Agency plans may do, in one place.
 *
 * The figures live in `plans.json` so the pricing page, the server and the
 * MCP service read one set of numbers. This module is pure so the browser can
 * share it; the billing model itself is resolved server-side
 * (`billing-model.ts`) and passed in.
 *
 * Only the `plans` billing model is answered here. `legacy` and `usage` users
 * keep the rules they have always had (`plan-limits.ts`, the per-account
 * allowance), so nothing about them changes when this ships.
 *
 * The stored field names still say `pro` (`proSubscriptionId`, `proStatus`,
 * `proTrialEndsAt`): they mean "the paid plan", whichever one `proPlan` names.
 */
export const PLANS = plans;

/** The four paid plans, smallest first. */
export type PaidPlan = 'builder' | 'business' | 'scale' | 'agency';

export const PAID_PLANS: readonly PaidPlan[] = ['builder', 'business', 'scale', 'agency'];

export function isPaidPlan(value: unknown): value is PaidPlan {
  return (PAID_PLANS as readonly unknown[]).includes(value);
}

/**
 * The paid plans that bill accounts above their included ones
 * (`extraAccountMonthlyUsd`). Only Agency: Business stopped selling extras on
 * 2026-10-28 (Iker), and Scale never sold them, so above each plan's accounts
 * the next plan up holds more (Pro 5 → Business 10 → Scale 30 → Agency 100).
 */
export type ExtraAccountPlan = 'agency';

/**
 * Whether `plan` bills extra accounts rather than pausing them: any plan
 * with an extra-account price in `plans.json`.
 */
export function billsExtraAccounts(plan: unknown): plan is ExtraAccountPlan {
  return isPaidPlan(plan) && 'extraAccountMonthlyUsd' in PLANS[plan];
}

/** The Agency features, one flag each in every plan's `features` in `plans.json`. */
export type PlanFeature = keyof typeof plans.free.features;

export const PLAN_FEATURES: readonly PlanFeature[] = [
  'approvals',
  'clientLinks',
  'roles',
  'reports',
  'allClients',
];

/**
 * A paid plan is live while the subscription is active, trialing or past due.
 * Past due is Stripe still retrying the card; cutting the plan off on the
 * first failed charge would pause someone's accounts over a card that may
 * succeed tomorrow. Stripe cancels the subscription when its retries run out,
 * and that is the downgrade.
 */
const PRO_STATUSES = new Set(['active', 'trialing', 'past_due']);

export type PlanTier = 'free' | 'trial' | PaidPlan | 'comped';

export interface PlanEntitlements {
  tier: PlanTier;
  /** The connected-account limit. `null` = unlimited (a comp). */
  accountLimit: AccountAllowance;
  /** Posts scheduled or published per calendar month. `null` = unlimited. */
  postsPerMonth: number | null;
  /** The analytics page and the MCP analytics tools. */
  analytics: boolean;
  /** Workspaces the user may own. `null` = unlimited. */
  workspaceLimit: number | null;
  /** Whether the user's workspaces may have teammates (invites). */
  teammates: boolean;
  /** The Agency features (approvals, client links, roles, reports, all clients). */
  features: Record<PlanFeature, boolean>;
  /** When the no-card trial ends (ms), or `null` outside it. */
  trialEndsAt: number | null;
}

function millis(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const ms = (value as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** A paid subscription (any paid plan) that Stripe still considers live. */
export function hasPaidPro(user: Record<string, unknown> | undefined): boolean {
  if (!user) return false;
  return (
    typeof user.proSubscriptionId === 'string' &&
    user.proSubscriptionId !== '' &&
    typeof user.proStatus === 'string' &&
    PRO_STATUSES.has(user.proStatus)
  );
}

/**
 * When the trial ends: the stored `proTrialEndsAt`, or, before it has been
 * stamped, 14 days after the document was born. Only a caller that knows the
 * user is on `plans` may pass `createdAtMs`; the fallback would hand a trial to
 * anyone else born in the last fortnight.
 */
export function trialEnd(
  user: Record<string, unknown> | undefined,
  createdAtMs?: number | null
): number | null {
  const stored = millis(user?.proTrialEndsAt);
  if (stored !== null) return stored;
  return typeof createdAtMs === 'number' ? createdAtMs + PLANS.trialDays * 86_400_000 : null;
}

/**
 * When the founding offer (`foundingOfferEndsAt`) ends, if it has not passed
 * yet. Only users moved by `scripts/migrate-to-plans.js --founding-offer` have one.
 */
export function activeFoundingOfferEnd(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): number | null {
  const end = millis(user?.foundingOfferEndsAt);
  return end !== null && end > nowMs ? end : null;
}

/** The trial's end, if it has not passed yet. */
export function activeTrialEnd(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  createdAtMs?: number | null
): number | null {
  const end = trialEnd(user, createdAtMs);
  return end !== null && end > nowMs ? end : null;
}

/**
 * Paid limits right now (the higher daily caps): a paid plan, or inside the
 * trial. Legacy and usage users never carry these fields, so this is safe to
 * ask about anyone.
 */
export function hasProAccess(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): boolean {
  return hasPaidPro(user) || activeTrialEnd(user, nowMs) !== null;
}

/**
 * Which paid plan a live subscription is on. `proPlan` is written with the
 * subscription by the webhook; a live subscription without it (written before
 * Pro existed) reads as Business, the only paid plan there was, so a payer
 * is never cut to Pro's 5 accounts by a missing field.
 */
export function paidPlanOf(user: Record<string, unknown> | undefined): PaidPlan | null {
  if (!hasPaidPro(user)) return null;
  return isPaidPlan(user?.proPlan) ? user.proPlan : 'business';
}

function planLimits(plan: 'free' | PaidPlan) {
  const p = PLANS[plan];
  return {
    accountLimit: p.accounts,
    postsPerMonth: p.postsPerMonth,
    analytics: p.analytics,
    workspaceLimit: p.workspaces,
    teammates: p.teammates,
    features: { ...p.features },
  };
}

const ALL_FEATURES = Object.fromEntries(PLAN_FEATURES.map((f) => [f, true])) as Record<
  PlanFeature,
  boolean
>;

/**
 * The limits for a `plans` user.
 *
 * An explicit `accountAllowance: null` is still the comp, exactly as under
 * per-account pricing, so a partner or reviewer account keeps working without
 * a subscription. A numeric allowance is ignored here: under plans the account
 * limit belongs to the tier, and an old per-account override must not cut a
 * paying user below their plan.
 */
export function resolvePlanEntitlements(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  createdAtMs?: number | null
): PlanEntitlements {
  if (user && 'accountAllowance' in user && normalizeAccountAllowance(user.accountAllowance) === null) {
    return {
      tier: 'comped',
      accountLimit: null,
      postsPerMonth: null,
      analytics: true,
      workspaceLimit: null,
      teammates: true,
      features: { ...ALL_FEATURES },
      trialEndsAt: null,
    };
  }
  const paid = paidPlanOf(user);
  if (paid) return { tier: paid, ...planLimits(paid), trialEndsAt: null };
  const trialEndsAt = activeTrialEnd(user, nowMs, createdAtMs);
  if (trialEndsAt !== null) {
    // The trial is the trial plan's limits (Pro). It never bills extra
    // accounts, which need a card, so it stops at that plan's account limit.
    return { tier: 'trial', ...planLimits(PLANS.trialPlan as PaidPlan), trialEndsAt };
  }
  return { tier: 'free', ...planLimits('free'), trialEndsAt: null };
}

/** Whether these entitlements include an Agency feature. */
export function planHasFeature(entitlements: PlanEntitlements, feature: PlanFeature): boolean {
  return entitlements.features[feature] === true;
}

