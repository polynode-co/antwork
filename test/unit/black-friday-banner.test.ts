import { splitTimeLeft } from '@/components/pricing/offer-countdown';
import { blackFridayBannerEnd, offerFigures, promoOffer } from '@/lib/billing/black-friday-visibility';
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

describe('promoOffer', () => {
  const start = Date.parse(PLANS.blackFridayOffer.startsAt);
  const end = Date.parse(PLANS.blackFridayOffer.endsAt);
  const inside = start + 60_000;
  const endIso = new Date(end).toISOString();

  it('shows Black Friday to a visitor', () => {
    expect(promoOffer(inside, null)).toEqual({ kind: 'black_friday', endsAt: endIso });
  });

  it('shows Black Friday to a reader whose offer is Black Friday', () => {
    expect(promoOffer(inside, { yearlyOffer: { kind: 'black_friday', endsAt: endIso } })?.kind).toBe('black_friday');
  });

  it('shows a founding-offer holder their founding offer, counting down to its own end', () => {
    const own = new Date(end - 3_600_000).toISOString();
    expect(promoOffer(inside, { yearlyOffer: { kind: 'founding', endsAt: own } })).toEqual({ kind: 'founding', endsAt: own });
  });

  it('shows a founding-offer holder their offer before the window opens, to its own end', () => {
    expect(promoOffer(start - 86_400_000, { yearlyOffer: { kind: 'founding', endsAt: endIso } }, true)).toEqual({
      kind: 'founding',
      endsAt: endIso,
    });
  });

  it('shows nothing to a founding-offer holder once their own offer has ended', () => {
    expect(promoOffer(end + 1, { yearlyOffer: { kind: 'founding', endsAt: endIso } }, true)).toBeNull();
  });

  it('before the window, hides it from everyone else', () => {
    const before = start - 86_400_000;
    expect(promoOffer(before, null)).toBeNull();
    expect(promoOffer(before, { yearlyOffer: { kind: 'black_friday', endsAt: endIso } }, true)).toBeNull();
    expect(promoOffer(before, { yearlyOffer: null }, true)).toBeNull();
  });

  it('shows nothing to a payer or a comp', () => {
    expect(promoOffer(inside, { yearlyOffer: null })).toBeNull();
  });

  it('hides it from a signed-in reader until their plans summary has loaded', () => {
    expect(promoOffer(inside, null, true)).toBeNull();
  });

  it('hides it from a signed-in payer once their summary loads', () => {
    expect(promoOffer(inside, { yearlyOffer: null }, true)).toBeNull();
    expect(promoOffer(inside, {}, true)).toBeNull();
  });

  it('shows a signed-in reader their offer once the summary has one', () => {
    expect(promoOffer(inside, { yearlyOffer: { kind: 'black_friday', endsAt: endIso } }, true)?.kind).toBe('black_friday');
    expect(promoOffer(inside, { yearlyOffer: { kind: 'founding', endsAt: endIso } }, true)?.kind).toBe('founding');
  });

  it('shows a visitor (not signed in) Black Friday straight away', () => {
    expect(promoOffer(inside, null, false)).toEqual({ kind: 'black_friday', endsAt: endIso });
  });
});

describe('offerFigures', () => {
  it('says the offer in money from plans.json, Pro by default', () => {
    const percent = PLANS.blackFridayOffer.percentOff;
    const yearly = PLANS.builder.yearlyUsd;
    expect(offerFigures(percent, 'en')).toEqual({
      first: '$' + String((yearly * (100 - percent)) / 100),
      yearly: '$' + String(yearly),
    });
  });

  it('works for any paid plan', () => {
    const yearly = PLANS.business.yearlyUsd;
    expect(offerFigures(50, 'en', 'business')).toEqual({ first: '$' + String(yearly / 2), yearly: '$' + String(yearly) });
  });

  it('writes the sign after the amount in Spanish, as the es messages do (#3263)', () => {
    const yearly = PLANS.builder.yearlyUsd;
    expect(offerFigures(50, 'es').yearly).toBe(`${yearly} $`);
  });
});
