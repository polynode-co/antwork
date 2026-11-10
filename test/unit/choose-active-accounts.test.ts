/**
 * The owner picks which accounts their plan keeps active (#2629): the chosen
 * ones active, the rest paused with their tokens, never above the limit, and
 * posts scheduled on a newly paused account held as drafts until it returns.
 */

interface FakeAccount {
  id: string
  billingState: string
  isActive: boolean
  workspaceId: string
}

let accounts: FakeAccount[]
let limit: number | null
let scheduled: Array<{ id: string; accountId: string; ownerId: string }>
let unscheduled: string[]
let postUpdates: Array<[string, Record<string, unknown>]>
let workspaceStamps: string[]
let restoreCalls: number
let events: Array<[string, Record<string, unknown>]>

const doc = (account: FakeAccount) => ({
  id: account.id,
  data: () => account,
  ref: {
    update: async (fields: Record<string, unknown>) => {
      Object.assign(account, fields)
    },
  },
})

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => ({ now: true }), fromMillis: (ms: number) => ({ ms }) },
  FieldValue: { delete: () => '__delete__' },
}))
jest.mock('@/lib/socials/account-billing', () => ({
  pausedAccountBillingFields: () => ({ billingState: 'paused', isActive: false }),
  unpausedAccountBillingFields: () => ({ billingState: 'billable', isActive: true }),
}))
jest.mock('@/lib/billing/pro-subscription', () => ({
  pausingAccountLimit: async () => limit,
  accountsByAge: async () => ({
    live: accounts.filter((a) => a.billingState === 'billable').map(doc),
    paused: accounts.filter((a) => a.billingState === 'paused').map(doc),
  }),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      if (name === 'workspaces') {
        return { doc: (id: string) => ({ update: async () => void workspaceStamps.push(id) }) }
      }
      return {
        where: () => ({
          where: () => ({
            get: async () => ({
              docs: scheduled.map((p) => ({ id: p.id, data: () => p, get: (k: string) => (p as Record<string, unknown>)[k] })),
            }),
          }),
        }),
        doc: (id: string) => ({ update: async (f: Record<string, unknown>) => void postUpdates.push([id, f]) }),
      }
    },
  }),
}))
jest.mock('@/lib/posts/unschedule-post', () => ({
  unschedulePostById: async (id: string) => void unscheduled.push(id),
}))
jest.mock('@/lib/billing/restore-held-posts', () => ({
  restoreTrialHeldPosts: async () => {
    restoreCalls += 1
    return { restored: 1, past: 0, stillPaused: 0, refused: 0 }
  },
}))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Record<string, unknown>) => void events.push([event, props]),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))

import { activeAccountChoice, chooseActiveAccounts, ChooseActiveRefusal } from '@/lib/billing/choose-active-accounts'
import { readFileSync } from 'fs'
import { join } from 'path'

beforeEach(() => {
  limit = 2
  accounts = [
    { id: 'li-personal', billingState: 'billable', isActive: true, workspaceId: 'w1' },
    { id: 'youtube', billingState: 'billable', isActive: true, workspaceId: 'w1' },
    { id: 'li-company', billingState: 'paused', isActive: false, workspaceId: 'w1' },
    { id: 'fb-page', billingState: 'paused', isActive: false, workspaceId: 'w2' },
  ]
  scheduled = [
    { id: 'p1', accountId: 'youtube', ownerId: 'u1' },
    { id: 'p2', accountId: 'li-company', ownerId: 'u1' },
  ]
  unscheduled = []
  postUpdates = []
  workspaceStamps = []
  restoreCalls = 0
  events = []
})

const state = () => Object.fromEntries(accounts.map((a) => [a.id, a.billingState]))

describe('chooseActiveAccounts', () => {
  it('keeps the chosen accounts active and pauses the rest', async () => {
    const result = await chooseActiveAccounts('u1', ['li-company', 'fb-page'], 1_000)
    expect(state()).toEqual({ 'li-personal': 'paused', youtube: 'paused', 'li-company': 'billable', 'fb-page': 'billable' })
    expect(result).toMatchObject({ paused: 2, restored: 2, postsHeld: 1, postsRestored: 1 })
    expect(new Set(workspaceStamps)).toEqual(new Set(['w1', 'w2']))
    expect(events[0][0]).toBe('active_accounts_chosen')
  })

  it('holds the posts scheduled on an account it pauses, and only those', async () => {
    await chooseActiveAccounts('u1', ['li-personal', 'li-company'], 1_000)
    expect(unscheduled).toEqual(['p1'])
    expect(postUpdates).toEqual([['p1', { trialHeldAt: { ms: 1_000 } }]])
    expect(restoreCalls).toBe(1)
  })

  it('never goes above the plan limit', async () => {
    await expect(chooseActiveAccounts('u1', ['li-personal', 'youtube', 'fb-page'])).rejects.toMatchObject({
      code: 'too_many_accounts',
      limit: 2,
    })
    expect(state()['fb-page']).toBe('paused')
  })

  it('refuses an account the caller does not own, and an empty choice', async () => {
    await expect(chooseActiveAccounts('u1', ['someone-else'])).rejects.toMatchObject({ code: 'unknown_account' })
    await expect(chooseActiveAccounts('u1', [])).rejects.toBeInstanceOf(ChooseActiveRefusal)
  })

  it('has nothing to choose on a plan that pauses nothing', async () => {
    limit = null
    await expect(chooseActiveAccounts('u1', ['youtube'])).rejects.toMatchObject({ code: 'no_account_limit' })
  })

  it('restores no posts when nothing comes back', async () => {
    await chooseActiveAccounts('u1', ['li-personal'])
    expect(restoreCalls).toBe(0)
    expect(state()).toMatchObject({ 'li-personal': 'billable', youtube: 'paused' })
  })
})

describe('activeAccountChoice', () => {
  it('lists active accounts, then paused ones, with the limit', async () => {
    const choice = await activeAccountChoice('u1')
    expect(choice.limit).toBe(2)
    expect(choice.accounts.map((a) => [a.id, a.active])).toEqual([
      ['li-personal', true],
      ['youtube', true],
      ['li-company', false],
      ['fb-page', false],
    ])
  })
})

describe('the route', () => {
  const source = readFileSync(join(process.cwd(), 'src/app/api/socials/active-accounts/route.ts'), 'utf8')
  it("chooses only among the caller's own accounts", () => {
    expect(source).toMatch(/chooseActiveAccounts\(userId, /)
    expect(source).toMatch(/activeAccountChoice\(userId\)/)
  })
})
