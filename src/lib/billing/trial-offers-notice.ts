import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { PAID_PLAN_NAMES, publicPlanId } from './entitlements';
import { OFFER_PLACEMENT_PARAM, type LinkPlacement } from './offer-placement';
import { reviewOfferFor, type ReviewOffer } from './review-bonus-server';
import {
  TRIAL_END_MONTHLY_OFFER_KIND,
  TRIAL_END_YEARLY_OFFER_KIND,
  trialEndOfferPrices,
  trialEndYearlyOfferPrices,
  trialOfferPlan,
  type TrialEndMonthlyOffer,
  type TrialEndYearlyOffer,
} from './trial-end-offer';
import { resolveTrialEndOffers } from './trial-end-offer-server';

/**
 * The trial-end offers an AI or API caller relays, beside the trial notice
 * (`trial-notice.ts`): the first month off and the first year off
 * (`trial-end-offer.ts`), each with its checkout link, and the review bonus (`review-bonus.ts`) with the
 * testimonial page that grants it. Someone who works only from Claude or
 * ChatGPT never sees the banner or the card, so this is where they hear of
 * them. Each offer only while this person can take it; nothing otherwise.
 *
 * Every link carries `?placement=` (`offer-placement.ts`), so the click
 * records where it came from. The first result that carries an offer records
 * its `*_offer_shown` once per account and placement (`offerShownAt` on the
 * user), not on every call.
 */
export interface TrialOffers {
  /** The first month of a monthly plan at `percentOff` off, until `endsAt`. */
  firstMonthOff?: {
    percentOff: number;
    /** The plan quoted (`pro`, `business`). */
    plan: string;
    planName: string;
    /** The first month with the offer, and the plan's monthly list price, in USD. */
    priceUsd: number;
    fullPriceUsd: number;
    endsAt: string;
    /** Opens Stripe Checkout for the monthly plan; the discount is applied there. */
    checkoutUrl: string;
  };
  /** The first year of a yearly plan at `percentOff` off, until `endsAt`: the other choice beside `firstMonthOff`. */
  firstYearOff?: {
    percentOff: number;
    plan: string;
    planName: string;
    /** The first year with the offer, and the plan's yearly list price, in USD. */
    priceUsd: number;
    fullPriceUsd: number;
    endsAt: string;
    /** Opens Stripe Checkout for the yearly plan; the discount is applied there. */
    checkoutUrl: string;
  };
  /** `days` more trial days for an honest review, good or bad, once per account. */
  reviewBonus?: {
    days: number;
    /** The testimonial page; sending it adds the days at once. */
    testimonialUrl: string;
  };
  /** One sentence for the user, with the links, to say once. */
  advice: string;
}

const appBase = () => (process.env.APP_URL ?? 'https://antwork.io').replace(/\/$/, '');

const usd = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/** "Monday, December 14 at 09:57 UTC": the deadline to the minute, as the emails print it. */
function deadlineLabel(ms: number): string {
  const d = new Date(ms);
  const day = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return `${day} at ${time} UTC`;
}

/**
 * The offers as a tool result carries them, from what the resolvers found:
 * `null` when there is neither. Pure, so the wording is tested without Firestore.
 */
export function buildTrialOffers(
  user: Record<string, unknown> | undefined,
  monthly: TrialEndMonthlyOffer | null,
  review: ReviewOffer | null,
  placement: LinkPlacement,
  nowMs: number,
  yearly: TrialEndYearlyOffer | null = null
): TrialOffers | null {
  if (!monthly && !yearly && !review) return null;
  const base = appBase();
  const out: Omit<TrialOffers, 'advice'> = {};
  const sentences: string[] = [];
  const plan = trialOfferPlan(user);
  const checkoutUrlFor = (interval: 'month' | 'year') =>
    `${base}/pricing?start=${publicPlanId(plan)}&interval=${interval}` +
    `&ref=${placement}_trial_offer&${OFFER_PLACEMENT_PARAM}=${placement}`;
  if (yearly) {
    const { priceUsd, fullUsd } = trialEndYearlyOfferPrices(yearly.percentOff, plan);
    out.firstYearOff = {
      percentOff: yearly.percentOff,
      plan: publicPlanId(plan),
      planName: PAID_PLAN_NAMES[plan],
      priceUsd,
      fullPriceUsd: fullUsd,
      endsAt: new Date(yearly.endsAt).toISOString(),
      checkoutUrl: checkoutUrlFor('year'),
    };
  }
  const year = out.firstYearOff;
  /** "50% off your first year, $90 instead of $180". */
  const yearTerms = year
    ? `${year.percentOff}% off your first year, ${usd(year.priceUsd)} instead of ${usd(year.fullPriceUsd)}`
    : null;
  if (monthly) {
    const { priceUsd, fullUsd } = trialEndOfferPrices(monthly.percentOff, plan);
    const checkoutUrl = checkoutUrlFor('month');
    out.firstMonthOff = {
      percentOff: monthly.percentOff,
      plan: publicPlanId(plan),
      planName: PAID_PLAN_NAMES[plan],
      priceUsd,
      fullPriceUsd: fullUsd,
      endsAt: new Date(monthly.endsAt).toISOString(),
      checkoutUrl,
    };
    const lead = nowMs < monthly.trialEndsAt ? 'Upgrade before your trial ends' : 'Still time';
    sentences.push(
      `${lead}: ${monthly.percentOff}% off your first month of ${PAID_PLAN_NAMES[plan]}, ${usd(priceUsd)} instead of ${usd(fullUsd)}, ` +
        `until ${deadlineLabel(monthly.endsAt)}, applied at checkout with no code: ${checkoutUrl}` +
        (year ? `; or yearly, ${yearTerms}: ${year.checkoutUrl}` : '')
    );
  } else if (yearly && year) {
    const lead = nowMs < yearly.trialEndsAt ? 'Upgrade before your trial ends' : 'Still time';
    sentences.push(
      `${lead}: ${PAID_PLAN_NAMES[plan]} yearly, ${yearTerms}, ` +
        `until ${deadlineLabel(yearly.endsAt)}, applied at checkout with no code: ${year.checkoutUrl}`
    );
  }
  if (review) {
    const testimonialUrl = `${base}/testimonial?from=review-bonus&${OFFER_PLACEMENT_PARAM}=${placement}`;
    out.reviewBonus = { days: review.days, testimonialUrl };
    sentences.push(
      `Get ${review.days} more trial days by writing a short, honest testimonial of Antwork, good or bad ` +
        `(the days do not depend on what you write): ${testimonialUrl}`
    );
  }
  return { ...out, advice: sentences.map((s) => `${s}.`).join(' ') };
}

