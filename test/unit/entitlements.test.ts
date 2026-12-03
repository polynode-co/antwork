import {
  activeFoundingOfferEnd,
  activeBlackFridayOfferEnd,
  canTakeBlackFridayOffer,
  activeYearlyOffer,
  billsExtraAccounts,
  compPlanOf,
  hasProAccess,
  isComped,
  isPaidPlan,
  PAID_PLANS,
  PLAN_FEATURES,
  PLANS,
  planHasFeature,
  resolvePlanEntitlements,
  trialStatus,
} from '@/lib/billing/entitlements'
import { activeLaunchOfferEnd, launchOffer } from '@/lib/billing/launch-offer'
import { capTierFromUser } from '@/lib/posts/daily-cap-limits'

/**
 * The Free / Pro / Business plans: who gets which limits.
 *
 * Fails closed like the rest of billing: anything unreadable is Free, never a
 * paid plan, because a wrong Free is a support message and a wrong paid plan
 * is product given away without anyone noticing. The one exception is a live
 * subscription missing `proPlan`, which reads as Business (see `paidPlanOf`).
 */

const NOW = Date.parse('2026-11-01T12:00:00Z')
const DAY = 86_400_000
const NO_FEATURES = { approvals: false, clientLinks: false, roles: false, reports: false, allClients: false }
const ALL_FEATURES = { approvals: true, clientLinks: true, roles: true, reports: true, allClients: true }

describe('plan figures', () => {
  it('are the ones the pricing review settled on', () => {
    expect(PLANS.free).toEqual({
      accounts: 2,
      postsPerMonth: 10,
      analytics: false,
      comments: false,
      discovery: false,
      webhooks: false,
      recurring: false,
      scheduleAheadDays: 30,
      routines: null, // unlimited on Free since 2026-11-10
      workspaces: 1,
      teammates: false,
      mediaStorageGb: 1,
      x: { fairUsePostsPerMonth: null, linkPostsPerMonth: 0 },
      features: NO_FEATURES,
    })
    expect(PLANS.builder).toEqual({
      accounts: 5,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaces: null,
      teammates: true,
      mediaStorageGb: 10,
      x: { fairUsePostsPerMonth: 150, linkPostsPerMonth: 5 },
      monthlyUsd: 19,
      yearlyUsd: 180,
      // EUR alongside USD (#3411).
      monthlyEur: 19,
      yearlyEur: 180,
      features: NO_FEATURES,
    })
    expect(PLANS.business).toEqual({
      accounts: 10,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaces: null,
      teammates: true,
      mediaStorageGb: 25,
      x: { fairUsePostsPerMonth: 250, linkPostsPerMonth: 10 },
      monthlyUsd: 29,
      yearlyUsd: 276,
      monthlyEur: 29,
      yearlyEur: 276,
      features: NO_FEATURES,
    })
    expect(PLANS.scale).toEqual({
      accounts: 30,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaces: null,
      teammates: true,
      mediaStorageGb: 50,
      x: { fairUsePostsPerMonth: 400, linkPostsPerMonth: 15 },
      monthlyUsd: 39,
      yearlyUsd: 372,
      monthlyEur: 39,
      yearlyEur: 372,
      features: NO_FEATURES,
    })
    expect(PLANS.agency).toEqual({
      accounts: 100,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaces: null,
      teammates: true,
      mediaStorageGb: 100,
      x: { fairUsePostsPerMonth: 1000, linkPostsPerMonth: 30 },
      monthlyUsd: 89,
      yearlyUsd: 852,
      extraAccountMonthlyUsd: 1,
      extraAccountYearlyUsd: 10,
      monthlyEur: 89,
      yearlyEur: 852,
      extraAccountMonthlyEur: 1,
      extraAccountYearlyEur: 10,
      features: ALL_FEATURES,
    })
    // A sign-up's trial is a week of Pro (Iker, 2026-10-29); the users moved
    // onto the plans at launch keep 30 days, their notice period.
    expect(PLANS.trialDays).toBe(7)
    expect(PLANS.trialPlan).toBe('builder')
    expect(PLANS.migrationTrialDays).toBe(30)
  })

  it('lists every feature flag on every plan', () => {
    for (const plan of ['free', ...PAID_PLANS] as const) {
      expect(Object.keys(PLANS[plan].features).sort()).toEqual([...PLAN_FEATURES].sort())
    }
  })
})

