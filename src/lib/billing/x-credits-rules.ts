import { PLANS, resolvePlanEntitlements, xLinksAllowed } from './entitlements';

/**
 * The pure half of X credits (#2877): which kinds exist, the at-cost packs,
 * who may buy them and what an owner holds. No Firestore or Stripe here, so
 * the allowance (`x-allowance.ts`) and the copy can read it anywhere; the
 * checkout and the webhook credit live in `x-credits.ts`.
 */
export type XCreditKind = 'post' | 'link';

export const X_CREDIT_KINDS: readonly XCreditKind[] = ['post', 'link'];

/** Most packs in one checkout. */
export const MAX_PACKS = 10;

/** The user field holding each kind of credit. */
export const X_CREDIT_FIELD: Record<XCreditKind, 'xPostCredits' | 'xLinkCredits'> = {
  post: 'xPostCredits',
  link: 'xLinkCredits',
};

export function isXCreditKind(value: unknown): value is XCreditKind {
  return value === 'post' || value === 'link';
}

export interface XCreditPack {
  kind: XCreditKind;
  /** Credits in one pack. */
  credits: number;
  /** One pack's price, Stripe's fee included. */
  usd: number;
  /** What X bills Antwork for one credit's post. */
  costUsd: number;
}

export function xCreditPack(kind: XCreditKind): XCreditPack {
  const p = PLANS.xCredits[kind];
  return { kind, credits: p.pack, usd: p.usd, costUsd: p.costUsd };
}

/**
 * The at-cost price of `credits` credits of `kind`: X's cost plus Stripe's
 * fee, rounded up to the cent. `plans.json` holds the approved figures; this
 * is the rule they were worked out with, and the test that keeps them honest.
 */
export function atCostUsd(kind: XCreditKind, credits: number): number {
  const { rate, fixedUsd } = PLANS.xCredits.stripeFee;
  const raw = (credits * PLANS.xCredits[kind].costUsd + fixedUsd) / (1 - rate);
  return Math.ceil(Math.round(raw * 10_000) / 100) / 100;
}

/**
 * Credits are on sale wherever Stripe is: the price is inline, so there is no
 * per-environment price to wait for. Callers ask this rather than assume it,
 * so switching sales off is one line.
 */
export function xCreditsOnSale(): boolean {
  return true;
}

export class XCreditsUnavailableError extends Error {
  constructor(readonly reason: 'not_configured' | 'plan_has_no_links' | 'plan_has_no_ceiling') {
    super(`X credits unavailable: ${reason}`);
    this.name = 'XCreditsUnavailableError';
  }
}

/**
 * Whether this owner may buy `kind` credits: link credits on a plan that
 * allows X links (Free has none, `x_link_requires_paid`; a lifetime plan
 * includes none and posts every one with a credit); post credits on a
 * plan with an X post ceiling to go past (Free is bounded by its post quota
 * instead, and a comp has no ceiling).
 */
export function canBuyXCredits(
  kind: XCreditKind,
  user: Record<string, unknown> | undefined,
  createdAtMs: number | null
): boolean {
  if (!xCreditsOnSale()) return false;
  const x = resolvePlanEntitlements(user, Date.now(), createdAtMs).x;
  return kind === 'link' ? xLinksAllowed(x) : x.fairUsePostsPerMonth !== null;
}

/** Prepaid credits on the owner, each kind (never negative). */
export function xCreditsOf(user: Record<string, unknown> | undefined): Record<XCreditKind, number> {
  return {
    post: Math.max(0, Number(user?.xPostCredits) || 0),
    link: Math.max(0, Number(user?.xLinkCredits) || 0),
  };
}
