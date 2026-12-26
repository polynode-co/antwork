/**
 * `/api/cron/publish-due` on a copy with no Cloud Tasks queue: it sends each
 * due `scheduled` post to the publish route, sends again with backoff a post a
 * transient failure left `scheduled`, and marks failed a post whose publisher
 * never answered after the last attempt. `CRON_SECRET` authenticates it and
 * the publish route it calls.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { Timestamp } from 'firebase-admin/firestore'

let mockAuthorization: string | null = null
jest.mock('next/headers', () => ({
  headers: async () => ({ get: (name: string) => (name.toLowerCase() === 'authorization' ? mockAuthorization : null) }),
}))

const mockScheduler = jest.fn(async () => false)
jest.mock('@/lib/cron-auth', () => ({ verifyCloudSchedulerRequest: () => mockScheduler() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn() } }))

type Doc = Record<string, unknown>
const docs = new Map<string, Doc>()
const deletedSinceQuery = new Set<string>()
let lastQuery: unknown[] = []

function ref(id: string) {
  return {
    id,
    update: async (patch: Doc) => {
      if (deletedSinceQuery.has(id)) {
        throw Object.assign(
          new Error(`5 NOT_FOUND: No document to update: projects/t/databases/(default)/documents/posts/${id}`),
          { code: 5 },
        )
      }
      docs.set(id, { ...docs.get(id), ...patch })
    },
  }
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const query = {
        where: (...a: unknown[]) => {
          lastQuery.push(a)
          return query
        },
        orderBy: () => query,
        limit: () => query,
        get: async () => {
          const found = [...docs.entries()].map(([id, data]) => ({ id, ref: ref(id), data: () => data }))
          return { size: found.length, docs: found }
        },
        doc: (id: string) => ref(id),
      }
      return query
    },
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (r: { id: string }) => ({ data: () => docs.get(r.id) }),
        update: (r: { id: string }, patch: Doc) => docs.set(r.id, { ...docs.get(r.id), ...patch }),
      }),
  }),
}))

import {
  QUEUELESS_MAX_ATTEMPTS,
  QUEUELESS_RETRY_GAPS_MIN,
  nextStep,
  publishDuePosts,
} from '@/lib/posts/queueless-publish'
import { matchesCronSecret } from '@/lib/cron-secret'
import { PUBLISH_CLAIM_TTL_MS } from '@/lib/posts/publish-claim'
import { GET } from '@/app/api/cron/publish-due/route'

const SECRET = 's'.repeat(44)
const MIN = 60 * 1000
const saved = { ...process.env }
const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => new Response('{}'))
const realFetch = global.fetch

beforeEach(() => {
  docs.clear()
  deletedSinceQuery.clear()
  lastQuery = []
  fetchMock.mockClear()
  mockScheduler.mockClear()
  mockAuthorization = null
  global.fetch = fetchMock as unknown as typeof fetch
  delete process.env.CLOUD_TASKS_POSTS_SCHEDULER_QUEUE
  delete process.env.FIRESTORE_EMULATOR_HOST
  process.env.CRON_SECRET = SECRET
  process.env.APP_URL = 'https://antwork.self.test'
})

afterAll(() => {
  global.fetch = realFetch
  process.env = saved
})

const sentAttempts = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url,
    attempt: (init?.headers as Record<string, string>)['X-CloudTasks-TaskRetryCount'],
  }))

describe('nextStep', () => {
  const at = 1_000_000_000_000
  const ts = (ms: number) => Timestamp.fromMillis(ms)

  it('sends attempt 0 when nothing was sent for this time', () => {
    expect(nextStep(at, undefined, at)).toEqual({ send: 0 })
    // Sent for an earlier time: rescheduled or published again since.
    expect(nextStep(at, { for: ts(at - 5 * MIN), attempt: 4, at: ts(at) }, at)).toEqual({ send: 0 })
  })

  it('waits out each gap, then sends the next attempt', () => {
    QUEUELESS_RETRY_GAPS_MIN.forEach((gap, attempt) => {
      const last = { for: ts(at), attempt, at: ts(at) }
      expect(nextStep(at, last, at + gap * MIN - 1)).toBe('wait')
      expect(nextStep(at, last, at + gap * MIN)).toEqual({ send: attempt + 1 })
    })
  })

  it('gives up only once the last attempt has had longer than the publish claim to answer', () => {
    const last = { for: ts(at), attempt: QUEUELESS_MAX_ATTEMPTS - 1, at: ts(at) }
    expect(nextStep(at, last, at + PUBLISH_CLAIM_TTL_MS)).toBe('wait')
    expect(nextStep(at, last, at + PUBLISH_CLAIM_TTL_MS + 5 * MIN)).toBe('give_up')
  })

  it('spaces the attempts past the publish claim, so the last never finds a slow upload still holding it', () => {
    expect(QUEUELESS_RETRY_GAPS_MIN.length).toBe(QUEUELESS_MAX_ATTEMPTS - 1)
    expect(QUEUELESS_RETRY_GAPS_MIN.reduce((a, b) => a + b, 0) * MIN).toBeGreaterThan(PUBLISH_CLAIM_TTL_MS)
  })

  it('gives up after as many attempts as the publish route allows', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
    expect(route).toContain(`const MAX_TASK_ATTEMPTS = ${QUEUELESS_MAX_ATTEMPTS};`)
  })
})

describe('publishDuePosts', () => {
  const now = new Date('2026-12-07T10:00:00Z')
  const due = Timestamp.fromDate(new Date(now.getTime() - MIN))

  it('reads due scheduled posts and sends each with its attempt, recording it', async () => {
    docs.set('fresh', { status: 'scheduled', platform: 'x', scheduledFor: due })
    docs.set('retry', {
      status: 'scheduled',
      platform: 'threads',
      scheduledFor: due,
      queuelessDispatch: { for: due, attempt: 0, at: Timestamp.fromMillis(now.getTime() - 3 * MIN) },
    })
    docs.set('waiting', {
      status: 'scheduled',
      platform: 'bluesky',
      scheduledFor: due,
      queuelessDispatch: { for: due, attempt: 1, at: Timestamp.fromMillis(now.getTime() - MIN) },
    })

    const run = await publishDuePosts(now)

    expect(lastQuery).toEqual([
      ['status', '==', 'scheduled'],
      ['scheduledFor', '<=', Timestamp.fromDate(now)],
    ])
    expect(run).toEqual({ due: 3, sent: 2, waiting: 1, gaveUp: 0 })
    expect(sentAttempts()).toEqual([
      { url: 'https://antwork.self.test/api/posts/publish/x', attempt: '0' },
      { url: 'https://antwork.self.test/api/posts/publish/threads', attempt: '1' },
    ])
    expect((fetchMock.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`)
    expect((docs.get('retry')!.queuelessDispatch as { attempt: number }).attempt).toBe(1)
    expect((docs.get('fresh')!.queuelessDispatch as { attempt: number }).attempt).toBe(0)
  })

  it('does not send a post twice when a run overlaps another that already sent it', async () => {
    docs.set('p', { status: 'scheduled', platform: 'x', scheduledFor: due })
    await publishDuePosts(now)
    // Same instant: the record now says attempt 0 was just sent.
    const again = await publishDuePosts(now)
    expect(again.sent).toBe(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('marks failed a post whose last attempt never got an answer', async () => {
    docs.set('dead', {
      status: 'scheduled',
      platform: 'linkedin',
      scheduledFor: due,
      queuelessDispatch: { for: due, attempt: QUEUELESS_MAX_ATTEMPTS - 1, at: Timestamp.fromMillis(now.getTime() - 60 * MIN) },
    })
    const run = await publishDuePosts(now)
    expect(run.gaveUp).toBe(1)
    expect(fetchMock).not.toHaveBeenCalled()
    const post = docs.get('dead')!
    expect(post.status).toBe('failed')
    expect(post.deadLetteredAt).toBeDefined()
    expect((post['platformStatus.linkedin'] as { status: string }).status).toBe('failed')
  })

  it('a post deleted since the query does not end the run for the posts after it', async () => {
    docs.set('dead', {
      status: 'scheduled',
      platform: 'linkedin',
      scheduledFor: due,
      queuelessDispatch: { for: due, attempt: QUEUELESS_MAX_ATTEMPTS - 1, at: Timestamp.fromMillis(now.getTime() - 60 * MIN) },
    })
    docs.set('fresh', { status: 'scheduled', platform: 'x', scheduledFor: due })
    deletedSinceQuery.add('dead')
    expect(await publishDuePosts(now)).toEqual({ due: 2, sent: 1, waiting: 0, gaveUp: 0 })
  })

  it('skips deleted posts and posts with no platform', async () => {
    docs.set('deleted', { status: 'scheduled', platform: 'x', scheduledFor: due, deletedAt: Timestamp.now() })
    docs.set('unbound', { status: 'scheduled', scheduledFor: due })
    const run = await publishDuePosts(now)
    expect(run.sent).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('CRON_SECRET', () => {
  it('matches only the exact bearer, and only when the secret is long enough', () => {
    expect(matchesCronSecret(`Bearer ${SECRET}`)).toBe(true)
    expect(matchesCronSecret(`Bearer ${SECRET}x`)).toBe(false)
    expect(matchesCronSecret(SECRET)).toBe(false)
    expect(matchesCronSecret(null)).toBe(false)
    process.env.CRON_SECRET = 'short'
    expect(matchesCronSecret('Bearer short')).toBe(false)
    delete process.env.CRON_SECRET
    expect(matchesCronSecret('Bearer ')).toBe(false)
  })

  it('admits the secret on the publish route too', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
    expect(route).toContain('!(await verifyGoogleOidcRequest()) && !(await verifyCronSecretRequest())')
  })
})

describe('GET /api/cron/publish-due', () => {
  it('refuses a caller with neither the secret nor a scheduler token', async () => {
    mockAuthorization = 'Bearer wrong'
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('publishes due posts for a caller with the secret', async () => {
    mockAuthorization = `Bearer ${SECRET}`
    docs.set('p', { status: 'scheduled', platform: 'x', scheduledFor: Timestamp.fromMillis(Date.now() - MIN) })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(expect.objectContaining({ success: true, sent: 1 }))
  })

  it('reads nothing where Cloud Tasks publishes', async () => {
    process.env.CLOUD_TASKS_POSTS_SCHEDULER_QUEUE = 'q'
    mockScheduler.mockResolvedValueOnce(true)
    docs.set('p', { status: 'scheduled', platform: 'x', scheduledFor: Timestamp.fromMillis(Date.now() - MIN) })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(lastQuery).toEqual([])
  })
})