describe('the paid plans', () => {
  it('are Pro, Business, Scale and Agency, smallest first', () => {
    expect(PAID_PLANS).toEqual(['builder', 'business', 'scale', 'agency'])
    for (const plan of PAID_PLANS) expect(isPaidPlan(plan)).toBe(true)
    for (const other of ['free', 'trial', 'comped', 'pro', 'enterprise', undefined, null]) {
      expect(isPaidPlan(other)).toBe(false)
    }
  })

  it('bill extra accounts on every plan with an extra-account price, and only those', () => {
    // Business stopped selling extras on 2026-10-28 and Scale never sold
    // them: above 10 it is Scale, above 30 Agency.
    expect(PAID_PLANS.filter(billsExtraAccounts)).toEqual(['agency'])
    expect(billsExtraAccounts('business')).toBe(false)
    expect(billsExtraAccounts('scale')).toBe(false)
    expect(billsExtraAccounts('free')).toBe(false)
    expect(billsExtraAccounts('trial')).toBe(false)
  })
})

describe('resolvePlanEntitlements', () => {
  it('gives Free to a user with nothing on their document', () => {
    expect(resolvePlanEntitlements({}, NOW)).toEqual({
      tier: 'free',
      comped: false,
      accountLimit: 2,
      postsPerMonth: 10,
      analytics: false,
      comments: false,
      discovery: false,
      webhooks: false,
      recurring: false,
      scheduleAheadDays: 30,
      routines: null,
      workspaceLimit: 1,
      teammates: false,
      mediaStorageGb: 1,
      x: { fairUsePostsPerMonth: null, linkPostsPerMonth: 0 },
      features: NO_FEATURES,
      trialEndsAt: null,
      trialPlan: null,
    })
    expect(resolvePlanEntitlements(undefined, NOW).tier).toBe('free')
  })

  it("gives Pro's limits inside the trial", () => {
    const end = NOW + 3 * DAY
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(end) }, NOW)).toEqual({
      tier: 'trial',
      comped: false,
      accountLimit: 5,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaceLimit: null,
      teammates: true,
      mediaStorageGb: 10,
      x: { fairUsePostsPerMonth: 150, linkPostsPerMonth: 5 },
      features: NO_FEATURES,
      trialEndsAt: end,
      trialPlan: 'builder',
    })
  })

  it('drops to Free the moment the trial ends', () => {
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(NOW) }, NOW).tier).toBe('free')
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(NOW - DAY) }, NOW).tier).toBe(
      'free'
    )
  })

  it('reads a Firestore Timestamp as well as a Date', () => {
    const timestamp = { toMillis: () => NOW + DAY }
    expect(resolvePlanEntitlements({ proTrialEndsAt: timestamp }, NOW).tier).toBe('trial')
  })

  it('gives the paid plan to a live subscription, including while Stripe retries a card', () => {
    for (const proStatus of ['active', 'trialing', 'past_due']) {
      expect(
        resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus, proPlan: 'builder' }, NOW)
      ).toEqual({
        tier: 'builder',
        comped: false,
        accountLimit: 5,
        postsPerMonth: null,
        analytics: true,
        comments: true,
        discovery: true,
        webhooks: true,
        recurring: true,
      scheduleAheadDays: null,
      routines: null,
        workspaceLimit: null,
        teammates: true,
        mediaStorageGb: 10,
        x: { fairUsePostsPerMonth: 150, linkPostsPerMonth: 5 },
        features: NO_FEATURES,
        trialEndsAt: null,
        trialPlan: null,
      })
      expect(
        resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus, proPlan: 'business' }, NOW)
          .accountLimit
      ).toBe(10)
    }
  })

  it('gives Scale its 30 accounts with no Agency feature', () => {
    expect(
      resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale' }, NOW)
    ).toEqual({
      tier: 'scale',
      comped: false,
      accountLimit: 30,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaceLimit: null,
      teammates: true,
      mediaStorageGb: 50,
      x: { fairUsePostsPerMonth: 400, linkPostsPerMonth: 15 },
      features: NO_FEATURES,
      trialEndsAt: null,
      trialPlan: null,
    })
  })

  it('gives Agency its 100 accounts and every Agency feature', () => {
    const agency = resolvePlanEntitlements(
      { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency' },
      NOW
    )
    expect(agency).toEqual({
      tier: 'agency',
      comped: false,
      accountLimit: 100,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaceLimit: null,
      teammates: true,
      mediaStorageGb: 100,
      x: { fairUsePostsPerMonth: 1000, linkPostsPerMonth: 30 },
      features: ALL_FEATURES,
      trialEndsAt: null,
      trialPlan: null,
    })
    for (const feature of PLAN_FEATURES) expect(planHasFeature(agency, feature)).toBe(true)
  })

  it('keeps the Agency features to Agency', () => {
    const users = [
      {},
      { proTrialEndsAt: new Date(NOW + DAY) },
      { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' },
      { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' },
      { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale' },
      // An Agency subscription that has ended is Free.
      { proSubscriptionId: 'sub_1', proStatus: 'canceled', proPlan: 'agency' },
    ]
    for (const user of users) {
      const entitlements = resolvePlanEntitlements(user, NOW)
      for (const feature of PLAN_FEATURES) expect(planHasFeature(entitlements, feature)).toBe(false)
    }
  })

  it('reads a live subscription without proPlan as Business, never cutting a payer', () => {
    expect(
      resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus: 'active' }, NOW).tier
    ).toBe('business')
    expect(
      resolvePlanEntitlements(
        { proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'enterprise' },
        NOW
      ).tier
    ).toBe('business')
  })

  it('a paid plan wins over a trial still running', () => {
    expect(
      resolvePlanEntitlements(
        {
          proSubscriptionId: 'sub_1',
          proStatus: 'active',
          proPlan: 'business',
          proTrialEndsAt: new Date(NOW + DAY),
        },
        NOW
      ).tier
    ).toBe('business')
  })

  it('does not give Pro to a subscription that has ended or never started', () => {
    for (const proStatus of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', '']) {
      expect(
        resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus }, NOW).tier
      ).toBe('free')
    }
    // A status with no subscription id is not Pro either.
    expect(resolvePlanEntitlements({ proStatus: 'active' }, NOW).tier).toBe('free')
  })

  it('keeps an explicit null allowance as the comp', () => {
    expect(resolvePlanEntitlements({ accountAllowance: null }, NOW)).toEqual({
      tier: 'comped',
      comped: true,
      accountLimit: null,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaceLimit: null,
      teammates: true,
      mediaStorageGb: null,
      x: { fairUsePostsPerMonth: null, linkPostsPerMonth: null },
      features: ALL_FEATURES,
      trialEndsAt: null,
      trialPlan: null,
    })
  })

  it('ignores a numeric per-account allowance, which belongs to the old pricing', () => {
    expect(
      resolvePlanEntitlements(
        { accountAllowance: 2, proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'business' },
        NOW
      ).accountLimit
    ).toBe(10)
  })
})

