/**
 * The sign-up trial starts at the earlier of the profile's `createTime` and the
 * Firebase Auth user's creation time (#3643). A profile that is deleted and
 * recreated gets a new `createTime` and loses its `proTrialEndsAt`; reading the
 * trial from the document alone would hand that account a second trial. The
 * Auth user keeps its birth date, so the recreated profile is stamped with the
 * trial it already used. (The rules also stop a client deleting the profile:
 * test/rules/firestore-rules.test.ts.)
 */

const DAY = 86_400_000
const LAUNCH = Date.parse('2026-10-30T08:30:00Z')

type UserDoc = { data: Record<string, unknown> | undefined; createdAtMs: number | null }
let userDoc: UserDoc = { data: undefined, createdAtMs: null }
let authCreated: number | null = null
let authFails = false

const updates: Record<string, unknown>[] = []
const applyUpdate = (fields: Record<string, unknown>) => {
  updates.push(fields)
  userDoc = { ...userDoc, data: { ...userDoc.data, ...fields } }
}
const snapshot = () => ({
  data: () => userDoc.data,
  createTime: userDoc.createdAtMs === null ? undefined : { toMillis: () => userDoc.createdAtMs },
})

const getUser = jest.fn<Promise<{ metadata: { creationTime: string } }>, [string]>(async () => {
  if (authFails) throw Object.assign(new Error('no user'), { code: 'auth/user-not-found' })
  return { metadata: { creationTime: authCreated === null ? '' : new Date(authCreated).toUTCString() } }
})

jest.mock('@/lib/firebase-admin', () => ({
  getAdminAuth: () => ({ getUser: (uid: string) => getUser(uid) }),
  getAdminDb: () => ({
    collection: () => ({ doc: (id: string) => ({ id, update: async (f: Record<string, unknown>) => applyUpdate(f) }) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ get: async () => snapshot(), update: (_ref: unknown, f: Record<string, unknown>) => applyUpdate(f) }),
  }),
}))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromMillis: (ms: number) => ({ ms, toMillis: () => ms }) },
}))
const captureServer = jest.fn<Promise<undefined>, unknown[]>(async () => undefined)
jest.mock('@/lib/server-analytics', () => ({
  captureServer: (...args: unknown[]) => captureServer(...args),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => undefined }))
jest.mock('@/lib/billing/pro-subscription', () => ({
  enforcePlanAccountLimit: async () => ({ paused: 0, restored: 0 }),
}))

import { stampPlansTrial, stampSignupTrial, trialStartOf } from '@/lib/billing/plans-trial'
import { chooseTrialPlan } from '@/lib/billing/choose-trial'
import { PLANS } from '@/lib/billing/entitlements'

const trialStarted = () => captureServer.mock.calls.filter((c) => c[1] === 'trial_started')
const stampedEnd = () => (userDoc.data?.proTrialEndsAt as { ms: number } | undefined)?.ms
const stampedStart = () => (userDoc.data?.proTrialStartedAt as { ms: number } | undefined)?.ms

beforeEach(() => {
  updates.length = 0
  captureServer.mockClear()
  getUser.mockClear()
  authFails = false
  process.env.PLANS_LAUNCHED_AT = new Date(LAUNCH).toISOString()
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => jest.restoreAllMocks())

// Auth creation times are second-precision strings, so test times are whole seconds.
const secondsAgo = (ms: number) => Math.floor((Date.now() - ms) / 1000) * 1000

describe('trialStartOf', () => {
  it('takes the earlier of the two', () => {
    expect(trialStartOf(2_000, 1_000)).toBe(1_000)
    expect(trialStartOf(1_000, 2_000)).toBe(1_000)
  })

  it('uses the profile when the Auth time is unknown', () => {
    expect(trialStartOf(2_000, null)).toBe(2_000)
  })

  it('is null for a profile with no createTime, whatever Auth says', () => {
    expect(trialStartOf(null, 1_000)).toBeNull()
  })
})

describe('a profile deleted and recreated', () => {
  beforeEach(() => {
    // The Auth user signed up 20 days ago; the profile was recreated a minute ago.
    authCreated = secondsAgo(20 * DAY)
    userDoc = { data: { plan: 'free', email: 'a@b.co' }, createdAtMs: secondsAgo(60_000) }
  })

  it('is stamped with the trial its Auth user already had, and no trial_started', async () => {
    await stampSignupTrial('u1')

    expect(stampedStart()).toBe(authCreated)
    expect(stampedEnd()).toBe((authCreated as number) + PLANS.trialDays * DAY)
    expect(stampedEnd()).toBeLessThan(Date.now())
    expect(trialStarted()).toHaveLength(0)
  })

  it('gets the same from the post-quota stamp', async () => {
    await stampPlansTrial({ id: 'u1', update: async (f: Record<string, unknown>) => applyUpdate(f) } as never, userDoc.data, userDoc.createdAtMs)

    expect(stampedStart()).toBe(authCreated)
    expect(stampedEnd()).toBeLessThan(Date.now())
    expect(trialStarted()).toHaveLength(0)
  })

  it('cannot choose a trial plan: the trial is used', async () => {
    await expect(chooseTrialPlan('u1', 'business')).resolves.toEqual({ ok: false, reason: 'trial_used' })
    expect(updates).toHaveLength(0)
  })
})

describe('a new sign-up', () => {
  it('starts its trial at the Auth user’s birth, seconds before the profile', async () => {
    authCreated = secondsAgo(5_000)
    userDoc = { data: { plan: 'free', email: 'a@b.co' }, createdAtMs: (authCreated as number) + 2_000 }

    await stampSignupTrial('u1')

    expect(stampedStart()).toBe(authCreated)
    expect(stampedEnd()).toBeGreaterThan(Date.now())
    expect(trialStarted()).toHaveLength(1)
  })

  it('falls back to the profile’s createTime when Auth cannot be read', async () => {
    authFails = true
    const created = secondsAgo(60_000)
    userDoc = { data: { plan: 'free', email: 'a@b.co' }, createdAtMs: created }

    await stampSignupTrial('u1')

    expect(getUser).toHaveBeenCalledWith('u1')
    expect(stampedStart()).toBe(created)
    expect(trialStarted()).toHaveLength(1)
  })

  it('does not look Auth up for a profile already stamped', async () => {
    userDoc = {
      data: { plan: 'free', proTrialEndsAt: { ms: Date.now() + DAY, toMillis: () => Date.now() + DAY } },
      createdAtMs: secondsAgo(60_000),
    }
    await stampPlansTrial({ id: 'u1', update: async () => undefined } as never, userDoc.data, userDoc.createdAtMs)
    expect(getUser).not.toHaveBeenCalled()
  })
})
