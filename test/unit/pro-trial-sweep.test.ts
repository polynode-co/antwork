/**
 * The daily trial sweep: one notice `ENDING_NOTICE_DAYS` before the end, one
 * move to Free once it has passed (a week after sign-up), nothing for a user
 * who paid, nothing twice. Both events name the plan tried and the trial's
 * length, which the emails quote.
 */

const DAY = 86_400_000
const HOUR = 3_600_000
const NOW = Date.parse('2026-11-10T09:00:00Z')

let users: Array<{ id: string; data: Record<string, unknown>; createdMs?: number }>
let events: Array<{ id: string; event: string; props: Record<string, unknown> }>
const enforced: string[] = []
let accounts = 5
let scheduledAfterEnd = 12
let scheduledOnPausing = 0
const scheduledCalls: Array<{ id: string; after: number }> = []

const ts = (ms: number) => ({ toMillis: () => ms })

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }) } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const query = {
        where: () => query,
        limit: () => query,
        count: () => ({ get: async () => ({ data: () => ({ count: scheduledAfterEnd }) }) }),
        get: async () => ({
          docs: users.map((u) => ({
            id: u.id,
            createTime: u.createdMs === undefined ? undefined : { toMillis: () => u.createdMs },
            data: () => u.data,
            ref: { update: async (f: Record<string, unknown>) => Object.assign(u.data, f) },
          })),
        }),
      }
      return query
    },
  }),
}))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (id: string, event: string, props: Record<string, unknown>) => {
    events.push({ id, event, props })
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
/**
 * The trial-end coupons as Stripe would answer them (invented values): the
 * first month off and the first year off; `null` is no coupon, so no offer.
 */
let offerCoupon: { couponId: string; percentOff: number } | null = null
let yearlyCoupon: { couponId: string; percentOff: number } | null = null
jest.mock('@/lib/billing/trial-end-offer-server', () => {
  const { trialEndMonthlyOfferFor, trialEndYearlyOfferFor } = jest.requireActual('@/lib/billing/trial-end-offer')
  const { activeYearlyOffer } = jest.requireActual('@/lib/billing/entitlements')
  return {
    resolveTrialEndMonthlyOffer: async (user: Record<string, unknown>, nowMs: number) =>
      trialEndMonthlyOfferFor(user, nowMs, offerCoupon),
    yearlyOfferNow: async (user: Record<string, unknown>, nowMs: number) => {
      const own = activeYearlyOffer(user, nowMs)
      if (own) return own
      const y = trialEndYearlyOfferFor(user, nowMs, yearlyCoupon)
      return y ? { kind: 'trial_end', couponId: y.couponId, percentOff: y.percentOff, endsAt: y.endsAt } : null
    },
  }
})
let postsInTrial = 14
const trialWindows: Array<{ start: number; end: number }> = []
jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: async () => accounts,
  getPostQuotaSnapshot: async () => ({
    used: 23,
    cycle: { start: new Date('2026-11-01T00:00:00Z'), end: new Date('2026-12-01T00:00:00Z') },
  }),
  countCommittedPosts: async (_id: string, cycle: { start: Date; end: Date }) => {
    trialWindows.push({ start: cycle.start.getTime(), end: cycle.end.getTime() })
    return postsInTrial
  },
}))
jest.mock('@/lib/billing/pro-subscription', () => ({
  enforcePlanAccountLimit: async (id: string) => {
    enforced.push(id)
    return { paused: 2, restored: 0 }
  },
  scheduledPostsOnPausingAccounts: async (id: string, after: number) => {
    scheduledCalls.push({ id, after })
    return scheduledOnPausing
  },
  accountIdsPausedOnFree: async () => ['acc-3'],
  freeAccountSplitFacts: async () => split,
}))
/** What `freeAccountSplitFacts` names; empty unless a test sets it. */
let split: Record<string, unknown> = {}
let holdPlan = { overCap: 0, onPausedAccounts: 0, kept: 0, hold: [] as unknown[] }
const holdCalls: Array<{ userId: string; fromMs: number; pausing: string[] }> = []
const heldCalls: Array<{ userId: string; fromMs: number }> = []
jest.mock('@/lib/billing/trial-end-posts', () => ({
  planFreePostHold: async (input: { userId: string; fromMs: number; pausingAccountIds: Set<string> }) => {
    holdCalls.push({ userId: input.userId, fromMs: input.fromMs, pausing: [...input.pausingAccountIds] })
    return holdPlan
  },
  holdPostsOverFree: async (input: { userId: string; fromMs: number }) => {
    heldCalls.push({ userId: input.userId, fromMs: input.fromMs })
    return { moved: 7, overCap: 5, onPausedAccounts: 2, kept: 10 }
  },
}))