/** The user-document map that records the first time each offer rode in a result, by `<offer>_<placement>`. */
export const OFFER_SHOWN_FIELD = 'offerShownAt';

const shownKey = (offer: 'trial' | 'review', placement: LinkPlacement) => `${offer}_${placement}`;

function alreadyShown(user: Record<string, unknown> | undefined, key: string): boolean {
  const map = user?.[OFFER_SHOWN_FIELD];
  return Boolean(map && typeof map === 'object' && (map as Record<string, unknown>)[key]);
}

/** Set the latch for `key` unless another call already did: true when this call set it. */
async function claimShown(userId: string, key: string, nowMs: number): Promise<boolean> {
  const db = getAdminDb();
  const ref = db.collection('users').doc(userId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (alreadyShown(snap.data(), key)) return false;
    tx.update(ref, { [`${OFFER_SHOWN_FIELD}.${key}`]: new Date(nowMs) });
    return true;
  });
}

/** `trial_offer_shown` / `review_offer_shown` the first time each offer reaches this placement. */
async function recordShown(
  userId: string,
  user: Record<string, unknown> | undefined,
  offers: TrialOffers,
  placement: LinkPlacement,
  nowMs: number
): Promise<void> {
  const trialKey = shownKey('trial', placement);
  const reviewKey = shownKey('review', placement);
  const first = offers.firstMonthOff;
  const year = offers.firstYearOff;
  const deadline = first?.endsAt ?? year?.endsAt;
  const review = offers.reviewBonus;
  await Promise.all([
    deadline && !alreadyShown(user, trialKey)
      ? claimShown(userId, trialKey, nowMs).then((claimed) =>
          claimed
            ? captureServer(userId, EVENTS.TRIAL_OFFER_SHOWN, {
                placement,
                // The options the result carried.
                offers: [...(first ? [TRIAL_END_MONTHLY_OFFER_KIND] : []), ...(year ? [TRIAL_END_YEARLY_OFFER_KIND] : [])],
                ...(first ? { percent_off: first.percentOff } : {}),
                ...(year ? { yearly_percent_off: year.percentOff } : {}),
                hours_to_deadline: Math.max(0, Math.round((Date.parse(deadline) - nowMs) / 3_600_000)),
              })
            : undefined
        )
      : null,
    review && !alreadyShown(user, reviewKey)
      ? claimShown(userId, reviewKey, nowMs).then((claimed) =>
          claimed ? captureServer(userId, EVENTS.REVIEW_OFFER_SHOWN, { placement, days: review.days }) : undefined
        )
      : null,
  ]);
}

/**
 * The open offers for `userId` now, or `null`. Reads posts and the coupon only
 * when the user document says a window is open (the resolvers' own rule).
 */
export async function trialOffersFor(
  userId: string,
  user: Record<string, unknown> | undefined,
  nowMs: number,
  placement: LinkPlacement
): Promise<TrialOffers | null> {
  let monthly: TrialEndMonthlyOffer | null;
  let yearly: TrialEndYearlyOffer | null;
  let review: ReviewOffer | null;
  try {
    let offers: { monthly: TrialEndMonthlyOffer | null; yearly: TrialEndYearlyOffer | null };
    [offers, review] = await Promise.all([resolveTrialEndOffers(user, nowMs), reviewOfferFor(userId, user, nowMs)]);
    ({ monthly, yearly } = offers);
  } catch (error) {
    // error-reporting: log-only — advisory, as the notice it rides on; the emails and the app still offer them.
    console.warn('[trial-offers] offers unavailable:', error instanceof Error ? error.message : error);
    return null;
  }
  const offers = buildTrialOffers(user, monthly, review, placement, nowMs, yearly);
  if (!offers) return null;
  try {
    await recordShown(userId, user, offers, placement, nowMs);
  } catch (error) {
    // error-reporting: log-only — the event is analytics; the offers still go out.
    console.warn('[trial-offers] could not record the offer as shown:', error instanceof Error ? error.message : error);
  }
  return offers;
}
