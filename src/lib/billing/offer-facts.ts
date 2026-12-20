import { PAID_PLAN_NAMES, PLANS, publicPlanId, type PaidPlan } from './entitlements';

/**
 * The yearly offer a reader can take right now, worded for an AI to pass on:
 * the founding offer, Black Friday, the holiday sale or the launch window, whichever
 * `billingContext` grants (so whoever sees a banner gets it here, and a payer
 * or a comp gets nothing). `checkoutUrl` opens a yearly checkout for `plan`
 * (`/pricing?start=<plan>&interval=year`, `ProCheckoutStarter`); the coupon is
 * applied on the server by `activeYearlyOffer`, never by the link.
 *
 * No server imports, and none from `billing-context` (which imports this), so
 * `limit-reply` and `billing-context` can both use it.
 */
export interface OfferFacts {
  kind: 'founding' | 'black_friday' | 'holiday' | 'launch';
  percentOff: number;
  /** ISO time the offer ends. */
  endsAt: string;
  /** The public plan id the numbers are for (`pro`, `business`, ...). */
  plan: string;
  planName: string;
  /** The plan's normal yearly price, from plans.json. */
  yearlyPriceUsd: number;
  /** What the first year costs with the offer. */
  firstYearPriceUsd: number;
  checkoutUrl: string;
}

export function buildOfferFacts(
  offer: { kind: OfferFacts['kind']; percentOff: number; endsAt: string },
  plan: PaidPlan = 'builder',
  ref = 'mcp_offer'
): OfferFacts {
  const yearly = PLANS[plan].yearlyUsd;
  const base = (process.env.APP_URL ?? 'https://antwork.io').replace(/\/$/, '');
  return {
    kind: offer.kind,
    percentOff: offer.percentOff,
    endsAt: offer.endsAt,
    plan: publicPlanId(plan),
    planName: PAID_PLAN_NAMES[plan],
    yearlyPriceUsd: yearly,
    firstYearPriceUsd: Math.round(yearly * (100 - offer.percentOff)) / 100,
    checkoutUrl: `${base}/pricing?start=${publicPlanId(plan)}&interval=year&ref=${encodeURIComponent(ref)}`,
  };
}

const OFFER_NAME: Record<OfferFacts['kind'], string> = {
  founding: 'Your founding offer',
  black_friday: 'Black Friday',
  holiday: 'Holiday sale',
  launch: 'Launch offer',
};

const usd = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/**
 * One sentence an AI can add to a plan-limit answer: "Your founding offer: Pro
 * is $90 for your first year (instead of $180) if you start it by November 30,
 * here: <link>."
 */
export function offerLine(offer: OfferFacts): string {
  return (
    `${OFFER_NAME[offer.kind]}: ${offer.planName} is ${usd(offer.firstYearPriceUsd)} for your first year ` +
    `(instead of ${usd(offer.yearlyPriceUsd)}) if you start it by ${dayLabel(offer.endsAt)}, here: ${offer.checkoutUrl}.`
  );
}
