import plans from './plans.json';

/**
 * The holiday sale: 50% off the first year of any yearly plan, for everyone
 * who is not paying, from `startsAt` to 31 December 23:59 Madrid time
 * (`holidayOffer` in plans.json). Monthly plans keep their price; the
 * trial-end first month off (`trial-end-offer.ts`) is untouched and is
 * offered beside it, never on top of it (a checkout takes one coupon).
 * Same Stripe coupon as the founding offer (`founding-50-first-year`, a
 * percentage off, `duration: once`, so on a yearly price it is the first year).
 *
 * `HOLIDAY_OFFER` on the app service overrides the schedule without a deploy:
 * `{"enabled": false}` switches it off, `{"endsAt": "<ISO time>"}` moves the
 * end, and `couponId` / `percentOff` / `startsAt` can change too. Malformed,
 * there is no sale (warned once), the safe side.
 *
 * Read on the server only: the browser has no `HOLIDAY_OFFER`, so a visitor's
 * pricing page asks `/api/billing/launch-offer`, and a signed-in reader gets
 * it in their plans summary (`yearlyOffer.kind === 'holiday'`).
 */
export interface HolidayOffer {
  couponId: string;
  percentOff: number;
  /** Epoch ms. */
  startsAt: number;
  /** Epoch ms. */
  endsAt: number;
}

/** What `pro_checkout_started`, `pro_subscribed` and the offer events say (`offer`) when the sale's coupon went on. */
export const HOLIDAY_OFFER_KIND = 'holiday_yearly';

type RawOffer = { enabled?: unknown; couponId?: unknown; percentOff?: unknown; startsAt?: unknown; endsAt?: unknown };

/** The schedule in plans.json, the default every environment ships with. */
export const DEFAULT_HOLIDAY_OFFER: RawOffer = plans.holidayOffer;

let warnedFor: string | null = null;

function warnOnce(raw: string): void {
  if (warnedFor === raw) return;
  warnedFor = raw;
  console.warn('[billing] HOLIDAY_OFFER is set but not a valid offer; there is no holiday sale');
}

/**
 * The sale `raw` (default `process.env.HOLIDAY_OFFER`) leaves on top of
 * `base` (plans.json), or `null` when it is off or either is malformed.
 */
export function holidayOffer(
  raw: string | undefined = process.env.HOLIDAY_OFFER,
  base: RawOffer = DEFAULT_HOLIDAY_OFFER
): HolidayOffer | null {
  let override: RawOffer = {};
  if (raw && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        warnOnce(raw);
        return null;
      }
      override = parsed as RawOffer;
    } catch {
      // error-reporting: log-only — a malformed setting means no sale; warned once.
      warnOnce(raw);
      return null;
    }
  }
  const merged = { ...base, ...override };
  if (merged.enabled !== undefined && typeof merged.enabled !== 'boolean') {
    if (raw) warnOnce(raw);
    return null;
  }
  if (merged.enabled === false) return null;
  const couponId = typeof merged.couponId === 'string' ? merged.couponId.trim() : '';
  const percentOff = typeof merged.percentOff === 'number' ? merged.percentOff : NaN;
  const startsAt = typeof merged.startsAt === 'string' ? Date.parse(merged.startsAt) : NaN;
  const endsAt = typeof merged.endsAt === 'string' ? Date.parse(merged.endsAt) : NaN;
  if (!couponId || !(percentOff > 0 && percentOff < 100) || !(startsAt < endsAt)) {
    if (raw) warnOnce(raw);
    return null;
  }
  return { couponId, percentOff, startsAt, endsAt };
}

/** When the sale ends, while it is open at `nowMs`; else `null`. */
export function activeHolidayOfferEnd(nowMs: number = Date.now(), offer: HolidayOffer | null = holidayOffer()): number | null {
  if (!offer) return null;
  return nowMs >= offer.startsAt && nowMs < offer.endsAt ? offer.endsAt : null;
}

/** The open sale as a page shows it (percentage and ISO end), or `null`: what the public layout renders the top bar from. */
export function holidaySaleNow(nowMs: number = Date.now()): { percentOff: number; endsAt: string } | null {
  const offer = holidayOffer();
  const end = activeHolidayOfferEnd(nowMs, offer);
  return offer && end !== null ? { percentOff: offer.percentOff, endsAt: new Date(end).toISOString() } : null;
}
