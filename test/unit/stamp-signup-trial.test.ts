/**
 * `stampSignupTrial` (`src/lib/billing/plans-trial.ts`): first-workspace
 * provisioning stamps the sign-up trial, so an MCP-first sign-up (OAuth token
 * exchange, no browser) gets `proTrialEndsAt` and `trial_started` like a web
 * one. Before this, such a sign-up was
 * left with neither.
 */

const update = jest.fn(async (_: Record<string, unknown>) => undefined)
let userDoc: { data: Record<string, unknown> | undefined; createdAtMs: number | null } = {
  data: undefined,
  createdAtMs: null,
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        id,
        update,
        get: async () => ({
          data: () => userDoc.data,
          createTime: userDoc.createdAtMs === null ? undefined : { toMillis: () => userDoc.createdAtMs },
        }),
      }),
    }),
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

import { stampSignupTrial } from '@/lib/billing/plans-trial'

const LAUNCH = Date.parse('2026-10-30T08:30:00Z')
const DAY = 86_400_000

beforeEach(() => {
  update.mockClear()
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

  it('never throws: a failed write is reported, provisioning goes on', async () => {
    userDoc = { data: { plan: 'free' }, createdAtMs: Date.now() - 60_000 }
    update.mockRejectedValueOnce(new Error('unavailable'))
    await expect(stampSignupTrial('u1')).resolves.toBeUndefined()
    expect(reportServerError).toHaveBeenCalled()
    expect(captureServer).not.toHaveBeenCalled()
  })
})
