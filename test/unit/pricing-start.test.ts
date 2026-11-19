import { pricingStartStep } from '@/lib/billing/pricing-start';

const base = { cameFromSignIn: false, newAccount: false, wantsTrial: false, canTrial: false, paying: false, interval: 'month' as string | null };

describe('pricingStartStep', () => {
  it('starts the trial for a sign-up coming back from the link, never checkout (#3098)', () => {
    expect(pricingStartStep({ ...base, cameFromSignIn: true, newAccount: true })).toBe('new_trial');
    expect(pricingStartStep({ ...base, cameFromSignIn: true, newAccount: true, interval: null })).toBe('new_trial');
  });

  it('lets a first-session reader who is already signed in buy their plan', () => {
    expect(pricingStartStep({ ...base, newAccount: true, canTrial: true })).toBe('checkout');
  });

  it('treats a returning account that had to sign in as before', () => {
    expect(pricingStartStep({ ...base, cameFromSignIn: true })).toBe('checkout');
    expect(pricingStartStep({ ...base, cameFromSignIn: true, wantsTrial: true, canTrial: true })).toBe('trial');
  });

  it('sends a trial button with the trial used to checkout', () => {
    expect(pricingStartStep({ ...base, wantsTrial: true })).toBe('checkout');
  });

  it('sends a payer, or a link without a period, to billing', () => {
    expect(pricingStartStep({ ...base, paying: true })).toBe('billing');
    expect(pricingStartStep({ ...base, interval: null })).toBe('billing');
  });
});
