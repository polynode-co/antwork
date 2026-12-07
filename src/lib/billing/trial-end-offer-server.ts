import { getPostHogServerClient } from '@/lib/posthog-server-client';
import {
  TRIAL_END_MONTHLY_OFFER_FLAG,
  trialEndMonthlyOfferFor,
  trialEndOfferFlagOn,
  type TrialEndMonthlyOffer,
} from './trial-end-offer';

/** How long a flag answer may take before the offer is left out. */
const FLAG_TIMEOUT_MS = 2_000;

/**
 * Whether the `trial-end-monthly-offer` flag is on for this person, asked of
 * PostHog from the server. Off when PostHog is not configured, slow or
 * failing: the offer is an addition, so not knowing means no offer.
 */
export async function trialEndOfferFlag(userId: string): Promise<boolean> {
  const posthog = getPostHogServerClient();
  if (!posthog) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      posthog.getFeatureFlag(TRIAL_END_MONTHLY_OFFER_FLAG, userId),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), FLAG_TIMEOUT_MS);
      }),
    ]);
    return trialEndOfferFlagOn(value);
  } catch (error) {
    // error-reporting: log-only — no flag answer means no offer, the page and the checkout carry on at list price.
    console.warn('[billing] trial-end offer flag unavailable:', error);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * The trial-end monthly offer this person gets (`trialEndMonthlyOfferFor`),
 * with the flag asked last so only someone inside a window costs a request.
 */
export async function resolveTrialEndMonthlyOffer(
  userId: string,
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now(),
  opts: { upcoming?: boolean } = {}
): Promise<TrialEndMonthlyOffer | null> {
  const offer = trialEndMonthlyOfferFor(user, nowMs, opts);
  if (!offer) return null;
  return (await trialEndOfferFlag(userId)) ? offer : null;
}
