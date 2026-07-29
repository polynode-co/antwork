import { normalizePlan, getPlanLimits, PLAN_LIMITS } from '@/lib/plan-limits';

// Plan strings observed on live production documents. `starter`, `growth` and
// `business` predate the current two-tier pricing and are the ones that used to be
// handled inconsistently: quota-helpers mapped them to free while getPlanLimits'
// fallback mapped them to pro.
const LEGACY_PAID_PLANS = ['starter', 'solo', 'grow', 'growth', 'business'];

describe('normalizePlan', () => {
  it('passes through the current tiers unchanged', () => {
    expect(normalizePlan('free')).toBe('free');
    expect(normalizePlan('pro')).toBe('pro');
  });

  it('maps every legacy paid plan name to pro', () => {
    for (const plan of LEGACY_PAID_PLANS) {
      expect(normalizePlan(plan)).toBe('pro');
    }
  });

  it('is case insensitive', () => {
    expect(normalizePlan('PRO')).toBe('pro');
    expect(normalizePlan('Business')).toBe('pro');
  });

  it('treats a missing plan as free', () => {
    // Early users predate plan tracking and have no plan field at all.
    expect(normalizePlan(undefined)).toBe('free');
    expect(normalizePlan(null)).toBe('free');
    expect(normalizePlan('')).toBe('free');
  });

  it('fails closed to free for an unrecognised plan', () => {
    // The important one. Entitlement checks must never grant more than the free
    // allowance on input they do not understand, because an over-grant is silent.
    expect(normalizePlan('enterprise')).toBe('free');
    expect(normalizePlan('some-future-tier')).toBe('free');
  });
});

describe('getPlanLimits', () => {
  it('returns the free allowance for free', () => {
    expect(getPlanLimits('free')).toEqual(PLAN_LIMITS.free);
    expect(getPlanLimits('free').socialAccounts).toBe(2);
    expect(getPlanLimits('free').scheduledPosts).toBe(20);
  });

  it('returns unlimited for pro and for legacy paid names', () => {
    expect(getPlanLimits('pro').socialAccounts).toBeNull();
    for (const plan of LEGACY_PAID_PLANS) {
      expect(getPlanLimits(plan)).toEqual(PLAN_LIMITS.pro);
    }
  });

  it('returns the free allowance rather than unlimited for unknown input', () => {
    // Previously `PLAN_LIMITS[plan] || PLAN_LIMITS.pro`, which handed unlimited
    // usage to any value it did not recognise.
    expect(getPlanLimits('nonsense')).toEqual(PLAN_LIMITS.free);
    expect(getPlanLimits(undefined)).toEqual(PLAN_LIMITS.free);
    expect(getPlanLimits(null)).toEqual(PLAN_LIMITS.free);
  });
});
