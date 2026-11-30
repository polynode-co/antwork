/**
 * `stampSignupTrial` (`src/lib/billing/plans-trial.ts`): the sign-up trial is
 * stamped where the account is recorded (`captureSignUpOnce`) and again at
 * first-workspace provisioning, so every sign-up gets `proTrialEndsAt` and
 * exactly one `trial_started`, including one that never creates a workspace
 * (#3202) and an MCP-first one (OAuth token exchange, no browser). Without the
 * provisioning stamp, an MCP-first sign-up could be left with neither. The
 * post-quota stamp (`stampPlansTrial`)
 * claims through the same transaction, so it cannot add a second one (#3661).
 */

type UserDoc = { data: Record<string, unknown> | undefined; createdAtMs: number | null }

let userDoc: UserDoc = { data: undefined, createdAtMs: null }
const update = jest.fn(async (fields: Record<string, unknown>) => {
  userDoc = { ...userDoc, data: { ...userDoc.data, ...fields } }
})

const snapshot = () => ({
  data: () => userDoc.data,
  createTime: userDoc.createdAtMs === null ? undefined : { toMillis: () => userDoc.createdAtMs },
})

// Transactions run one after another, the way Firestore serializes two that
// read and write the same document: the loser reads the winner's write.
let queue: Promise<unknown> = Promise.resolve()
const runTransaction = jest.fn((fn: (tx: unknown) => Promise<unknown>) => {
  const run = queue.then(async () => {
    const writes: Record<string, unknown>[] = []
    const result = await fn({
      get: async () => snapshot(),
      update: (_ref: unknown, fields: Record<string, unknown>) => writes.push(fields),
    })
    for (const fields of writes) await update(fields)
    return result
  })
  queue = run.catch(() => undefined)
  return run
})

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    runTransaction: (fn: (tx: unknown) => Promise<unknown>) => runTransaction(fn),
    collection: () => ({ doc: (id: string) => ({ id }) }),
  }),
}))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromMillis: (ms: number) => ({ ms }) },
}))
const captureServer = jest.fn(async (..._args: unknown[]) => undefined)
jest.mock('@/lib/server-analytics', () => ({
  captureServer: (...args: unknown[]) => captureServer(...args),
}))
const reportServerError = jest.fn(async (..._args: unknown[]) => undefined)
jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: (...args: unknown[]) => reportServerError(...args),
}))

import { stampPlansTrial, stampSignupTrial } from '@/lib/billing/plans-trial'

const LAUNCH = Date.parse('2026-10-30T08:30:00Z')
const DAY = 86_400_000

const trialStartedCalls = () => captureServer.mock.calls.filter((c) => c[1] === 'trial_started')
// The reference a post-quota read hands `stampPlansTrial`; a write through it
// skips the transaction, as the old stamp did.
const userRef = { id: 'u1', update: (fields: Record<string, unknown>) => update(fields) } as never

beforeEach(() => {
  update.mockClear()
  runTransaction.mockClear()
  captureServer.mockClear()
  reportServerError.mockClear()
  process.env.PLANS_LAUNCHED_AT = new Date(LAUNCH).toISOString()
})

