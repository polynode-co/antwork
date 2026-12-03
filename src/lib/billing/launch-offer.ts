/**
 * The launch offer: a time-limited discount on the first year of any yearly
 * plan, open to everyone who can take it while its window runs. Its schedule
 * lives in the environment, not in the repository: `LAUNCH_OFFER` holds
 *
 *   {"couponId": "<Stripe coupon id>", "percentOff": <1-100>,
 *    "startsAt": "<ISO time>", "endsAt": "<ISO time>"}
 *
 * set on the app service (the worker copies its env). Unset, empty or
 * malformed, there is no launch offer and nothing else changes. The coupon is
 * created in Stripe separately and must exist before `startsAt`.
 *
 * Read on the server only: the browser has no `LAUNCH_OFFER`, so a visitor's
 * pricing page asks `/api/billing/launch-offer` while the window is open.
 */
export interface LaunchOffer {
  couponId: string;
  percentOff: number;
  /** Epoch ms. */
  startsAt: number;
  /** Epoch ms. */
  endsAt: number;
}

let warnedFor: string | null = null;

/** The launch offer `raw` describes (default `process.env.LAUNCH_OFFER`), or `null`. */
export function launchOffer(raw: string | undefined = process.env.LAUNCH_OFFER): LaunchOffer | null {
  if (!raw || !raw.trim()) return null;
  let value: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(raw);
    value = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    // error-reporting: log-only — a malformed setting means no offer; warned once below.
    value = null;
  }
  const couponId = typeof value?.couponId === 'string' ? value.couponId.trim() : '';
  const percentOff = typeof value?.percentOff === 'number' ? value.percentOff : NaN;
  const startsAt = typeof value?.startsAt === 'string' ? Date.parse(value.startsAt) : NaN;
  const endsAt = typeof value?.endsAt === 'string' ? Date.parse(value.endsAt) : NaN;
  if (!couponId || !(percentOff > 0 && percentOff <= 100) || !(startsAt < endsAt)) {
    if (warnedFor !== raw) {
      warnedFor = raw;
      console.warn('[billing] LAUNCH_OFFER is set but not a valid offer; there is no launch offer');
    }
    return null;
  }
  return { couponId, percentOff, startsAt, endsAt };
}

/** When the launch offer ends, while its window is open at `nowMs`; else `null`. */
export function activeLaunchOfferEnd(nowMs: number = Date.now(), offer: LaunchOffer | null = launchOffer()): number | null {
  if (!offer) return null;
  return nowMs >= offer.startsAt && nowMs < offer.endsAt ? offer.endsAt : null;
}