describe('paid plans and the daily caps', () => {
  it('puts paid and trial users on the paid caps', () => {
    expect(capTierFromUser({ proSubscriptionId: 'sub_1', proStatus: 'active' })).toBe('paid')
    expect(capTierFromUser({ proTrialEndsAt: new Date(Date.now() + DAY) })).toBe('paid')
  })

  it('leaves an ended trial and a cancelled plan on the free caps', () => {
    expect(capTierFromUser({ proTrialEndsAt: new Date(Date.now() - DAY) })).toBe('free')
    expect(capTierFromUser({ proSubscriptionId: 'sub_1', proStatus: 'canceled' })).toBe('free')
  })

  it('changes nothing for a per-account user', () => {
    expect(hasProAccess({ accountSubscriptionId: 'sub_acc' }, NOW)).toBe(false)
    expect(capTierFromUser({ accountSubscriptionId: 'sub_acc' })).toBe('paid')
    expect(capTierFromUser({})).toBe('free')
  })
})

describe('the founding offer', () => {
  it('is half off, once, so the first year of a yearly plan', () => {
    expect(PLANS.foundingOffer).toEqual({ couponId: 'founding-50-first-year', percentOff: 50 })
  })

  it('runs until foundingOfferEndsAt and not a moment after', () => {
    const end = NOW + 3 * DAY
    expect(activeFoundingOfferEnd({ foundingOfferEndsAt: new Date(end) }, NOW)).toBe(end)
    expect(activeFoundingOfferEnd({ foundingOfferEndsAt: new Date(end) }, end)).toBeNull()
  })

  it('belongs to nobody who was not given one', () => {
    expect(activeFoundingOfferEnd({}, NOW)).toBeNull()
    expect(activeFoundingOfferEnd(undefined, NOW)).toBeNull()
  })
})

