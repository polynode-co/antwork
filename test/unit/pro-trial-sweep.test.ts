/**
 * The daily trial sweep: one notice on day 10, one move to Free after day 14,
 * nothing for a user who paid, nothing twice.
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

import { sweepProTrials } from '@/lib/billing/pro-trial-sweep'

beforeEach(() => {
  events = []
  enforced.length = 0
})

it('sends the day-10 notice once, with what the user used', async () => {
  users = [{ id: 'ending', data: { proTrialEndsAt: ts(NOW + 4 * DAY - 60_000) } }]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 1, ended: 0 })
  expect(events[0]).toMatchObject({
    event: 'pro_trial_ending',
    props: { days_left: 4, accounts: 5, accounts_over_free: 3, posts_this_month: 23, free_posts_per_month: 10 },
  })
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0 })
})

it('moves an ended trial to Free once and reports what was paused', async () => {
  users = [{ id: 'ended', data: { proTrialEndsAt: ts(NOW - DAY) } }]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 1 })
  expect(enforced).toEqual(['ended'])
  expect(events[0]).toMatchObject({ event: 'pro_trial_ended', props: { accounts_paused: 2 } })
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0 })
})

it('skips a user who paid for Pro', async () => {
  users = [
    { id: 'paid', data: { proTrialEndsAt: ts(NOW - DAY), proSubscriptionId: 'sub_1', proStatus: 'active' } },
  ]
  expect(await sweepProTrials(NOW)).toEqual({ ending: 0, ended: 0 })
  expect(enforced).toEqual([])
})
