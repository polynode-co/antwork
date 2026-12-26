/**
 * The nightly health check covers every account in one run, a few at a time,
 * and only one run works at a time. One account after another, a run outlives
 * the scheduler's deadline, and the retry it triggers checks, refreshes and
 * warns about the same accounts again.
 */

type Row = Record<string, unknown>
const accounts = new Map<string, Row>()
const leases = new Map<string, Row>()
/** Accounts whose status write fails, as when one is deleted mid-run. */
const unwritable = new Set<string>()
let txQueue: Promise<unknown> = Promise.resolve()

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (c: string) => {
      const count = { count: () => ({ get: async () => ({ data: () => ({ count: 0 }) }) }) }
      const query = { where: () => query, ...count }
      if (c === 'posts') return query
      if (c === 'cron_leases') return { doc: (id: string) => ({ key: id }) }
      return {
        where: () => ({
          get: async () => ({ docs: [...accounts].map(([id, row]) => ({ id, data: () => row })) }),
        }),
        doc: (id: string) => ({
          get: async () => ({ id, exists: accounts.has(id), data: () => accounts.get(id) }),
          update: async (fields: Row) => {
            if (unwritable.has(id)) throw new Error('NOT_FOUND')
            accounts.set(id, { ...accounts.get(id), ...fields })
          },
        }),
      }
    },
    // Transactions run one at a time, as Firestore's serializable ones do.
    runTransaction: (fn: (tx: unknown) => Promise<unknown>) => {
      const run = txQueue.then(() =>
        fn({
          get: async (ref: { key: string }) => ({ exists: leases.has(ref.key), data: () => leases.get(ref.key) }),
          set: (ref: { key: string }, data: Row) => leases.set(ref.key, data),
          delete: (ref: { key: string }) => leases.delete(ref.key),
        }),
      )
      txQueue = run.catch(() => undefined)
      return run
    },
  }),
}))
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: async () => true }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))
const capture = jest.fn(async (..._args: unknown[]) => {})
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => capture(...a) }))
const report = jest.fn(async (..._args: unknown[]) => {})
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: (...a: unknown[]) => report(...a) }))

const refresh = jest.fn()
jest.mock('@/lib/services/token-refresh-service', () => ({
  PLATFORMS_NEEDING_REFRESH_TOKEN: new Set(['tiktok', 'youtube']),
  refreshAccountToken: (a: unknown) => refresh(a),
}))

import { GET } from '@/app/api/cron/health-check/route'
import { ACCOUNT_CONCURRENCY, platformConcurrency } from '@/lib/socials/for-each-account'

const PLATFORMS = ['tiktok', 'youtube', 'instagram', 'threads']
const HOSTS: Record<string, string> = {
  'open.tiktokapis.com': 'tiktok',
  'www.googleapis.com': 'youtube',
  'graph.instagram.com': 'instagram',
  'graph.threads.net': 'threads',
}

/** Tracks how many calls are in flight, per platform and in all. */
function gauge() {
  const now: Record<string, number> = {}
  const peak: Record<string, number> = {}
  const step = (key: string, by: number) => {
    now[key] = (now[key] ?? 0) + by
    peak[key] = Math.max(peak[key] ?? 0, now[key])
  }
  return {
    peak,
    async during(platform: string) {
      step(platform, 1)
      step('all', 1)
      await new Promise((r) => setTimeout(r, 5))
      step(platform, -1)
      step('all', -1)
    },
  }
}

function seed(perPlatform: number) {
  for (const platform of PLATFORMS) {
    for (let i = 0; i < perPlatform; i++) {
      accounts.set(`${platform}-${i}`, {
        platform,
        ownerId: 'u1',
        workspaceId: 'w1',
        accountName: 'example',
        accessToken: 'token',
        refreshToken: 'refresh',
        isActive: true,
        expiresAt: { toDate: () => new Date(Date.now() + 50 * 86_400_000) },
      })
    }
  }
}

let probes: ReturnType<typeof gauge>
let answer: () => Promise<boolean>
const fetchMock = jest.fn(async (url: string) => {
  await probes.during(HOSTS[new URL(url).host])
  return { ok: await answer(), text: async () => '' }
})
const realFetch = global.fetch

beforeEach(() => {
  accounts.clear()
  leases.clear()
  unwritable.clear()
  for (const mock of [capture, report, refresh, fetchMock]) mock.mockClear()
  probes = gauge()
  answer = async () => true
  global.fetch = fetchMock as unknown as typeof fetch
  for (const level of ['log', 'warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => {})
})
afterAll(() => {
  global.fetch = realFetch
  jest.restoreAllMocks()
})

const expectBounded = (peak: Record<string, number>) => {
  expect(peak.all).toBe(ACCOUNT_CONCURRENCY)
  for (const platform of PLATFORMS) {
    expect(peak[platform]).toBeGreaterThan(1)
    expect(peak[platform]).toBeLessThanOrEqual(platformConcurrency(platform))
  }
}

describe('one run', () => {
  it('checks every account once, several at a time, within each platform’s limit', async () => {
    seed(20)
    const body = await (await GET()).json()
    expect(body).toMatchObject({ total: 80, healthy: 80, unhealthy: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(80)
    expect([...accounts.values()].every((a) => a.tokenHealthStatus === 'healthy' && a.lastHealthCheckAt)).toBe(true)
    expectBounded(probes.peak)
  })

  it('refreshes the unhealthy ones the same way, and warns about each once', async () => {
    seed(20)
    answer = async () => false
    const refreshes = gauge()
    refresh.mockImplementation(async (account: { platform: string }) => {
      await refreshes.during(account.platform)
      return { success: false, error: 'refused' }
    })
    const body = await (await GET()).json()
    expect(body.actions).toEqual({ refreshAttempted: 80, refreshSucceeded: 0, refreshFailed: 80, flaggedForReconnect: 80 })
    expect(new Set(refresh.mock.calls.map(([a]) => a.id)).size).toBe(80)
    expect(capture).toHaveBeenCalledTimes(80)
    expect([...accounts.values()].every((a) => a.unrecoverableSweeps === 1)).toBe(true)
    expectBounded(refreshes.peak)
  })

  it('goes on past an account whose check throws, and reports it once', async () => {
    seed(5)
    unwritable.add('tiktok-0').add('youtube-0')
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ total: 20, healthy: 18 })
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith(expect.any(Error), 'cron.health_check.check', { failed: 2 })
  })
})

describe('a second start', () => {
  it('does nothing while a run is in progress, and the next one after it runs', async () => {
    seed(1)
    let finish: () => void = () => {}
    const held = new Promise<void>((resolve) => { finish = resolve })
    answer = async () => {
      await held
      return true
    }
    const first = GET()
    while (fetchMock.mock.calls.length < 4) await new Promise((r) => setImmediate(r))

    const second = await GET()
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual({ success: true, skipped: 'already_running' })
    expect(fetchMock).toHaveBeenCalledTimes(4)

    finish()
    expect((await first).status).toBe(200)
    expect(leases.size).toBe(0)
    await GET()
    expect(fetchMock).toHaveBeenCalledTimes(8)
  })

  it('can run again after a run that failed', async () => {
    seed(1)
    for (const id of accounts.keys()) unwritable.add(id)
    expect((await GET()).status).toBe(500)
    expect(leases.size).toBe(0)
    unwritable.clear()
    expect((await GET()).status).toBe(200)
  })
})
