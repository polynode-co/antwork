import { splitTimeLeft } from '@/components/pricing/offer-countdown';
import { blackFridayBannerEnd } from '@/lib/billing/black-friday-visibility';
import { PLANS } from '@/lib/billing/entitlements';

describe('splitTimeLeft', () => {
  it('splits to the second', () => {
    const ms = ((3 * 24 + 11) * 3600 + 38 * 60 + 12) * 1000 + 999;
    expect(splitTimeLeft(ms)).toEqual({ days: 3, hours: 11, minutes: 38, seconds: 12 });
  });
  it('counts the last seconds', () => {
    expect(splitTimeLeft(59_000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 59 });
    expect(splitTimeLeft(1000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
  });
  it('is null once ended, or with no end', () => {
    expect(splitTimeLeft(999)).toBeNull();
    expect(splitTimeLeft(0)).toBeNull();
    expect(splitTimeLeft(-5000)).toBeNull();
    expect(splitTimeLeft(null)).toBeNull();
    expect(splitTimeLeft(Number.NaN)).toBeNull();
  });
});

describe('blackFridayBannerEnd', () => {
  const start = Date.parse(PLANS.blackFridayOffer.startsAt);
  const end = Date.parse(PLANS.blackFridayOffer.endsAt);
  const inside = start + 60_000;

  it('shows nothing before the window opens or after it closes', () => {
    expect(blackFridayBannerEnd(start - 1, null)).toBeNull();
    expect(blackFridayBannerEnd(end, null)).toBeNull();
    expect(blackFridayBannerEnd(end + 86_400_000, null)).toBeNull();
  });

  it('counts down to the offer end for a visitor inside the window', () => {
    expect(blackFridayBannerEnd(inside, null)).toBe(new Date(end).toISOString());
  });

  it('shows it to a signed-in reader who can take a yearly offer', () => {
    expect(blackFridayBannerEnd(inside, { yearlyOffer: { kind: 'black_friday' } })).toBe(new Date(end).toISOString());
  });

  it('hides it from a payer or a comp (no yearly offer in their summary)', () => {
    expect(blackFridayBannerEnd(inside, { yearlyOffer: null })).toBeNull();
    expect(blackFridayBannerEnd(inside, {})).toBeNull();
  });
});