import {
  ENDING_NOTICE_DAYS,
  FOUNDING_OFFER_NOTICE_DAYS,
  FREE_GRACE_NOTICE_MS,
  FREE_GRACE_TODAY_MS,
  sweepFoundingOffers,
  sweepFreeGrace,
  sweepProTrials,
} from '@/lib/billing/pro-trial-sweep'
import { PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements'

beforeEach(() => {
  split = {}
  events = []
  enforced.length = 0
  accounts = 5
  scheduledAfterEnd = 12
  scheduledOnPausing = 0
  scheduledCalls.length = 0
  postsInTrial = 14
  trialWindows.length = 0
  holdPlan = { overCap: 0, onPausedAccounts: 0, kept: 0, hold: [] }
  holdCalls.length = 0
  heldCalls.length = 0
})

it('sends the ending notice once, with what the user used and the trial it was', async () => {
  const end = NOW + ENDING_NOTICE_DAYS * DAY - 60_000
  users = [
    {
      id: 'ending',
      data: { proTrialEndsAt: ts(end), proTrialStartedAt: ts(end - PLANS.trialDays * DAY), trialPlan: 'business' },
    },
  ]
  expect(ENDING_NOTICE_DAYS).toBeLessThan(PLANS.trialDays)
  expect(await sweepProTrials(NOW)).toEqual({ ending: 1, ended: 0, updated: 0 })
  expect(events[0]).toMatchObject({
    event: 'pro_trial_ending',
    props: {
      days_left: ENDING_NOTICE_DAYS,
      accounts: 5,
      accounts_over_free: 3,
      posts_this_month: 23,
      posts_in_trial: 14,
      posts_over_free: 4,
      free_posts_per_month: 10,
      posts_reset_on_en: 'December 1',
      posts_reset_on_es: '1 de diciembre',
      trial_plan: 'business',
      trial_plan_name: 'Business',
      trial_days: PLANS.trialDays,
      // To the minute; no zone known for this user, so UTC, named.
      trial_end_at_en: expect.stringMatching(/ at \d\d:\d\d \(UTC\)$/),
      trial_end_time_zone: 'UTC',
    },
  })
  // Counted over the trial itself, not the calendar month it ends in.
  expect(trialWindows).toEqual([{ start: end - PLANS.trialDays * DAY, end }])
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
})

it('says nothing is over Free when the trial stayed under 10 posts', async () => {
  postsInTrial = 6
  const end = NOW + ENDING_NOTICE_DAYS * DAY - 60_000
  users = [{ id: 'light', data: { proTrialEndsAt: ts(end), proTrialStartedAt: ts(end - PLANS.trialDays * DAY) } }]
  await sweepProTrials(NOW)
  expect(events[0].props).toMatchObject({ posts_in_trial: 6, posts_over_free: 0 })
})

it('moves an ended trial to Free once and reports what was paused', async () => {
  users = [{ id: 'ended', data: { proTrialEndsAt: ts(NOW - DAY) } }]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 1, updated: 0 })
  expect(enforced).toEqual(['ended'])
  // The queue is cut to Free after the accounts are paused, from now.
  expect(heldCalls).toEqual([{ userId: 'ended', fromMs: NOW }])
  // A trial from before the plan was stored is Pro; with no start known, no length.
  expect(events[0]).toMatchObject({
    event: 'pro_trial_ended',
    props: {
      // Every connected account: the active ones counted after the pause, plus the paused.
      accounts: accounts + 2,
      accounts_paused: 2,
      posts_moved_to_drafts: 7,
      posts_moved_over_cap: 5,
      posts_moved_paused: 2,
      posts_kept_scheduled: 10,
      trial_plan: 'builder',
      trial_plan_name: 'Pro',
      trial_days: null,
      posts_this_month: 23,
      free_posts_per_month: 10,
      posts_reset_on_en: 'December 1',
    },
  })
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
})

it('names the accounts Free kept and paused, on the notice and on the drop', async () => {
  split = { kept_accounts: 2, kept_accounts_en: 'Instagram (a) and Google Business Profile (b)', paused_accounts_en: 'YouTube (c)', kept_by_use: true }
  users = [{ id: 'ended', data: { proTrialEndsAt: ts(NOW - DAY) } }]
  await sweepProTrials(NOW)
  expect(events[0].props).toMatchObject(split)
  events.length = 0
  users = [{ id: 'ending', data: { proTrialEndsAt: ts(NOW + DAY) } }]
  await sweepProTrials(NOW)
  expect(events[0].props).toMatchObject(split)
})

it('skips a user who paid for Pro', async () => {
  users = [
    { id: 'paid', data: { proTrialEndsAt: ts(NOW - DAY), proSubscriptionId: 'sub_1', proStatus: 'active' } },
  ]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
  expect(enforced).toEqual([])
})

it('drops an Agency trial to Free a week after it started', async () => {
  const started = NOW - PLANS.trialDays * DAY - 60_000
  users = [
    {
      id: 'agency',
      data: { proTrialStartedAt: ts(started), proTrialEndsAt: ts(started + PLANS.trialDays * DAY), trialPlan: 'agency' },
    },
  ]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 1, updated: 0 })
  expect(enforced).toEqual(['agency'])
  expect(events[0]).toMatchObject({
    event: 'pro_trial_ended',
    props: { trial_plan: 'agency', trial_plan_name: 'Agency', trial_days: PLANS.trialDays },
  })
})

