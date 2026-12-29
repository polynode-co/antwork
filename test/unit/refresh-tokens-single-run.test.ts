/**
 * The nightly token refresh runs once at a time. A second call while a run is
 * in progress does nothing: two overlapping runs refresh the same accounts, and
 * a network that rotates refresh tokens refuses the slower call, marking a
 * working connection as needing reconnection.
 */

// An in-memory Firestore: one collection of plain docs, transactions run one
// at a time, which is what Firestore's serializable transactions guarantee.
const store = new Map<string, Record<string, unknown>>()
let txQueue: Promise<unknown> = Promise.resolve()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (c: string) => ({ doc: (id: string) => ({ key: `${c}/${id}` }) }),
    runTransaction: (fn: (tx: unknown) => Promise<unknown>) => {
      const run = txQueue.then(() =>
        fn({
          get: async (ref: { key: string }) => ({
            exists: store.has(ref.key),
            data: () => store.get(ref.key),
          }),
          set: (ref: { key: string }, data: Record<string, unknown>) => store.set(ref.key, data),
          delete: (ref: { key: string }) => store.delete(ref.key),
        }),
      )
      txQueue = run.catch(() => undefined)
      return run
    },
  }),
}))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }) },
}))

const verify = jest.fn(async () => true)
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: () => verify() }))

const refresh = jest.fn()
jest.mock('@/lib/services/token-refresh-service', () => ({
  refreshExpiringTokens: (...a: unknown[]) => refresh(...a),
}))

jest.mock('@/lib/youtube-data/sweep', () => ({ stampRevokedChannels: jest.fn(async () => 0) }))
jest.mock('@/lib/log', ()=> ({ log: { info: jest.fn(), warn: jest.fn() } }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => {}) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => {}) }))

import { NextRequest } from 'next/server'
import { GET } from '@/app/api/cron/refresh-tokens/route'
import { claimCronLease } from '@/lib/cron-lease'

const EMPTY = { total: 0, refreshed: 0, failed: 0, skipped: 0, results: [] }
const call = () => GET(new NextRequest('http://localhost/api/cron/refresh-tokens'))

beforeEach(() => {
  store.clear()
  refresh.mockReset()
})

describe('refresh-tokens single-run guard', () => {
  it('a second call while a run is in progress does nothing', async () => {
    let finish: (v: typeof EMPTY) => void = () => {}
    refresh.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))

    const first = call()
    // Let the first run claim the lease and start refreshing.
    while (refresh.mock.calls.length === 0) await new Promise((r) => setImmediate(r))

    const second = await call()
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual({ success: true, skipped: 'already_running' })

    finish(EMPTY)
    expect((await first).status).toBe(200)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('the next run goes ahead once the first has finished', async () => {
    refresh.mockResolvedValue(EMPTY)
    await call()
    await call()
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(store.size).toBe(0)
  })

  it('a run that throws still releases the lease', async () => {
    refresh.mockRejectedValueOnce(new Error('firestore down')).mockResolvedValueOnce(EMPTY)
    expect((await call()).status).toBe(500)
    expect((await call()).status).toBe(200)
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})

describe('claimCronLease', () => {
  it('a lease left by a crashed run expires on its own', async () => {
    const held = await claimCronLease('job', 1000, 0)
    expect(held).not.toBeNull()
    expect(await claimCronLease('job', 1000, 500)).toBeNull()
    expect(await claimCronLease('job', 1000, 1001)).not.toBeNull()
  })

  it('a run that outlived its lease cannot release the next run’s', async () => {
    const stale = await claimCronLease('job', 1000, 0)
    const fresh = await claimCronLease('job', 1000, 2000)
    await stale!.release()
    expect(await claimCronLease('job', 1000, 2500)).toBeNull()
    await fresh!.release()
    expect(await claimCronLease('job', 1000, 2500)).not.toBeNull()
  })
})
