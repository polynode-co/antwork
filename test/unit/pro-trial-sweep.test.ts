/**
 * The daily trial sweep: one notice `ENDING_NOTICE_DAYS` before the end, one
 * move to Free once it has passed (a week after sign-up), nothing for a user
 * who paid, nothing twice. Both events name the plan tried and the trial's
 * length, which the emails quote.
 */

const DAY = 86_400_000
const NOW = Date.parse('2026-11-10T09:00:00Z')

let users: Array<{ id: string; data: Record<string, unknown> }>
let events: Array<{ id: string; event: string; props: Record<string, unknown> }>
const enforced: string[] = []

const ts = (ms: number) => ({ toMillis: () => ms })

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }) } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const query = {
        where: () => query,
        get: async () => ({
          docs: users.map((u) => ({
            id: u.id,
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
jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: async () => 5,
  getPostQuotaSnapshot: async () => ({ used: 23 }),
}))
jest.mock('@/lib/billing/pro-subscription', () => ({
  enforcePlanAccountLimit: async (id: string) => {
    enforced.push(id)
    return { paused: 2, restored: 0 }
  },
}))

import { ENDING_NOTICE_DAYS, sweepProTrials } from '@/lib/billing/pro-trial-sweep'
import { PLANS } from '@/lib/billing/entitlements'

beforeEach(() => {
  events = []
  enforced.length = 0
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
  expect(await sweepProTrials(NOW)).toEqual({ ending: 1, ended: 0 })
  expect(events[0]).toMatchObject({
    event: 'pro_trial_ending',
    props: {
      days_left: ENDING_NOTICE_DAYS,
      accounts: 5,
      accounts_over_free: 3,
      posts_this_month: 23,
      free_posts_per_month: 10,
      trial_plan: 'business',
      trial_plan_name: 'Business',
      trial_days: PLANS.trialDays,
    },
  })
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0 })
})

it('moves an ended trial to Free once and reports what was paused', async () => {
  users = [{ id: 'ended', data: { proTrialEndsAt: ts(NOW - DAY) } }]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 1 })
  expect(enforced).toEqual(['ended'])
  // A trial from before the plan was stored is Pro; with no start known, no length.
  expect(events[0]).toMatchObject({
    event: 'pro_trial_ended',
    props: { accounts_paused: 2, trial_plan: 'builder', trial_plan_name: 'Pro', trial_days: null },
  })
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0 })
})

it('skips a user who paid for Pro', async () => {
  users = [
    { id: 'paid', data: { proTrialEndsAt: ts(NOW - DAY), proSubscriptionId: 'sub_1', proStatus: 'active' } },
  ]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0 })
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
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 1 })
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
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0 })
  expect(enforced).toEqual([])
  expect(events).toEqual([])
})