it("says 30 days for a migrated user's trial", async () => {
  const end = NOW - DAY
  users = [{ id: 'moved', data: { proTrialStartedAt: ts(end - 30 * DAY), proTrialEndsAt: ts(end) } }]
  await sweepProTrials(NOW)
  expect(events[0].props).toMatchObject({ trial_plan: 'builder', trial_days: 30 })
})

it('skips a comped user, whom the migration also gave a trial date', async () => {
  users = [
    { id: 'comp-ended', data: { proTrialEndsAt: ts(NOW - DAY), accountAllowance: null } },
    { id: 'comp-ending', data: { proTrialEndsAt: ts(NOW + DAY), accountAllowance: null } },
    { id: 'comp-plan-ended', data: { proTrialEndsAt: ts(NOW - DAY), compPlan: 'scale' } },
    { id: 'comp-plan-ending', data: { proTrialEndsAt: ts(NOW + DAY), compPlan: 'scale' } },
  ]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
  expect(enforced).toEqual([])
  expect(events).toEqual([])
})

describe('the ending notice and the founding offer', () => {
  it('leads with the offer while it is open, and counts posts that would not go out', async () => {
    const end = NOW + ENDING_NOTICE_DAYS * DAY - 60_000
    holdPlan = { overCap: 0, onPausedAccounts: 4, kept: 3, hold: [1, 2, 3, 4] }
    users = [{ id: 'moved', data: { proTrialEndsAt: ts(end), foundingOfferEndsAt: ts(end) } }]
    await sweepProTrials(NOW)
    expect(events[0].props).toMatchObject({
      founding_offer_active: true,
      founding_offer_days_left: ENDING_NOTICE_DAYS,
      offer_percent: PLANS.foundingOffer.percentOff,
      scheduled_on_paused: 4,
    })
    // From the trial's end, against the accounts the drop would pause.
    expect(holdCalls).toEqual([{ userId: 'moved', fromMs: end, pausing: ['acc-3'] }])
  })

  it('sends the plain reminder without an offer, and reads no posts under Free', async () => {
    accounts = PLANS.free.accounts
    users = [{ id: 'signup', data: { proTrialEndsAt: ts(NOW + DAY) } }]
    await sweepProTrials(NOW)
    expect(events[0].props).toMatchObject({
      founding_offer_active: false,
      founding_offer_days_left: null,
      offer_percent: null,
      accounts_over_free: 0,
      scheduled_on_paused: 0,
    })
    expect(scheduledCalls).toEqual([])
  })

  it("sends a launch offer's own percentage, not the founding offer's", async () => {
    // Invented values: the real schedule is server configuration.
    const percentOff = PLANS.foundingOffer.percentOff === 35 ? 40 : 35
    process.env.LAUNCH_OFFER = JSON.stringify({
      couponId: 'test-launch-coupon',
      percentOff,
      startsAt: new Date(NOW - DAY).toISOString(),
      endsAt: new Date(NOW + 2 * DAY).toISOString(),
    })
    try {
      users = [{ id: 'signup', data: { proTrialEndsAt: ts(NOW + DAY) } }]
      await sweepProTrials(NOW)
      expect(events[0].props).toMatchObject({ founding_offer_active: true, founding_offer_days_left: 2, offer_percent: percentOff })
    } finally {
      delete process.env.LAUNCH_OFFER
    }
  })

  describe('the trial first-month offer', () => {
    const price = Math.round(PLANS.builder.monthlyUsd * 75) / 100
    const dollars = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`)
    beforeEach(() => {
      offerCoupon = { couponId: 'test-trial-coupon', percentOff: 25 }
    })
    afterEach(() => {
      offerCoupon = null
      yearlyCoupon = null
    })

    it('the ending notice carries it, with its prices and the deadline 48 hours after the end on their clock', async () => {
      users = [{ id: 'signup', data: { proTrialEndsAt: ts(NOW + DAY), timeZone: 'Europe/Madrid' } }]
      await sweepProTrials(NOW)
      expect(events[0].event).toBe('pro_trial_ending')
      expect(events[0].props).toMatchObject({
        founding_offer_active: false,
        monthly_offer_active: true,
        monthly_offer_percent: 25,
        monthly_offer_plan_id: 'pro',
        monthly_offer_plan_name: PAID_PLAN_NAMES.builder,
        monthly_offer_price_en: dollars(price),
        monthly_offer_full_en: dollars(PLANS.builder.monthlyUsd),
        monthly_offer_ends_at: new Date(NOW + 3 * DAY).toISOString(),
        // NOW is 09:00 UTC on 10 November: 10:00 in Madrid, three days later.
        monthly_offer_deadline_at_en: 'November 13 at 10:00 (Madrid time)',
        monthly_offer_deadline_at_es: '13 de noviembre a las 10:00 (hora de Madrid)',
        monthly_offer_yearly_percent: null,
      })
      expect(events.find((e) => e.event === 'trial_offer_shown')).toMatchObject({
        id: 'signup',
        props: { placement: 'email', email: 'trial_ending', offers: ['trial_end_monthly'], percent_off: 25, hours_to_deadline: 72 },
      })
    })

    it('with the yearly offer on, both emails carry the first year off beside the first month, and say so', async () => {
      yearlyCoupon = { couponId: 'test-yearly-coupon', percentOff: 50 }
      users = [
        { id: 'ending', data: { proTrialEndsAt: ts(NOW + DAY) } },
        { id: 'ended', data: { proTrialEndsAt: ts(NOW - HOUR) } },
      ]
      await sweepProTrials(NOW)
      for (const [id, event] of [['ending', 'pro_trial_ending'], ['ended', 'pro_trial_ended']]) {
        expect(events.find((e) => e.id === id && e.event === event)?.props).toMatchObject({
          monthly_offer_active: true,
          monthly_offer_percent: 25,
          monthly_offer_yearly_percent: 50,
          monthly_offer_yearly_kind: 'trial_end',
        })
        expect(events.find((e) => e.id === id && e.event === 'trial_offer_shown')?.props).toMatchObject({
          offers: ['trial_end_monthly', 'trial_end_yearly'],
          percent_off: 25,
          yearly_percent_off: 50,
        })
      }
      // The ending email's lead line stays for a founding, Black Friday or launch offer only.
      expect(events.find((e) => e.id === 'ending')?.props).toMatchObject({ founding_offer_active: false, offer_percent: null })
    })

    it('the move to Free carries it while the 48 hours run', async () => {
      users = [{ id: 'ended', data: { proTrialEndsAt: ts(NOW - HOUR) } }]
      await sweepProTrials(NOW)
      expect(events[0]).toMatchObject({
        event: 'pro_trial_ended',
        props: { monthly_offer_active: true, monthly_offer_percent: 25, monthly_offer_ends_at: new Date(NOW + 47 * HOUR).toISOString() },
      })
      expect(events.find((e) => e.event === 'trial_offer_shown')?.props).toMatchObject({ email: 'trial_ended' })
    })

    it('without a coupon, the events are as before and nothing is shown', async () => {
      offerCoupon = null
      users = [
        { id: 'ending', data: { proTrialEndsAt: ts(NOW + DAY) } },
        { id: 'ended', data: { proTrialEndsAt: ts(NOW - HOUR) } },
      ]
      await sweepProTrials(NOW)
      // The review bonus still rides on both notices (`review_offer_shown`); the first month off on none.
      expect(events.filter((e) => e.event !== 'review_offer_shown')).toHaveLength(2)
      expect(events.filter((e) => e.event === 'trial_offer_shown')).toHaveLength(0)
      for (const { props } of events) expect(props.monthly_offer_active).toBeUndefined()
    })

    it('offers the review bonus by email only to whoever can still get it, with the review sites', async () => {
      const saved = process.env.REVIEW_BONUS_SITES
      process.env.REVIEW_BONUS_SITES = JSON.stringify([{ id: 'site-a', name: 'Site A', url: 'https://reviews.example/antwork' }])
      try {
        users = [
          { id: 'eligible', data: { proTrialEndsAt: ts(NOW + DAY), proTrialStartedAt: ts(NOW - 5 * DAY) } },
          {
            id: 'granted',
            data: { proTrialEndsAt: ts(NOW + DAY), proTrialStartedAt: ts(NOW - 8 * DAY), reviewBonusGrantedAt: ts(NOW - 2 * DAY) },
          },
          {
            id: 'paying',
            data: { proTrialEndsAt: ts(NOW + DAY), proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' },
          },
        ]
        await sweepProTrials(NOW)
      } finally {
        if (saved === undefined) delete process.env.REVIEW_BONUS_SITES
        else process.env.REVIEW_BONUS_SITES = saved
      }
      const ending = (id: string) => events.find((e) => e.id === id && e.event === 'pro_trial_ending')?.props
      expect(ending('eligible')).toMatchObject({
        review_bonus_available: true,
        review_bonus_days: 3,
        review_bonus_sites: [{ name: 'Site A', url: 'https://reviews.example/antwork' }],
      })
      expect(ending('granted')).toMatchObject({ review_bonus_available: false, review_bonus_sites: [] })
      expect(ending('paying')).toBeUndefined()
      expect(events.filter((e) => e.event === 'review_offer_shown')).toEqual([
        { id: 'eligible', event: 'review_offer_shown', props: { placement: 'email', email: 'trial_ending', days: 3, sites: 1 } },
      ])
    })

    it('runs next to a yearly offer: the notice carries both, each with its own percentage', async () => {
      users = [{ id: 'founder', data: { proTrialEndsAt: ts(NOW + DAY), foundingOfferEndsAt: ts(NOW + 3 * DAY) } }]
      await sweepProTrials(NOW)
      expect(events[0].props).toMatchObject({
        founding_offer_active: true,
        offer_percent: PLANS.foundingOffer.percentOff,
        monthly_offer_active: true,
        monthly_offer_percent: 25,
        monthly_offer_yearly_percent: PLANS.foundingOffer.percentOff,
      })
    })

    it('never after the deadline, and never for an account that redeemed it', async () => {
      users = [
        { id: 'late', data: { proTrialEndsAt: ts(NOW - 48 * HOUR) } },
        { id: 'redeemed', data: { proTrialEndsAt: ts(NOW + DAY), trialOfferRedeemedAt: ts(NOW - DAY) } },
      ]
      await sweepProTrials(NOW)
      for (const { props } of events) expect(props.monthly_offer_active).toBeUndefined()
    })
  })

  it('names exactly how many queued posts the drop moves to draft, and why', async () => {
    const end = NOW + ENDING_NOTICE_DAYS * DAY - 60_000
    holdPlan = { overCap: 57, onPausedAccounts: 3, kept: 10, hold: new Array(60).fill(0) }
    users = [{ id: 'heavy', data: { proTrialEndsAt: ts(end) } }]
    await sweepProTrials(NOW)
    expect(events[0].props).toMatchObject({
      posts_to_drafts: 60,
      posts_to_drafts_over_cap: 57,
      posts_to_drafts_paused: 3,
      posts_kept_after_trial: 10,
    })
  })

  it('says the offer ended when the trial ended with it', async () => {
    users = [
      { id: 'had', data: { proTrialEndsAt: ts(NOW - DAY), foundingOfferEndsAt: ts(NOW - DAY) } },
      { id: 'never', data: { proTrialEndsAt: ts(NOW - DAY) } },
    ]
    await sweepProTrials(NOW)
    expect(events.map((e) => [e.id, e.props.founding_offer_ended])).toEqual([
      ['had', true],
      ['never', false],
    ])
  })
})

describe('the founding offer reminder', () => {
  const offerEnd = NOW + FOUNDING_OFFER_NOTICE_DAYS * DAY - 60_000

  it('reminds a trial user once, with the Free fallout and the posts that would not go out', async () => {
    scheduledOnPausing = 3
    users = [{ id: 'trial', data: { proTrialEndsAt: ts(offerEnd), foundingOfferEndsAt: ts(offerEnd) } }]
    expect(await sweepFoundingOffers(NOW)).toEqual({ offersEnding: 1 })
    expect(events[0]).toMatchObject({
      id: 'trial',
      event: 'founding_offer_ending',
      props: {
        days_left: FOUNDING_OFFER_NOTICE_DAYS,
        percent_off: PLANS.foundingOffer.percentOff,
        on_trial: true,
        paying: false,
        accounts: 5,
        accounts_over_free: 5 - PLANS.free.accounts,
        scheduled_on_paused: 3,
        trial_ends_on_en: expect.any(String),
        offer_ends_on_es: expect.stringContaining(' de '),
      },
    })
    expect(scheduledCalls).toEqual([{ id: 'trial', after: offerEnd }])
    expect(users[0].data.foundingOfferEndingNotifiedAt).toBeDefined()
    // Latched: the next day's run sends nothing.
    expect(await sweepFoundingOffers(NOW + DAY)).toEqual({ offersEnding: 0 })
    expect(events).toHaveLength(1)
  })

  it('reaches an offer ending a week out on the first run that sees it, as 8 days left', async () => {
    const releaseRun = Date.parse('2026-11-23T12:00:00Z')
    const offerEndsAt = Date.parse('2026-11-30T23:59:59Z')
    // The query window is what picks the user up; the mock ignores `where`, so pin it here.
    expect(offerEndsAt - releaseRun).toBeLessThanOrEqual(FOUNDING_OFFER_NOTICE_DAYS * DAY)
    users = [{ id: 'trial', data: { proTrialEndsAt: ts(offerEndsAt), foundingOfferEndsAt: ts(offerEndsAt) } }]
    expect(await sweepFoundingOffers(releaseRun)).toEqual({ offersEnding: 1 })
    expect(events[0].props).toMatchObject({ days_left: 8, offer_ends_at: '2026-11-30T23:59:59.000Z' })
  })

  it('reminds a monthly payer (a kept price) without trial talk or pause counts', async () => {
    users = [
      {
        id: 'kept',
        data: {
          proTrialEndsAt: ts(NOW - 20 * DAY),
          foundingOfferEndsAt: ts(offerEnd),
          proSubscriptionId: 'sub_1',
          proStatus: 'active',
          proPlan: 'business',
          proInterval: 'month',
        },
      },
    ]
    expect(await sweepFoundingOffers(NOW)).toEqual({ offersEnding: 1 })
    expect(events[0].props).toMatchObject({
      on_trial: false,
      paying: true,
      paid_plan: 'business',
      paid_plan_name: 'Business',
      scheduled_on_paused: 0,
    })
    expect(events[0].props).not.toHaveProperty('trial_ends_on_en')
    expect(scheduledCalls).toEqual([])
  })

  it('skips a comp, a yearly payer, an offer already past and one already reminded', async () => {
    users = [
      { id: 'comp', data: { foundingOfferEndsAt: ts(offerEnd), accountAllowance: null } },
      { id: 'comp-plan', data: { foundingOfferEndsAt: ts(offerEnd), compPlan: 'scale' } },
      {
        id: 'yearly',
        data: { foundingOfferEndsAt: ts(offerEnd), proSubscriptionId: 'sub_2', proStatus: 'active', proInterval: 'year' },
      },
      { id: 'past', data: { foundingOfferEndsAt: ts(NOW - DAY) } },
      { id: 'done', data: { foundingOfferEndsAt: ts(offerEnd), foundingOfferEndingNotifiedAt: ts(NOW - DAY) } },
    ]
    expect(await sweepFoundingOffers(NOW)).toEqual({ offersEnding: 0 })
    expect(events).toEqual([])
  })
})

describe('the update between the notice and the end', () => {
  const end = NOW + DAY
  const notified = (stakes?: Record<string, number>) => [
    {
      id: 'grew',
      data: {
        proTrialEndsAt: ts(end),
        proTrialStartedAt: ts(end - PLANS.trialDays * DAY),
        proTrialEndingNotifiedAt: ts(NOW - DAY),
        ...(stakes ? { proTrialEndingStakes: stakes } : {}),
      },
    },
  ]

  it('stays quiet, reading only two counts, when nothing changed since the notice', async () => {
    users = notified({ accounts: 5, scheduledAfterEnd: 12, accountsOverFree: 3, postsToDrafts: 0 })
    expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
    expect(holdCalls).toEqual([])
    expect(events).toEqual([])
  })

  it('sends one update when more accounts would pause than the notice said', async () => {
    users = notified({ accounts: 2, scheduledAfterEnd: 12, accountsOverFree: 0, postsToDrafts: 0 })
    expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 1 })
    expect(events[0]).toMatchObject({
      event: 'pro_trial_ending_updated',
      props: { accounts: 5, accounts_over_free: 3, accounts_over_free_before: 0, posts_to_drafts_before: 0 },
    })
    expect(users[0].data.proTrialEndingStakes).toEqual({
      accounts: 5,
      scheduledAfterEnd: 12,
      accountsOverFree: 3,
      postsToDrafts: 0,
    })
    // Once.
    accounts = 7
    expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
  })

  it('sends one when more posts would go back to drafts', async () => {
    users = notified({ accounts: 5, scheduledAfterEnd: 5, accountsOverFree: 3, postsToDrafts: 0 })
    holdPlan = { overCap: 4, onPausedAccounts: 0, kept: 8, hold: [1, 2, 3, 4] }
    expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 1 })
    expect(events[0].props).toMatchObject({ posts_to_drafts: 4, posts_to_drafts_before: 0 })
  })

  it('moves the baseline, without an email, when more was added but within Free', async () => {
    users = notified({ accounts: 5, scheduledAfterEnd: 5, accountsOverFree: 3, postsToDrafts: 0 })
    expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
    expect(events).toEqual([])
    expect(users[0].data.proTrialEndingStakes).toMatchObject({ scheduledAfterEnd: 12 })
    expect(users[0].data.proTrialEndingUpdatedAt).toBeUndefined()
  })

  it('never sends inside the last three hours', async () => {
    users = notified({ accounts: 2, scheduledAfterEnd: 12, accountsOverFree: 0, postsToDrafts: 0 })
    users[0].data.proTrialEndsAt = ts(NOW + 2 * 60 * 60 * 1000)
    expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
    expect(events).toEqual([])
  })

  it('stores a baseline and sends nothing for a notice without stored stakes', async () => {
    users = notified()
    expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 0 })
    expect(events).toEqual([])
    expect(users[0].data.proTrialEndingStakes).toEqual({
      accounts: 5,
      scheduledAfterEnd: 12,
      accountsOverFree: 3,
      postsToDrafts: 0,
    })
    // Only growth past that baseline sends.
    accounts = 6
    expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0, updated: 1 })
    expect(events[0].props).toMatchObject({ accounts_over_free: 4, accounts_over_free_before: 3 })
  })
})

describe('the plan that fits the connected accounts', () => {
  const soon = () => NOW + ENDING_NOTICE_DAYS * DAY - 60_000

  it('names Business to a Pro trial with 7 accounts, with its accounts and prices from plans.json', async () => {
    accounts = 7
    users = [{ id: 'seven', data: { proTrialEndsAt: ts(soon()) } }]
    await sweepProTrials(NOW)
    expect(events[0].props).toMatchObject({
      accounts: 7,
      accounts_connected: 7,
      trial_plan_accounts: PLANS.builder.accounts,
      accounts_over_trial_plan: 7 - PLANS.builder.accounts,
      fits_trial_plan: false,
      recommended_plan: 'Business',
      recommended_plan_id: 'business',
      recommended_plan_accounts: PLANS.business.accounts,
      recommended_plan_price_monthly: PLANS.business.monthlyUsd,
      recommended_plan_price_yearly: PLANS.business.yearlyUsd,
    })
  })

  it("keeps pitching the trial's plan while it holds every account, and says Pro, never builder", async () => {
    accounts = 5
    users = [{ id: 'five', data: { proTrialEndsAt: ts(soon()) } }]
    await sweepProTrials(NOW)
    expect(events[0].props).toMatchObject({
      fits_trial_plan: true,
      recommended_plan: 'Pro',
      recommended_plan_id: 'pro',
      accounts_over_trial_plan: 0,
    })
    expect(JSON.stringify(events[0].props.recommended_plan)).not.toContain('builder')
  })

  it('counts the paused accounts too once the trial has ended', async () => {
    accounts = 4 // active after the pause; enforcePlanAccountLimit paused 2
    users = [{ id: 'ended-six', data: { proTrialEndsAt: ts(NOW - DAY) } }]
    await sweepProTrials(NOW)
    expect(events[0]).toMatchObject({
      event: 'pro_trial_ended',
      props: { accounts_connected: 6, fits_trial_plan: false, recommended_plan: 'Business', recommended_plan_id: 'business' },
    })
  })
})

describe('the end of the migrated users\' unlimited posts', () => {
  const MIGRATED = NOW - 20 * DAY
  /** A user the plans migration moved: trial spent and latched, grace to `end`. */
  const migrated = (end: number, extra: Record<string, unknown> = {}) => ({
    proTrialEndsAt: ts(MIGRATED),
    proTrialEndedAt: ts(MIGRATED),
    freeGraceEndsAt: ts(end),
    foundingOfferEndsAt: ts(end),
    ...extra,
  })

  it('sends the 3-day notice once, with the posts and the queue it fills', async () => {
    const end = NOW + FREE_GRACE_NOTICE_MS - 60_000
    postsInTrial = 23
    holdPlan = { overCap: 4, onPausedAccounts: 1, kept: 10, hold: [1, 2, 3, 4, 5] }
    users = [{ id: 'g', data: migrated(end) }]
    expect(await sweepFreeGrace(NOW)).toEqual({ graceEnding: 1, graceEndsToday: 0, graceEnded: 0 })
    expect(events[0]).toMatchObject({
      id: 'g',
      event: 'free_grace_ending',
      props: {
        free_posts_per_month: PLANS.free.postsPerMonth,
        posts_last_30d: 23,
        posts_last_30d_over_free: 23 - PLANS.free.postsPerMonth,
        scheduled_after_grace: 15,
        scheduled_over_free: 4,
        // The same hold the end runs, with the accounts Free pauses.
        posts_to_drafts: 5,
        founding_offer_active: true,
        grace_ends_on_en: expect.any(String),
        offer_ends_on_es: expect.stringContaining(' de '),
      },
    })
    // The 30 days before now, and the queue from the grace's end with what Free pauses.
    expect(trialWindows).toContainEqual({ start: NOW - 30 * DAY, end: NOW })
    expect(holdCalls).toEqual([{ userId: 'g', fromMs: end, pausing: ['acc-3'] }])
    expect(users[0].data.freeGraceEndingNotifiedAt).toBeDefined()
    expect(await sweepFreeGrace(NOW + 60 * 60 * 1000)).toEqual({ graceEnding: 0, graceEndsToday: 0, graceEnded: 0 })
  })

  it('makes the notice as personal as the trial one: usage, the plan that fits, what the end takes', async () => {
    const end = NOW + 2 * DAY
    const created = Date.parse('2026-08-14T10:00:00Z')
    postsInTrial = 31
    accounts = 4
    split = { kept_accounts: 2, kept_accounts_en: 'A and B', paused_accounts_en: 'C and D', paused_accounts_es: 'C y D' }
    holdPlan = { overCap: 6, onPausedAccounts: 2, kept: 10, hold: [1, 2, 3, 4, 5, 6, 7, 8] }
    users = [{ id: 'g', data: migrated(end), createdMs: created }]
    expect(await sweepFreeGrace(NOW)).toEqual({ graceEnding: 1, graceEndsToday: 0, graceEnded: 0 })
    const yearly = PLANS.business.yearlyUsd
    expect(events[0].props).toMatchObject({
      using_since_en: 'August 2026',
      using_since_es: 'agosto de 2026',
      posts_total: 31,
      posts_last_30d: 31,
      posts_last_30d_over_free: 31 - PLANS.free.postsPerMonth,
      accounts: 4,
      accounts_over_free: 2,
      kept_accounts_en: 'A and B',
      paused_accounts_en: 'C and D',
      // 4 accounts: Pro holds 5, so Pro.
      recommended_plan: 'Pro',
      recommended_plan_accounts: PLANS.builder.accounts,
      recommended_plan_price_yearly: PLANS.builder.yearlyUsd,
      recommended_plan_price_first_year: (PLANS.builder.yearlyUsd * (100 - PLANS.foundingOffer.percentOff)) / 100,
      posts_to_drafts: 8,
      scheduled_over_free: 6,
      scheduled_after_grace: 18,
      grace_end_at_en: expect.stringContaining('at'),
      founding_offer_active: true,
    })
    expect(yearly).toBeGreaterThan(0)
    // The lifetime count starts at sign-up.
    expect(trialWindows).toContainEqual({ start: created, end: NOW })
  })

  it('recommends Business when the accounts do not fit Pro', async () => {
    accounts = 7
    users = [{ id: 'g', data: migrated(NOW + 2 * DAY), createdMs: NOW - 90 * DAY }]
    await sweepFreeGrace(NOW)
    expect(events[0].props).toMatchObject({
      recommended_plan: 'Business',
      recommended_plan_price_first_year: (PLANS.business.yearlyUsd * (100 - PLANS.foundingOffer.percentOff)) / 100,
    })
  })

  it('sends it to someone who did nothing too, with zeros the copy leaves out', async () => {
    postsInTrial = 0
    users = [{ id: 'quiet', data: migrated(NOW + 2 * DAY) }]
    expect(await sweepFreeGrace(NOW)).toEqual({ graceEnding: 1, graceEndsToday: 0, graceEnded: 0 })
    expect(events[0].props).toMatchObject({ posts_total: 0, posts_last_30d: 0, posts_last_30d_over_free: 0, scheduled_after_grace: 0, posts_to_drafts: 0 })
  })

  it('sends the day-of notice inside the last 14 hours, once, and never the 3-day one after it', async () => {
    const end = NOW + FREE_GRACE_TODAY_MS - 60_000
    users = [{ id: 'g', data: migrated(end) }]
    expect(await sweepFreeGrace(NOW)).toEqual({ graceEnding: 0, graceEndsToday: 1, graceEnded: 0 })
    expect(events[0].event).toBe('free_grace_ending_today')
    expect(users[0].data.freeGraceEndsTodayNotifiedAt).toBeDefined()
    expect(users[0].data.freeGraceEndingNotifiedAt).toBeDefined()
    expect(await sweepFreeGrace(NOW + 60 * 60 * 1000)).toEqual({ graceEnding: 0, graceEndsToday: 0, graceEnded: 0 })
    expect(events).toHaveLength(1)
  })

  it('skips a payer, a comp, a running trial and a grace too far off', async () => {
    users = [
      { id: 'paid', data: migrated(NOW + DAY, { proSubscriptionId: 'sub_1', proStatus: 'active' }) },
      { id: 'comp', data: migrated(NOW + DAY, { accountAllowance: null }) },
      { id: 'trial', data: migrated(NOW + DAY, { proTrialEndsAt: ts(NOW + 3 * DAY), proTrialEndedAt: undefined }) },
      { id: 'far', data: migrated(NOW + 5 * DAY) },
    ]
    expect(await sweepFreeGrace(NOW)).toEqual({ graceEnding: 0, graceEndsToday: 0, graceEnded: 0 })
    expect(events).toEqual([])
  })

  it('holds the queue past Free at the end, like a trial end, within the hour and once', async () => {
    const end = NOW - 30 * 60 * 1000
    users = [{ id: 'g', data: migrated(end, { freeGraceEndingNotifiedAt: ts(end - DAY), freeGraceEndsTodayNotifiedAt: ts(end - DAY) }) }]
    expect(await sweepFreeGrace(NOW)).toEqual({ graceEnding: 0, graceEndsToday: 0, graceEnded: 1 })
    // The trial end's own hold, from now: posts it moves are stamped for a restore on upgrade.
    expect(heldCalls).toEqual([{ userId: 'g', fromMs: NOW }])
    expect(events).toEqual([
      expect.objectContaining({
        id: 'g',
        event: 'free_grace_ended',
        props: expect.objectContaining({
          grace_ended_at: new Date(end).toISOString(),
          posts_moved_to_drafts: 7,
          posts_moved_over_cap: 5,
          posts_moved_paused: 2,
          posts_kept_scheduled: 10,
        }),
      }),
    ])
    expect(users[0].data.freeGraceEndedAt).toBeDefined()
    // Latched: the next hourly run moves nothing and sends nothing.
    expect(await sweepFreeGrace(NOW + 60 * 60 * 1000)).toEqual({ graceEnding: 0, graceEndsToday: 0, graceEnded: 0 })
    expect(heldCalls).toHaveLength(1)
    expect(events).toHaveLength(1)
  })

  it('catches an end a missed run skipped', async () => {
    users = [{ id: 'g', data: migrated(NOW - DAY) }]
    expect(await sweepFreeGrace(NOW)).toEqual({ graceEnding: 0, graceEndsToday: 0, graceEnded: 1 })
    expect(heldCalls).toEqual([{ userId: 'g', fromMs: NOW }])
  })

  it('leaves a payer, a comp and a running trial alone at the end', async () => {
    users = [
      { id: 'paid', data: migrated(NOW - 60_000, { proSubscriptionId: 'sub_1', proStatus: 'active' }) },
      { id: 'comp', data: migrated(NOW - 60_000, { accountAllowance: null }) },
      { id: 'trial', data: migrated(NOW - 60_000, { proTrialEndsAt: ts(NOW + 3 * DAY), proTrialEndedAt: undefined }) },
    ]
    expect(await sweepFreeGrace(NOW)).toEqual({ graceEnding: 0, graceEndsToday: 0, graceEnded: 0 })
    expect(heldCalls).toEqual([])
    expect(events).toEqual([])
  })

  it('never sends a migrated user the trial emails', async () => {
    users = [{ id: 'g', data: migrated(NOW + DAY) }]
    await sweepProTrials(NOW)
    await sweepProTrials(NOW + 2 * DAY)
    expect(events.filter((e) => e.event.startsWith('pro_trial'))).toEqual([])
    expect(enforced).toEqual([])
  })
})