describe('the launch offer (LAUNCH_OFFER)', () => {
  // Invented values: the real schedule is server configuration.
  const START = Date.parse('2031-04-02T09:00:00Z')
  const END = START + 3 * DAY
  const CONFIG = JSON.stringify({
    couponId: 'test-launch-coupon',
    percentOff: 35,
    startsAt: new Date(START).toISOString(),
    endsAt: new Date(END).toISOString(),
  })
  afterEach(() => {
    delete process.env.LAUNCH_OFFER
  })

  it('is off without the setting: nobody gets it', () => {
    expect(launchOffer()).toBeNull()
    expect(activeLaunchOfferEnd(START + DAY)).toBeNull()
    expect(activeYearlyOffer({}, START + DAY)).toBeNull()
  })

  it.each([
    ['empty', ''],
    ['not JSON', '{nope'],
    ['an array', '[]'],
    ['no coupon', JSON.stringify({ percentOff: 35, startsAt: '2031-04-02T09:00:00Z', endsAt: '2031-04-05T09:00:00Z' })],
    ['a percentage out of range', JSON.stringify({ couponId: 'c', percentOff: 0, startsAt: '2031-04-02T09:00:00Z', endsAt: '2031-04-05T09:00:00Z' })],
    ['an end before its start', JSON.stringify({ couponId: 'c', percentOff: 35, startsAt: '2031-04-05T09:00:00Z', endsAt: '2031-04-02T09:00:00Z' })],
    ['an unreadable date', JSON.stringify({ couponId: 'c', percentOff: 35, startsAt: 'soon', endsAt: '2031-04-05T09:00:00Z' })],
  ])('is off, without throwing, when the setting is %s', (_label, raw) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    process.env.LAUNCH_OFFER = raw
    expect(launchOffer()).toBeNull()
    expect(activeYearlyOffer({}, START + DAY)).toBeNull()
    warn.mockRestore()
  })

  it('runs from startsAt until endsAt and not a moment after', () => {
    process.env.LAUNCH_OFFER = CONFIG
    expect(activeLaunchOfferEnd(START - 1)).toBeNull()
    expect(activeLaunchOfferEnd(START)).toBe(END)
    expect(activeLaunchOfferEnd(END - 1)).toBe(END)
    expect(activeLaunchOfferEnd(END)).toBeNull()
  })

  it('is open to anyone, and a founding offer still running comes first', () => {
    process.env.LAUNCH_OFFER = CONFIG
    const at = START + DAY
    expect(activeYearlyOffer({}, at)).toEqual({
      kind: 'launch',
      couponId: 'test-launch-coupon',
      percentOff: 35,
      endsAt: END,
    })
    const founding = activeYearlyOffer({ foundingOfferEndsAt: new Date(at + DAY) }, at)
    expect(founding?.kind).toBe('founding')
    expect(founding?.couponId).toBe(PLANS.foundingOffer.couponId)
  })
})

