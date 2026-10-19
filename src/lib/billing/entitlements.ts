import plans from './plans.json';
import { normalizeAccountAllowance, type AccountAllowance } from './account-allowance';

/**
 * What a user on the Free/Pro plans may do, in one place.
 *
 * The figures live in `plans.json` so the pricing page, the server and the
 * MCP service read one set of numbers. This module is pure so the browser can
 * share it; the billing model itself is resolved server-side
 * (`billing-model.ts`) and passed in.
 *
 * Only the `plans` billing model is answered here. `legacy` and `usage` users
 * keep the rules they have always had (`plan-limits.ts`, the per-account
 * allowance), so nothing about them changes when this ships.
 */
export const PLANS = plans;

/**
 * Pro is live while the subscription is active, trialing or past due. Past due
 * is Stripe still retrying the card; cutting Pro off on the first failed charge
 * would park someone's accounts over a card that may succeed tomorrow. Stripe
 * cancels the subscription when its retries run out, and that is the downgrade.
 */
const PRO_STATUSES = new Set(['active', 'trialing', 'past_due']);

export type PlanTier = 'free' | 'trial' | 'pro' | 'comped';

export interface PlanEntitlements {
  tier: PlanTier;
  /** The connected-account limit. `null` = unlimited (a comp). */
  accountLimit: AccountAllowance;
  /** Posts scheduled or published per calendar month. `null` = unlimited. */
  postsPerMonth: number | null;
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

/** A paid Pro subscription that Stripe still considers live. */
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
 * Pro limits right now: paid, or inside the trial. Legacy and usage users never
 * carry these fields, so this is safe to ask about anyone.
 */
export function hasProAccess(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): boolean {
  return hasPaidPro(user) || activeTrialEnd(user, nowMs) !== null;
}

/**
 * The limits for a `plans` user.
 *
 * An explicit `accountAllowance: null` is still the comp, exactly as under
 * per-account pricing, so a partner or reviewer account keeps working without
 * a Pro subscription. A numeric allowance is ignored here: under plans the
 * account limit belongs to the tier, and an old per-account override (written
 * when 2 was the default) must not cut a Pro user below 10.
 */
export function resolvePlanEntitlements(
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  createdAtMs?: number | null
): PlanEntitlements {
  if (user && 'accountAllowance' in user && normalizeAccountAllowance(user.accountAllowance) === null) {
    return { tier: 'comped', accountLimit: null, postsPerMonth: null, trialEndsAt: null };
  }
  if (hasPaidPro(user)) {
    return {
      tier: 'pro',
      accountLimit: PLANS.pro.accounts,
      postsPerMonth: PLANS.pro.postsPerMonth,
      trialEndsAt: null,
    };
  }
  const trialEndsAt = activeTrialEnd(user, nowMs, createdAtMs);
  if (trialEndsAt !== null) {
    // The trial has Pro's posts and Pro's 10 accounts. Accounts above 10 are
    // billed per account, which needs a card, so a trial stops at 10.
    return {
      tier: 'trial',
      accountLimit: PLANS.pro.accounts,
      postsPerMonth: PLANS.pro.postsPerMonth,
      trialEndsAt,
    };
  }
  return {
    tier: 'free',
    accountLimit: PLANS.free.accounts,
    postsPerMonth: PLANS.free.postsPerMonth,
    trialEndsAt: null,
  };
}
