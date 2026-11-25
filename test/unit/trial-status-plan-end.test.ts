/**
 * The in-app notices for a cancelled paid plan (#3399): its end holds the
 * queue past Free the way a trial's end does, so `/api/billing/trial-status`
 * gives it the same countdown in the last days (`kind: 'plan'`, with what the
 * drop moves to drafts) and the same "you're on Free" facts after it.
 */

import { GET } from '@/app/api/billing/trial-status/route'

const DAY = 86_400_000
const NOW = Date.parse('2026-11-25T09:00:00Z')

let user: Record<string, unknown>
const holdInputs: Array<{ fromMs: number }> = []

const ts = (ms: number) => ({ toMillis: () => ms })

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({ data: () => user, createTime: ts(NOW - 90 * DAY) }),
        update: async () => undefined,
      }),
    }),
  }),
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: async () => ({ userId: 'u1' }) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: (error: unknown) => { throw error } }))
jest.mock('@/lib/billing/pro-subscription', () => ({ accountIdsPausedOnFree: async () => ['acc_3'] }))
jest.mock('@/lib/billing/trial-end-posts', () => ({
  planFreePostHold: async (input: { fromMs: number }) => {
    holdInputs.push(input)
    return { hold: [{}, {}, {}, {}], overCap: 3, onPausedAccounts: 1, kept: 10 }
  },
}))
jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: async () => 3,
  countPausedAccounts: async () => 1,
  getPostQuotaSnapshot: async () => ({ used: 4, limit: 10, cycle: null }),
}))

const read = async () => {
  const res = await GET({ nextUrl: new URL('https://antwork.io/api/billing/trial-status') } as never)
  return res.json()
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] })
  holdInputs.length = 0
})
afterEach(() => jest.useRealTimers())

const payer = (extra: Record<string, unknown>) => ({
  proSubscriptionId: 'sub_1',
  proStatus: 'active',
  proPlan: 'business',
  proTrialEndsAt: ts(NOW - 60 * DAY),
  proTrialEndedAt: ts(NOW - 60 * DAY),
  ...extra,
})

describe('a cancelled plan in its last days', () => {
  it('counts down with what the end moves to drafts, planned from the end', async () => {
    const end = NOW + 2 * DAY
    user = payer({ proCancelAtPeriodEnd: true, proCurrentPeriodEnd: ts(end) })
    const { trial } = await read()
    expect(trial).toEqual({
      kind: 'plan',
      endsAt: new Date(end).toISOString(),
      planId: 'business',
      planName: 'Business',
      showBanner: true,
      postsToDrafts: 4,
      postsOverCap: 3,
      postsOnPausedAccounts: 1,
      postsKept: 10,
      accountsToPause: 1,
    })
    expect(holdInputs).toEqual([expect.objectContaining({ fromMs: end })])
  })

  it('reads nothing before its last days, nor for a plan that renews', async () => {
    user = payer({ proCancelAtPeriodEnd: true, proCurrentPeriodEnd: ts(NOW + 10 * DAY) })
    expect((await read()).trial).toMatchObject({ kind: 'plan', showBanner: false })
    user = payer({ proCancelAtPeriodEnd: false, proCurrentPeriodEnd: ts(NOW + DAY) })
    expect((await read()).trial).toBeNull()
    expect(holdInputs).toHaveLength(0)
  })
})

describe('after a cancelled plan ended', () => {
  it("says you're on Free with the plan's name, the later end winning over an old trial's", async () => {
    user = {
      proSubscriptionId: 'sub_1',
      proStatus: 'canceled',
      proPlan: 'scale',
      proTrialEndsAt: ts(NOW - 60 * DAY),
      proTrialEndedAt: ts(NOW - 60 * DAY),
      proPlanEndedAt: ts(NOW - DAY),
    }
    const { trial, ended } = await read()
    expect(trial).toBeNull()
    expect(ended).toMatchObject({
      kind: 'plan',
      endedAt: new Date(NOW - DAY).toISOString(),
      planName: 'Scale',
      accountsActive: 3,
      accountsPaused: 1,
    })
  })

  it('stops after two weeks', async () => {
    user = { proSubscriptionId: 'sub_1', proStatus: 'canceled', proPlan: 'scale', proPlanEndedAt: ts(NOW - 15 * DAY) }
    expect((await read()).ended).toBeNull()
  })
})