describe('the Black Friday offer (PLANS.blackFridayOffer, 23 to 30 November)', () => {
  const START = Date.parse(PLANS.blackFridayOffer.startsAt)
  const END = Date.parse(PLANS.blackFridayOffer.endsAt)
  const enabled = PLANS.blackFridayOffer.enabled
  afterEach(() => {
    PLANS.blackFridayOffer.enabled = enabled
  })

  it('runs from 23 November 00:00 UTC and ends with the founding offer', () => {
    expect(enabled).toBe(true)
    expect(PLANS.blackFridayOffer.startsAt).toBe('2026-11-23T00:00:00Z')
    expect(PLANS.blackFridayOffer.endsAt).toBe('2026-11-30T23:59:59Z')
    expect(PLANS.blackFridayOffer.couponId).toBe(PLANS.foundingOffer.couponId)
    expect(activeBlackFridayOfferEnd(START - 1)).toBeNull()
    expect(activeBlackFridayOfferEnd(START)).toBe(END)
    expect(activeBlackFridayOfferEnd(END - 1)).toBe(END)
    expect(activeBlackFridayOfferEnd(END)).toBeNull()
  })

  it('switched off, nobody gets it', () => {
    PLANS.blackFridayOffer.enabled = false
    expect(activeBlackFridayOfferEnd(START + DAY)).toBeNull()
    expect(activeYearlyOffer({}, START + DAY)).toBeNull()
  })

  it('is open to Free, trials and visitors inside the window, and to nobody outside it', () => {
    const at = START + DAY
    const expected = { kind: 'black_friday', couponId: PLANS.blackFridayOffer.couponId, percentOff: 50, endsAt: END }
    expect(activeYearlyOffer({}, at)).toEqual(expected)
    expect(activeYearlyOffer({ proTrialEndsAt: new Date(at + 3 * DAY) }, at)).toEqual(expected)
    expect(activeYearlyOffer(undefined, at)).toEqual(expected)
    expect(activeYearlyOffer({}, START - 1)).toBeNull()
    expect(activeYearlyOffer({}, END)).toBeNull()
  })

  it('is not open to a payer or a comped account', () => {
    const at = START + DAY
    const payer = { proStatus: 'active', proPlan: 'builder', proInterval: 'month', proSubscriptionId: 'sub_1' }
    expect(canTakeBlackFridayOffer(payer)).toBe(false)
    expect(activeYearlyOffer(payer, at)).toBeNull()
    expect(canTakeBlackFridayOffer({ compPlan: 'business' })).toBe(false)
    expect(activeYearlyOffer({ compPlan: 'business' }, at)).toBeNull()
    expect(canTakeBlackFridayOffer({})).toBe(true)
  })

  it('a founding offer still running comes first', () => {
    const at = START + DAY
    expect(activeYearlyOffer({ foundingOfferEndsAt: new Date(END) }, at)?.kind).toBe('founding')
  })
})

describe('a comp at a plan (compPlan)', () => {
  it("gives that plan's limits and features, unbilled, with no trial", () => {
    expect(resolvePlanEntitlements({ compPlan: 'scale' }, NOW)).toEqual({
      tier: 'scale',
      comped: true,
      accountLimit: PLANS.scale.accounts,
      postsPerMonth: null,
      analytics: true,
      comments: true,
      discovery: true,
      webhooks: true,
      recurring: true,
      scheduleAheadDays: null,
      routines: null,
      workspaceLimit: null,
      teammates: true,
      mediaStorageGb: PLANS.scale.mediaStorageGb,
      x: { fairUsePostsPerMonth: 400, linkPostsPerMonth: 15 },
      features: NO_FEATURES,
      trialEndsAt: null,
      trialPlan: null,
    })
    expect(resolvePlanEntitlements({ compPlan: 'agency' }, NOW).features).toEqual(ALL_FEATURES)
  })

  it('wins over a running trial, the unlimited comp and a live subscription', () => {
    const trial = { compPlan: 'scale', proTrialEndsAt: new Date(NOW + 10 * DAY) }
    expect(resolvePlanEntitlements(trial, NOW)).toMatchObject({ tier: 'scale', comped: true, trialEndsAt: null })
    expect(resolvePlanEntitlements({ compPlan: 'scale', accountAllowance: null }, NOW).accountLimit).toBe(30)
    expect(
      resolvePlanEntitlements(
        { compPlan: 'scale', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' },
        NOW
      )
    ).toMatchObject({ tier: 'scale', comped: true })
  })

  it('ignores anything that is not a paid plan', () => {
    for (const value of ['free', 'trial', 'comped', 'pro', '', null, 3]) {
      expect(compPlanOf({ compPlan: value })).toBeNull()
      expect(resolvePlanEntitlements({ compPlan: value }, NOW).comped).toBe(false)
    }
  })

  it('has no trial to end, and the paid daily caps', () => {
    const user = { compPlan: 'scale', proTrialEndsAt: new Date(NOW + DAY) }
    expect(isComped(user)).toBe(true)
    expect(trialStatus(user, NOW)).toBe('none')
    expect(hasProAccess({ compPlan: 'scale' }, NOW)).toBe(true)
    expect(capTierFromUser({ compPlan: 'scale' })).toBe('paid')
  })

  it('marks every other tier as not comped', () => {
    expect(resolvePlanEntitlements({}, NOW).comped).toBe(false)
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(NOW + DAY) }, NOW).comped).toBe(false)
    expect(
      resolvePlanEntitlements({ proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'scale' }, NOW).comped
    ).toBe(false)
    expect(isComped({ accountAllowance: null })).toBe(true)
    expect(isComped({ accountAllowance: 2 })).toBe(false)
    expect(isComped(undefined)).toBe(false)
  })
})
