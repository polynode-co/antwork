import {
  normalizePlan,
  getPlanLimits,
  resolveEntitledPlan,
  PLAN_LIMITS,
} from '@/lib/plan-limits';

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
    expect(getPlanLimits('free').postsPerCycle).toBeNull();
  });

  it('meters posts on no plan at all', () => {
    // The free plan carried a 20-per-cycle cap that was still enforced, and
    // `resolveEntitledPlan` only ever answers `free` or `pro` — `usage` is a
    // billing model, never a stored plan — so the unreachable `usage` entry
    // meant every per-account user resolved to `free` and inherited it: a
    // limit the pricing page does not mention.
    //
    // Asserted across every plan rather than on `free` alone: the bug was a
    // gap between plans, so checking one of them would not have caught it.
    for (const [name, limits] of Object.entries(PLAN_LIMITS)) {
      expect([name, limits.postsPerCycle]).toEqual([name, null]);
    }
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

describe('resolveEntitledPlan', () => {
  it('keeps paid limits for a live subscription on a legacy plan name', () => {
    // Regression guard for an internal test account, which is plan `solo` /
    // status `active` and must keep unlimited usage so the tool stays testable.
    // Before this change it got unlimited only because `solo` was unrecognised and
    // the old fallback happened to be pro. Now it is an explicit alias, and this
    // test is what stops a future refactor from silently downgrading it.
    expect(resolveEntitledPlan('solo', 'active')).toBe('pro');
    expect(getPlanLimits(resolveEntitledPlan('solo', 'active')).socialAccounts).toBeNull();
    expect(getPlanLimits(resolveEntitledPlan('solo', 'active')).postsPerCycle).toBeNull();

    // The founder account, same shape on a different legacy name.
    expect(resolveEntitledPlan('grow', 'active')).toBe('pro');
  });

  it('entitles trial users to their chosen plan', () => {
    expect(resolveEntitledPlan('pro', 'trialing')).toBe('pro');
    expect(resolveEntitledPlan('business', 'trialing')).toBe('pro');
  });

  it('drops to free once the subscription is no longer live', () => {
    // Accounts that cancelled during trial: the plan field
    // survives cancellation, so status is the only thing that distinguishes them
    // from a paying customer.
    for (const status of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired']) {
      expect(resolveEntitledPlan('business', status)).toBe('free');
      expect(resolveEntitledPlan('pro', status)).toBe('free');
    }
    // A failed renewal holds the plan for its grace only (`past-due-grace.test.ts`).
    const longAgo = new Date(Date.now() - 30 * 86_400_000);
    expect(resolveEntitledPlan('business', 'past_due', longAgo)).toBe('free');
    expect(resolveEntitledPlan('pro', 'past_due', longAgo)).toBe('free');
  });

  it('treats a missing status as unentitled', () => {
    expect(resolveEntitledPlan('pro', undefined)).toBe('free');
    expect(resolveEntitledPlan('pro', null)).toBe('free');
    expect(resolveEntitledPlan('pro', '')).toBe('free');
  });

  it('never grants paid limits for an unknown plan, even when active', () => {
    expect(resolveEntitledPlan('enterprise', 'active')).toBe('free');
  });
});