describe('stampSignupTrial', () => {
  it('stamps a plans sign-up with no trial yet, and emits trial_started once', async () => {
    const created = Date.now() - 60_000
    userDoc = { data: { plan: 'free', email: 'a@b.co' }, createdAtMs: created }

    await stampSignupTrial('u1')

    expect(update).toHaveBeenCalledTimes(1)
    const written = update.mock.calls[0][0] as { proTrialEndsAt: { ms: number }; proTrialStartedAt: { ms: number } }
    expect(written.proTrialStartedAt.ms).toBe(created)
    expect(written.proTrialEndsAt.ms).toBeGreaterThan(created + DAY)
    expect(captureServer).toHaveBeenCalledWith(
      'u1',
      'trial_started',
      expect.objectContaining({ source: 'signup' }),
      expect.anything()
    )
  })

  it('stamps at sign-up, then provisioning adds no second trial_started', async () => {
    userDoc = { data: { plan: 'free' }, createdAtMs: Date.now() - 60_000 }

    await stampSignupTrial('u1') // captureSignUpOnce, no workspace yet
    await stampSignupTrial('u1') // first-workspace provisioning, later

    expect(update).toHaveBeenCalledTimes(1)
    expect(trialStartedCalls()).toHaveLength(1)
  })

  it('emits once when sign-up and provisioning stamp at the same time', async () => {
    // The browser records the sign-up and opens /workspace/new together.
    userDoc = { data: { plan: 'free' }, createdAtMs: Date.now() - 60_000 }

    await Promise.all([stampSignupTrial('u1'), stampSignupTrial('u1')])

    expect(update).toHaveBeenCalledTimes(1)
    expect(trialStartedCalls()).toHaveLength(1)
  })

  // #3661: a post-quota read stamps from data it read earlier, outside any
  // transaction. Run beside the sign-up stamp, or beside another quota read,
  // both saw an unstamped account and both sent trial_started.
  it('emits once when a quota read stamps beside the sign-up stamp', async () => {
    userDoc = { data: { plan: 'free' }, createdAtMs: Date.now() - 60_000 }
    const readEarlier = userDoc

    await Promise.all([
      stampPlansTrial(userRef, readEarlier.data, readEarlier.createdAtMs),
      stampSignupTrial('u1'),
    ])

    expect(update).toHaveBeenCalledTimes(1)
    expect(trialStartedCalls()).toHaveLength(1)
  })

  it('emits once when the quota read had its data before the sign-up stamp landed', async () => {
    // The interleaving behind the doubled events: the quota read loads the
    // unstamped profile, the sign-up stamp commits, then the quota read stamps.
    userDoc = { data: { plan: 'free' }, createdAtMs: Date.now() - 60_000 }
    const readEarlier = userDoc

    await stampSignupTrial('u1')
    await stampPlansTrial(userRef, readEarlier.data, readEarlier.createdAtMs)

    expect(update).toHaveBeenCalledTimes(1)
    expect(trialStartedCalls()).toHaveLength(1)
  })

  it('emits once when two quota reads stamp at the same time', async () => {
    userDoc = { data: { plan: 'free' }, createdAtMs: Date.now() - 60_000 }
    const readEarlier = userDoc

    await Promise.all([
      stampPlansTrial(userRef, readEarlier.data, readEarlier.createdAtMs),
      stampPlansTrial(userRef, readEarlier.data, readEarlier.createdAtMs),
    ])

    expect(update).toHaveBeenCalledTimes(1)
    expect(trialStartedCalls()).toHaveLength(1)
  })

  it('does nothing for an account already stamped', async () => {
    userDoc = { data: { proTrialEndsAt: { toMillis: () => Date.now() + DAY } }, createdAtMs: Date.now() }
    await stampSignupTrial('u1')
    expect(update).not.toHaveBeenCalled()
    expect(captureServer).not.toHaveBeenCalled()
  })

  it('does nothing for an account born before the plans launch', async () => {
    userDoc = { data: { plan: 'free' }, createdAtMs: LAUNCH - 30 * DAY }
    await stampSignupTrial('u1')
    expect(update).not.toHaveBeenCalled()
  })

  it('does nothing when the user document is missing', async () => {
    userDoc = { data: undefined, createdAtMs: null }
    await stampSignupTrial('u1')
    expect(update).not.toHaveBeenCalled()
  })

  it('never throws: a failed write is reported, the caller goes on', async () => {
    userDoc = { data: { plan: 'free' }, createdAtMs: Date.now() - 60_000 }
    update.mockRejectedValueOnce(new Error('unavailable'))
    await expect(stampSignupTrial('u1')).resolves.toBeUndefined()
    expect(reportServerError).toHaveBeenCalled()
    expect(captureServer).not.toHaveBeenCalled()
  })
})
